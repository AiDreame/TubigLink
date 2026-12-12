"use client";

/**
 * CapNativeBridge — mounted once in the root layout. It ONLY acts inside the
 * Capacitor native shell; on web it renders nothing and registers nothing.
 *
 * Job: listen for `tubiglink://` deep links (the GCash checkout return) and
 * route the WebView to the EXISTING server-authoritative return page. The
 * bridge never trusts a status carried in the link — it only extracts the
 * order reference and hands it to /payment/gcash/return, which polls
 * GET /api/payments/orders/:orderId (PayMongo intent + webhook state machine).
 */
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { App } from "@capacitor/app";
import { isNativePlatform } from "@/lib/native";
import { useSession } from "next-auth/react";
import { registerPush, watchNotificationTaps, watchTokenRefresh } from "@/lib/push-client";

const APP_SCHEME = "tubiglink:";

/**
 * Parse an tubiglink:// deep link into a return-page route, or null.
 *
 * Accepted shapes (both handled because the manifest documents
 * `tubiglink://orders/<id>?payment=...` and the server emits the same form):
 *   tubiglink://orders/<orderId>?payment=success|cancelled|failed
 *   tubiglink://payment/return?order_id=<orderId>
 * Any other tubiglink:// path is ignored (returns null). Other URLs are
 * always ignored.
 */
export function parseAqualinkDeepLink(rawUrl: string): string | null {
  if (typeof rawUrl !== "string") return null;
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  if (url.protocol !== APP_SCHEME) return null;

  // tubiglink://orders/<orderId>[?payment=...]  — host is "orders", path is /<id>
  if (url.host === "orders") {
    const orderId = url.pathname.replace(/^\/+/, "");
    if (orderId) return `/payment/gcash/return?order_id=${encodeURIComponent(orderId)}`;
    return null;
  }
  // tubiglink://payment/return?order_id=<orderId> — host is "payment", path /return
  if (url.host === "payment" && url.pathname === "/return") {
    const orderId = url.searchParams.get("order_id");
    if (orderId) return `/payment/gcash/return?order_id=${encodeURIComponent(orderId)}`;
    return null;
  }
  return null;
}

export default function CapNativeBridge() {
  const router = useRouter();

  useEffect(() => {
    if (!isNativePlatform()) return; // web: render nothing, register nothing

    let removeListener: (() => void) | undefined;
    let cancelled = false;

    void (async () => {
      // Cold start: the app may have been launched BY a deep link (GCash
      // finishing while TubigLink wasn't running). getLaunchUrl() covers that;
      // appUrlOpen covers warm starts below.
      const launch = await App.getLaunchUrl().catch(() => null);
      if (cancelled) return;
      if (launch?.url) {
        const target = parseAqualinkDeepLink(launch.url);
        if (target) router.replace(target);
      }
      const handle = await App.addListener("appUrlOpen", (event) => {
        const target = parseAqualinkDeepLink(event.url);
        if (target) router.push(target);
      });
      if (cancelled) {
        void handle.remove();
        return;
      }
      removeListener = () => void handle.remove();
    })();

    return () => {
      cancelled = true;
      removeListener?.();
    };
  }, [router]);

  // Push notifications: register this phone once signed in; taps open the linked screen.
  const { status } = useSession();
  useEffect(() => {
    if (!isNativePlatform() || status !== "authenticated") return;
    void registerPush();
    const stopRefresh = watchTokenRefresh();
    const stopTaps = watchNotificationTaps((path) => router.push(path));
    return () => {
      stopRefresh();
      stopTaps();
    };
  }, [status, router]);

  return null;
}