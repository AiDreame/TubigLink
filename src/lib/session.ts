import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import prisma from "@/lib/prisma";

export type SessionUser = { id: string; role: string };

/**
 * Returns the logged-in user, or null. Always use this (never a userId from the
 * request body or query string) to decide whose data a request may touch.
 */
export async function getSessionUser(): Promise<SessionUser | null> {
  const session = await getServerSession(authOptions);
  const id = (session?.user as any)?.id as string | undefined;
  if (!id) return null;
  return { id, role: ((session?.user as any)?.role as string) || "CUSTOMER" };
}

export function unauthorized() {
  return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
}

export function forbidden() {
  return NextResponse.json({ success: false, error: "Forbidden" }, { status: 403 });
}

/** True if the user is an admin, the station owner, or active staff of the station. */
export async function canManageStation(user: SessionUser, stationId: string): Promise<boolean> {
  if (user.role === "ADMIN") return true;
  const station = await prisma.station.findUnique({
    where: { id: stationId },
    select: { userId: true },
  });
  if (!station) return false;
  if (station.userId === user.id) return true;
  const staff = await prisma.stationStaff.findFirst({
    where: { stationId, userId: user.id, status: "ACTIVE" },
    select: { id: true },
  });
  return !!staff;
}

/** True if the user is an admin or the station owner (not staff). */
export async function ownsStation(user: SessionUser, stationId: string): Promise<boolean> {
  if (user.role === "ADMIN") return true;
  const station = await prisma.station.findUnique({
    where: { id: stationId },
    select: { userId: true },
  });
  return station?.userId === user.id;
}
