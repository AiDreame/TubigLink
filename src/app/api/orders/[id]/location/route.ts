import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { rateLimit, tooManyRequests } from "@/lib/rate-limit";
import {
  LIVE_STALE_AFTER_MS,
  canShareLocation,
  canViewLocation,
  parseLocationInput,
} from "@/lib/delivery-tracking";

export const dynamic = "force-dynamic";

async function getSessionUser(): Promise<{ id: string; role?: string; staffId?: string } | null> {
  const session = await getServerSession(authOptions);
  const u = session?.user as { id?: string; role?: string; staffId?: string } | undefined;
  return u?.id ? { id: u.id, role: u.role, staffId: u.staffId } : null;
}

function unauthorized() {
  return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
}

async function loadOrder(id: string) {
  return prisma.order.findUnique({
    where: { id },
    select: {
      id: true,
      userId: true,
      stationId: true,
      driverId: true,
      status: true,
      station: { select: { userId: true, name: true, latitude: true, longitude: true } },
      address: { select: { latitude: true, longitude: true } },
      driver: { select: { name: true } },
    },
  });
}

// POST /api/orders/[id]/location — the delivering driver's phone sends its position.
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const user = await getSessionUser();
  if (!user) return unauthorized();

  // A phone sends about one position every 5–10 s; allow bursts, block floods.
  const rl = rateLimit(`deliveryloc:${user.id}`, 60, 60_000);
  if (!rl.ok) return tooManyRequests("Too many location updates.", rl.retryAfterSec);

  const order = await loadOrder(params.id);
  if (!order) return NextResponse.json({ error: "Order not found" }, { status: 404 });
  if (!(await canShareLocation(user, order))) {
    return NextResponse.json({ error: "Only the person delivering this order can share its location" }, { status: 403 });
  }
  if (order.status !== "OUT_FOR_DELIVERY") {
    // Tells the phone to stop sharing for this order.
    return NextResponse.json({ error: "Order is not out for delivery", stop: true }, { status: 409 });
  }

  const loc = parseLocationInput(await req.json().catch(() => null));
  if (!loc) return NextResponse.json({ error: "Invalid position" }, { status: 400 });

  await prisma.deliveryLocation.upsert({
    where: { orderId: order.id },
    create: { orderId: order.id, ...loc, sharedBy: user.id },
    update: { ...loc, sharedBy: user.id },
  });
  return NextResponse.json({ success: true });
}

// GET /api/orders/[id]/location — the customer's map (also station staff and admins).
export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const user = await getSessionUser();
  if (!user) return unauthorized();

  const order = await loadOrder(params.id);
  if (!order) return NextResponse.json({ error: "Order not found" }, { status: 404 });
  if (!(await canViewLocation(user, order))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const point = (lat: number | null | undefined, lng: number | null | undefined) =>
    lat != null && lng != null ? { latitude: lat, longitude: lng } : null;

  const base = {
    status: order.status,
    destination: point(order.address?.latitude, order.address?.longitude),
    station: point(order.station.latitude, order.station.longitude),
  };

  if (order.status !== "OUT_FOR_DELIVERY") {
    return NextResponse.json({ success: true, data: { ...base, active: false, driver: null } }, { headers: { "Cache-Control": "no-store" } });
  }

  const loc = await prisma.deliveryLocation.findUnique({ where: { orderId: order.id } });
  const ageMs = loc ? Date.now() - loc.updatedAt.getTime() : null;
  return NextResponse.json(
    {
      success: true,
      data: {
        ...base,
        active: true,
        driverName: order.driver?.name || null,
        driver: loc
          ? {
              latitude: loc.latitude,
              longitude: loc.longitude,
              accuracy: loc.accuracy,
              heading: loc.heading,
              speed: loc.speed,
              updatedAt: loc.updatedAt.toISOString(),
              live: ageMs !== null && ageMs <= LIVE_STALE_AFTER_MS,
            }
          : null,
      },
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
