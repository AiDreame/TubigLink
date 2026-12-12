// Live delivery tracking: the driver's phone sends its position while an
// order is OUT_FOR_DELIVERY; the customer (and the station/admins) can see the
// latest position. Only the latest point is kept, and it is deleted as soon as
// the order leaves OUT_FOR_DELIVERY.

import prisma from "@/lib/prisma";

/** A position older than this is shown as "last seen …" rather than live. */
export const LIVE_STALE_AFTER_MS = 2 * 60 * 1000;
/** Rows not updated for this long are removed by maintenance. */
const PURGE_AFTER_MS = 2 * 60 * 60 * 1000;

export interface SessionLike {
  id: string;
  role?: string;
  staffId?: string;
}

interface OrderForTracking {
  id: string;
  userId: string;
  stationId: string;
  driverId: string | null;
  status: string;
  station: { userId: string };
}

async function activeStaffId(userId: string, stationId: string): Promise<string | null> {
  const staff = await prisma.stationStaff.findFirst({
    where: { userId, stationId, status: "ACTIVE" },
    select: { id: true },
  });
  return staff?.id ?? null;
}

/**
 * Who may SEND the position for an order: the driver assigned to it. If no
 * driver is assigned, the station owner or one of its active staff (small
 * stations where the owner delivers).
 */
export async function canShareLocation(user: SessionLike, order: OrderForTracking): Promise<boolean> {
  const staffId = await activeStaffId(user.id, order.stationId);
  if (order.driverId) return !!staffId && staffId === order.driverId;
  return order.station.userId === user.id || !!staffId;
}

/** Who may SEE the position: the order's customer, the station owner/staff, admins. */
export async function canViewLocation(user: SessionLike, order: OrderForTracking): Promise<boolean> {
  if (user.role === "ADMIN") return true;
  if (order.userId === user.id) return true;
  if (order.station.userId === user.id) return true;
  return !!(await activeStaffId(user.id, order.stationId));
}

export async function clearDeliveryLocation(orderId: string): Promise<void> {
  await prisma.deliveryLocation.deleteMany({ where: { orderId } });
}

/** Maintenance: delete positions that are stale or whose order is no longer out for delivery. */
export async function purgeDeliveryLocations(now = new Date()): Promise<number> {
  const res = await prisma.deliveryLocation.deleteMany({
    where: {
      OR: [
        { updatedAt: { lt: new Date(now.getTime() - PURGE_AFTER_MS) } },
        { order: { status: { not: "OUT_FOR_DELIVERY" } } },
      ],
    },
  });
  return res.count;
}

export interface LocationInput {
  latitude: number;
  longitude: number;
  accuracy: number | null;
  heading: number | null;
  speed: number | null;
}

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/** Validate a position sent by a phone; null when it is not a usable position. */
export function parseLocationInput(body: unknown): LocationInput | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  const latitude = num(b.latitude);
  const longitude = num(b.longitude);
  if (latitude === null || longitude === null) return null;
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  const accuracy = num(b.accuracy);
  const heading = num(b.heading);
  const speed = num(b.speed);
  return {
    latitude,
    longitude,
    accuracy: accuracy !== null && accuracy >= 0 && accuracy < 100000 ? accuracy : null,
    heading: heading !== null && heading >= 0 && heading <= 360 ? heading : null,
    speed: speed !== null && speed >= 0 && speed < 100 ? speed : null,
  };
}
