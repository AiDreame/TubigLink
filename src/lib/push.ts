// Push notifications to the Android/iOS app through Firebase Cloud Messaging
// (HTTP v1 API). Every in-app notification is also pushed to the user's
// phones (see notifications.ts). Does nothing until FIREBASE_SERVICE_ACCOUNT
// is set, so the app works the same without Firebase.
//
// FIREBASE_SERVICE_ACCOUNT: the service-account key JSON from Firebase
// (Project settings → Service accounts → Generate new private key), either as
// the raw JSON or base64-encoded. Keep it secret.

import crypto from "crypto";
import prisma from "@/lib/prisma";

interface ServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
}

let cachedAccount: ServiceAccount | null | undefined;
let cachedToken: { value: string; expiresAt: number } | null = null;

function serviceAccount(): ServiceAccount | null {
  if (cachedAccount !== undefined) return cachedAccount;
  const raw = (process.env.FIREBASE_SERVICE_ACCOUNT || "").trim();
  let account: ServiceAccount | null = null;
  if (raw) {
    try {
      const json = raw.startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8");
      const parsed = JSON.parse(json);
      if (parsed.project_id && parsed.client_email && parsed.private_key) account = parsed;
      else console.error("[push] FIREBASE_SERVICE_ACCOUNT is missing project_id, client_email or private_key");
    } catch {
      console.error("[push] FIREBASE_SERVICE_ACCOUNT is not valid JSON");
    }
  }
  cachedAccount = account;
  return account;
}

export function pushConfigured(): boolean {
  return !!serviceAccount();
}

const b64url = (buf: Buffer | string) =>
  Buffer.from(buf).toString("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");

/** OAuth2 access token for FCM, from a self-signed service-account JWT (cached ~55 min). */
async function accessToken(sa: ServiceAccount): Promise<string> {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) return cachedToken.value;
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = b64url(
    JSON.stringify({
      iss: sa.client_email,
      scope: "https://www.googleapis.com/auth/firebase.messaging",
      aud: "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600,
    })
  );
  const signature = b64url(crypto.createSign("RSA-SHA256").update(`${header}.${claims}`).sign(sa.private_key));
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${header}.${claims}.${signature}`,
    }),
  });
  if (!res.ok) throw new Error(`Google token request failed: HTTP ${res.status}`);
  const json = (await res.json()) as { access_token: string; expires_in: number };
  cachedToken = { value: json.access_token, expiresAt: Date.now() + json.expires_in * 1000 };
  return json.access_token;
}

export interface PushMessage {
  title: string;
  body: string;
  /** In-app path opened when the notification is tapped, e.g. /orders/<id>. */
  link?: string | null;
}

/** Send to one device token. Returns "gone" when the token is no longer valid. */
async function sendToToken(sa: ServiceAccount, token: string, msg: PushMessage): Promise<"ok" | "gone" | "error"> {
  const res = await fetch(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(sa.project_id)}/messages:send`, {
    method: "POST",
    headers: { Authorization: `Bearer ${await accessToken(sa)}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      message: {
        token,
        notification: { title: msg.title.slice(0, 120), body: msg.body.slice(0, 400) },
        data: msg.link ? { link: msg.link } : {},
        android: { priority: "high", notification: { sound: "default" } },
        apns: { payload: { aps: { sound: "default" } } },
      },
    }),
  });
  if (res.ok) return "ok";
  if (res.status === 404 || res.status === 410) return "gone";
  const text = await res.text().catch(() => "");
  if (text.includes("UNREGISTERED") || text.includes("registration-token-not-registered")) return "gone";
  console.error(`[push] FCM send failed: HTTP ${res.status} ${text.slice(0, 200)}`);
  return "error";
}

/**
 * Push to every phone a user is signed in on. Fire-and-forget: never throws.
 * Tokens Firebase reports as no longer valid are deleted.
 */
export async function sendPushToUser(userId: string, msg: PushMessage): Promise<void> {
  const sa = serviceAccount();
  if (!sa) return;
  try {
    const devices = await prisma.deviceToken.findMany({ where: { userId }, select: { token: true } });
    if (devices.length === 0) return;
    const results = await Promise.all(devices.map((d) => sendToToken(sa, d.token, msg).catch(() => "error" as const)));
    const gone = devices.filter((_, i) => results[i] === "gone").map((d) => d.token);
    if (gone.length) await prisma.deviceToken.deleteMany({ where: { token: { in: gone } } });
  } catch (error) {
    console.error("[push] send failed (non-blocking):", error);
  }
}
