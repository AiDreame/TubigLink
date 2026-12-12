// TubigLink is an app, not a website: customer screens are shown only inside
// the Android/iOS app. The app adds this marker to its user agent
// (capacitor.config.ts → appendUserAgent). This is a product rule, not a
// security check: anyone can fake a user agent, so every API keeps its own
// login and permission checks.

export const APP_USER_AGENT_MARKER = "TubigLinkApp/";

export function isAppUserAgent(userAgent: string | null | undefined): boolean {
  return !!userAgent && userAgent.includes(APP_USER_AGENT_MARKER);
}

/** On unless APP_ONLY=false; off by default in development so the site can be tested in a browser. */
export function appOnlyEnabled(): boolean {
  const v = (process.env.APP_ONLY || "").trim().toLowerCase();
  if (v === "true" || v === "1") return true;
  if (v === "false" || v === "0") return false;
  return process.env.NODE_ENV === "production";
}

/**
 * Pages a normal browser may still open:
 *  - the "get the app" page and the legal pages (the app stores link to them)
 *  - sign-in, sign-up and invitations (station owners and staff use computers)
 *  - station and admin dashboards and station onboarding
 *  - payment return pages (PayMongo may finish checkout in a browser)
 */
const WEB_ALLOWED_PREFIXES = [
  "/get-app",
  "/privacy",
  "/terms",
  "/refund-policy",
  "/account-deleted",
  "/auth/",
  "/invite/",
  "/dashboard",
  "/admin",
  "/onboarding",
  "/payment/",
];

export function isWebAllowedPath(path: string): boolean {
  return WEB_ALLOWED_PREFIXES.some((p) =>
    p.endsWith("/") ? path.startsWith(p) : path === p || path.startsWith(`${p}/`)
  );
}
