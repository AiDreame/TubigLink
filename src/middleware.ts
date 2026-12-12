import { withAuth } from "next-auth/middleware";
import { NextResponse } from "next/server";
import { appOnlyEnabled, isAppUserAgent, isWebAllowedPath } from "@/lib/app-client";

export default withAuth(
  function middleware(req) {
    const token = req.nextauth.token;
    const path = req.nextUrl.pathname;
    const role = token?.role as string | undefined;
    const isStaff = !!(token as any)?.staffRole;

    // ─── App only: customer screens are for the Android/iOS app ───
    // Station owners, staff and admins keep full browser access.
    if (appOnlyEnabled() && !isAppUserAgent(req.headers.get("user-agent"))) {
      const businessUser = role === "ADMIN" || role === "PROVIDER" || isStaff;
      if (!businessUser && !isWebAllowedPath(path)) {
        const url = new URL("/get-app", req.url);
        if (path !== "/") url.searchParams.set("from", path);
        return NextResponse.redirect(url);
      }
    }
    // Inside the app the download page makes no sense.
    if (path === "/get-app" && isAppUserAgent(req.headers.get("user-agent"))) {
      return NextResponse.redirect(new URL("/", req.url));
    }

    // ─── Login and role checks ───
    const isDashboardRoute = path.startsWith("/dashboard");
    const isAdminRoute = path.startsWith("/admin");
    const needsLogin =
      isDashboardRoute ||
      isAdminRoute ||
      path.startsWith("/cart") ||
      path.startsWith("/profile") ||
      path.startsWith("/orders") ||
      path.startsWith("/my");

    if (!token && needsLogin) {
      const loginUrl = new URL("/auth/login", req.url);
      loginUrl.searchParams.set("callbackUrl", path);
      return NextResponse.redirect(loginUrl);
    }

    // Only PROVIDER, ADMIN, or staff members can access dashboard
    if (isDashboardRoute && role !== "PROVIDER" && role !== "ADMIN" && !isStaff) {
      return NextResponse.redirect(new URL("/", req.url));
    }

    // Only ADMIN can access admin panel
    if (isAdminRoute && role !== "ADMIN") {
      return NextResponse.redirect(new URL("/", req.url));
    }

    return NextResponse.next();
  },
  {
    callbacks: {
      // Every page runs through this middleware (for the app-only rule);
      // the login requirement is decided above, per path.
      authorized: () => true,
    },
  }
);

export const config = {
  // All pages; not the API, Next.js assets or files such as icons and manifest.json.
  matcher: ["/((?!api/|_next/|.*\\..*).*)"],
};
