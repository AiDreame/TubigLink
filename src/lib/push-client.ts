/**
 * App side of push notifications (Firebase Cloud Messaging).
 * Safe no-ops in a browser, or when the Firebase plugin/config is missing.
 */
import { Capacitor, registerPlugin } from "@capacitor/core";
import { isNativePlatform } from "@/lib/native";

interface FirebaseMessagingPlugin {
  checkPermissions(): Promise<{ receive: string }>;
  requestPermissions(): Promise<{ receive: string }>;
  getToken(): Promise<{ token: string }>;
  deleteToken(): Promise<void>;
  addListener(
    event: "notificationActionPerformed",
    cb: (e: { notification: { data?: Record<string, unknown> } }) => void
  ): Promise<{ remove: () => Promise<void> }>;
  addListener(event: "tokenReceived", cb: (e: { token: string }) => void): Promise<{ remove: () => Promise<void> }>;
}

// Registered by name so the web build never bundles the Firebase JS SDK.
const FirebaseMessaging = registerPlugin<FirebaseMessagingPlugin>("FirebaseMessaging");

const STORAGE_KEY = "tubiglink-push-token";

function available(): boolean {
  return isNativePlatform() && Capacitor.isPluginAvailable("FirebaseMessaging");
}

async function saveToken(token: string): Promise<void> {
  const res = await fetch("/api/me/devices", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token, platform: Capacitor.getPlatform() }),
  });
  if (res.ok) localStorage.setItem(STORAGE_KEY, token);
}

/** Ask for permission (once) and register this phone for the signed-in user. */
export async function registerPush(): Promise<void> {
  if (!available()) return;
  try {
    let perm = await FirebaseMessaging.checkPermissions();
    if (perm.receive === "prompt" || perm.receive === "prompt-with-rationale") {
      perm = await FirebaseMessaging.requestPermissions();
    }
    if (perm.receive !== "granted") return;
    const { token } = await FirebaseMessaging.getToken();
    if (token) await saveToken(token);
  } catch (err) {
    console.warn("[push] registration skipped:", err);
  }
}

/** Keep the server's copy up to date when Firebase rotates the token. */
export function watchTokenRefresh(): () => void {
  if (!available()) return () => {};
  let handle: { remove: () => Promise<void> } | undefined;
  void FirebaseMessaging.addListener("tokenReceived", (e) => {
    if (e.token) void saveToken(e.token).catch(() => {});
  }).then((h) => (handle = h));
  return () => void handle?.remove();
}

/** Tapping a notification opens the screen it links to. */
export function watchNotificationTaps(open: (path: string) => void): () => void {
  if (!available()) return () => {};
  let handle: { remove: () => Promise<void> } | undefined;
  void FirebaseMessaging.addListener("notificationActionPerformed", (e) => {
    const link = e.notification?.data?.link;
    // Only in-app paths; never an outside address from a notification.
    if (typeof link === "string" && link.startsWith("/") && !link.startsWith("//")) open(link);
  }).then((h) => (handle = h));
  return () => void handle?.remove();
}

/** On sign-out: stop pushing this account's notifications to this phone. */
export async function unregisterPush(): Promise<void> {
  if (typeof window === "undefined") return;
  const token = localStorage.getItem(STORAGE_KEY);
  if (!token) return;
  localStorage.removeItem(STORAGE_KEY);
  await fetch("/api/me/devices", {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token }),
  }).catch(() => {});
}
