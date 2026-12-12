/**
 * Driver side of live delivery tracking.
 *
 * In the Android/iOS app this uses the background-location plugin, so sharing
 * continues with the screen off (Android shows a "Sharing your location"
 * notification while it runs). In a plain browser it falls back to
 * navigator.geolocation, which only works while the page is open.
 *
 * Positions are sent at most every SEND_EVERY_MS, or sooner after moving
 * MOVE_METRES, to every order the driver is currently delivering.
 */
import { Capacitor, CapacitorHttp, registerPlugin } from "@capacitor/core";
import { isNativePlatform } from "@/lib/native";

const SEND_EVERY_MS = 8_000;
const MOVE_METRES = 30;

export type SharingState = "off" | "starting" | "sharing" | "denied" | "unavailable";

interface Fix {
  latitude: number;
  longitude: number;
  accuracy: number | null;
  heading: number | null;
  speed: number | null;
}

interface BgLocation {
  latitude: number;
  longitude: number;
  accuracy: number;
  bearing: number | null;
  speed: number | null;
}
interface BgError {
  code?: string;
  message?: string;
}
interface BackgroundGeolocationPlugin {
  addWatcher(
    options: {
      backgroundMessage?: string;
      backgroundTitle?: string;
      requestPermissions?: boolean;
      stale?: boolean;
      distanceFilter?: number;
    },
    callback: (position?: BgLocation, error?: BgError) => void
  ): Promise<string>;
  removeWatcher(options: { id: string }): Promise<void>;
  openSettings(): Promise<void>;
}

const BackgroundGeolocation = registerPlugin<BackgroundGeolocationPlugin>("BackgroundGeolocation");

function metresBetween(a: Fix, b: Fix): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLng = toRad(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** POST a position for one order. Returns false when the server says to stop (order no longer out for delivery). */
async function sendFix(orderId: string, fix: Fix): Promise<boolean> {
  const url = `${window.location.origin}/api/orders/${encodeURIComponent(orderId)}/location`;
  try {
    if (isNativePlatform()) {
      // Native HTTP: Android throttles WebView requests from the background.
      const res = await CapacitorHttp.post({
        url,
        headers: { "Content-Type": "application/json" },
        data: fix,
        webFetchExtra: { credentials: "include" },
      });
      return res.status !== 409 && res.status !== 403;
    }
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(fix),
      credentials: "include",
    });
    return res.status !== 409 && res.status !== 403;
  } catch {
    return true; // network blip: keep trying
  }
}

export interface SharingSession {
  /** Replace the set of orders being delivered (empty set = nothing to send). */
  setOrders(orderIds: string[]): void;
  stop(): Promise<void>;
}

export function startLocationSharing(
  orderIds: string[],
  onState: (state: SharingState, lastSentAt?: Date) => void
): SharingSession {
  let orders = new Set(orderIds);
  let lastSent: Fix | null = null;
  let lastSentAt = 0;
  let stopped = false;
  let nativeWatcherId: string | null = null;
  let webWatchId: number | null = null;

  const handleFix = async (fix: Fix) => {
    if (stopped || orders.size === 0) return;
    const now = Date.now();
    const moved = lastSent ? metresBetween(lastSent, fix) : Infinity;
    if (now - lastSentAt < SEND_EVERY_MS && moved < MOVE_METRES) return;
    lastSent = fix;
    lastSentAt = now;
    const ids = Array.from(orders);
    const results = await Promise.all(ids.map((id) => sendFix(id, fix)));
    ids.forEach((id, i) => {
      if (!results[i]) orders.delete(id);
    });
    if (!stopped) onState("sharing", new Date(now));
  };

  onState("starting");

  if (isNativePlatform() && Capacitor.isPluginAvailable("BackgroundGeolocation")) {
    BackgroundGeolocation.addWatcher(
      {
        backgroundTitle: "Delivering with TubigLink",
        backgroundMessage: "Sharing your location with the customers you are delivering to.",
        requestPermissions: true,
        stale: false,
        distanceFilter: 10,
      },
      (position, error) => {
        if (error) {
          onState(error.code === "NOT_AUTHORIZED" ? "denied" : "unavailable");
          return;
        }
        if (!position) return;
        void handleFix({
          latitude: position.latitude,
          longitude: position.longitude,
          accuracy: position.accuracy ?? null,
          heading: position.bearing ?? null,
          speed: position.speed ?? null,
        });
      }
    )
      .then((id) => {
        if (stopped) void BackgroundGeolocation.removeWatcher({ id });
        else nativeWatcherId = id;
      })
      .catch(() => onState("unavailable"));
  } else if (typeof navigator !== "undefined" && "geolocation" in navigator) {
    webWatchId = navigator.geolocation.watchPosition(
      (pos) =>
        void handleFix({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy: pos.coords.accuracy ?? null,
          heading: pos.coords.heading ?? null,
          speed: pos.coords.speed ?? null,
        }),
      (err) => onState(err.code === err.PERMISSION_DENIED ? "denied" : "unavailable"),
      { enableHighAccuracy: true, maximumAge: 5_000, timeout: 20_000 }
    );
  } else {
    onState("unavailable");
  }

  return {
    setOrders(ids: string[]) {
      orders = new Set(ids);
    },
    async stop() {
      stopped = true;
      if (nativeWatcherId) await BackgroundGeolocation.removeWatcher({ id: nativeWatcherId }).catch(() => {});
      if (webWatchId !== null) navigator.geolocation.clearWatch(webWatchId);
      onState("off");
    },
  };
}

/** Open the phone's settings for this app (to allow location after a denial). */
export async function openLocationSettings(): Promise<void> {
  if (isNativePlatform() && Capacitor.isPluginAvailable("BackgroundGeolocation")) {
    await BackgroundGeolocation.openSettings().catch(() => {});
  }
}
