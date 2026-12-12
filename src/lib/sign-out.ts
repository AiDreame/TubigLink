import { signOut as nextAuthSignOut } from "next-auth/react";
import { unregisterPush } from "@/lib/push-client";

/** Sign out, first unregistering this phone from push notifications for the account. */
export async function signOut(options?: Parameters<typeof nextAuthSignOut>[0]) {
  await unregisterPush().catch(() => {});
  return nextAuthSignOut(options);
}
