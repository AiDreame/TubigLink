import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { getSessionUser, unauthorized, forbidden, ownsStation } from "@/lib/session";

// GET /api/stations/[id] — Get station details with products and reviews
export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const { id } = params;

    const station = await prisma.station.findFirst({
      where: {
        OR: [{ id }, { slug: id }],
      },
      include: {
        products: {
          where: { isAvailable: true },
          orderBy: { price: "asc" },
        },
        deliveryZones: true,
        reviews: {
          include: {
            user: { select: { name: true, avatar: true } },
          },
          orderBy: { createdAt: "desc" },
          take: 20,
        },
        user: {
          select: { name: true, phone: true },
        },
      },
    });

    if (!station) {
      return NextResponse.json(
        { success: false, error: "Station not found" },
        { status: 404 }
      );
    }

    return NextResponse.json({ success: true, data: station });
  } catch (error) {
    console.error("Station fetch error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to fetch station" },
      { status: 500 }
    );
  }
}

// PUT /api/stations/[id] — Update station details
export async function PUT(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const { id } = params;
    const user = await getSessionUser();
    if (!user) return unauthorized();
    if (!(await ownsStation(user, id))) return forbidden();

    const body = await req.json();

    // Only these profile fields may be edited here. Ownership, verification,
    // ratings and featured status are never taken from the request.
    const EDITABLE = [
      "name", "description", "logo", "banner", "phone", "address", "barangay",
      "city", "province", "latitude", "longitude", "deliveryFee", "minOrder",
      "openingTime", "closingTime", "isActive",
    ] as const;
    const data: Record<string, unknown> = {};
    for (const key of EDITABLE) {
      if (body[key] !== undefined) data[key] = body[key];
    }
    for (const key of ["deliveryFee", "minOrder"]) {
      if (data[key] !== undefined && (typeof data[key] !== "number" || (data[key] as number) < 0)) {
        return NextResponse.json({ success: false, error: `Invalid ${key}` }, { status: 400 });
      }
    }

    const station = await prisma.station.update({
      where: { id },
      data,
    });

    return NextResponse.json({ success: true, data: station });
  } catch (error) {
    console.error("Station update error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to update station" },
      { status: 500 }
    );
  }
}