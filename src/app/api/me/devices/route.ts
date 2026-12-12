import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import prisma from "@/lib/prisma";
import { rateLimit, tooManyRequests } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

function parse(body: unknown): { token: string; platform: string } | null {
  if (!body || typeof body !== "object") return null;
  const { token, platform } = body as Record<string, unknown>;
  if (typeof token !== "string" || token.length < 20 || token.length > 4096 || !/^[\w:.\-]+$/.test(token)) return null;
  const p = platform === "ios" || platform === "android" ? platform : null;
  return p ? { token, platform: p } : null;
}

// POST /api/me/devices — the app registers this phone for push notifications.
// A token belongs to one phone; if another account signed in on it before, it moves to this user.
export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  const userId = (session?.user as { id?: string } | undefined)?.id;
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const rl = rateLimit(`devices:${userId}`, 20, 60 * 60_000);
  if (!rl.ok) return tooManyRequests("Too many device registrations.", rl.retryAfterSec);

  const input = parse(await req.json().catch(() => null));
  if (!input) return NextResponse.json({ error: "Invalid device token" }, { status: 400 });

  await prisma.deviceToken.upsert({
    where: { token: input.token },
    create: { userId, token: input.token, platform: input.platform },
    update: { userId, platform: input.platform },
  });
  // Keep the list short: at most 10 phones per account.
  const extra = await prisma.deviceToken.findMany({
    where: { userId },
    orderBy: { updatedAt: "desc" },
    skip: 10,
    select: { id: true },
  });
  if (extra.length) await prisma.deviceToken.deleteMany({ where: { id: { in: extra.map((d) => d.id) } } });
  return NextResponse.json({ success: true });
}

// DELETE /api/me/devices — on sign-out, stop pushing to this phone.
export async function DELETE(req: NextRequest) {
  const session = await getServerSession(authOptions);
  const userId = (session?.user as { id?: string } | undefined)?.id;
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { token?: unknown } | null;
  if (typeof body?.token !== "string") return NextResponse.json({ error: "Missing token" }, { status: 400 });
  await prisma.deviceToken.deleteMany({ where: { token: body.token, userId } });
  return NextResponse.json({ success: true });
}
