import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { normalizeCityName } from "@/lib/ph-locations";
import { inCity, inProvince, matchesQuery, stationRegionId } from "@/lib/location-match";

// GET /api/stations — List all active stations with optional filters
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const city = searchParams.get("city");
    const province = searchParams.get("province");
    const barangay = searchParams.get("barangay");
    const featured = searchParams.get("featured");
    const query = searchParams.get("query");
    const waterType = searchParams.get("type");
    const limit = Math.min(Math.max(1, Math.floor(Number(searchParams.get("limit")) || 20)), 50);
    const page = Math.max(1, Math.floor(Number(searchParams.get("page")) || 1));
    const region = searchParams.get("region");

    // Database-side filters (exact fields). Location and text matching run
    // below in code, because SQLite cannot compare accent-insensitively and
    // place names need normalizing ("Paranaque" = "Parañaque", "NCR" =
    // "Metro Manila", "Cebu" = "Cebu City").
    const where: any = { isActive: true };
    if (featured === "true") where.isFeatured = true;
    if (waterType) {
      where.products = {
        some: { type: waterType.toUpperCase(), isAvailable: true },
      };
    }

    const candidates = await prisma.station.findMany({
      where,
      select: { id: true, name: true, description: true, barangay: true, city: true, province: true },
      orderBy: [{ isFeatured: "desc" }, { rating: "desc" }, { id: "asc" }],
      take: 10000,
    });

    const barangayKey = barangay ? normalizeCityName(barangay) : "";
    const matched = candidates.filter((s) => {
      if (city ? !inCity(s, city, province) : province ? !inProvince(s, province) : false) return false;
      if (region && stationRegionId(s) !== region) return false;
      if (barangayKey && !normalizeCityName(s.barangay || "").includes(barangayKey)) return false;
      if (query && !matchesQuery(s, query)) return false;
      return true;
    });

    const total = matched.length;
    const pageIds = matched.slice((page - 1) * limit, page * limit).map((s) => s.id);
    const rows = pageIds.length
      ? await prisma.station.findMany({
          where: { id: { in: pageIds } },
          include: {
            products: {
              where: { isAvailable: true },
              take: 5,
            },
            deliveryZones: true,
            _count: { select: { reviews: true } },
          },
        })
      : [];
    const byId = new Map(rows.map((r) => [r.id, r]));
    const stations = pageIds.map((id) => byId.get(id)).filter(Boolean);

    return NextResponse.json({
      success: true,
      data: stations,
      total,
      page,
      pageSize: limit,
      hasMore: page * limit < total,
    });
  } catch (error) {
    console.error("Stations fetch error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to fetch stations" },
      { status: 500 }
    );
  }
}

// POST /api/stations — Create a new station (PROVIDER only)
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    // The owner is always the logged-in user, never a userId from the request.
    const session = await getServerSession(authOptions);
    const userId = (session?.user as any)?.id as string | undefined;
    if (!userId) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }
    const { name, address, barangay, city, province, phone } = body;

    if (!name) {
      return NextResponse.json(
        { error: "User ID and station name are required" },
        { status: 400 }
      );
    }

    // Check if user exists and is a provider
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.role !== "PROVIDER") {
      return NextResponse.json(
        { error: "Only providers can create stations" },
        { status: 403 }
      );
    }

    const slug = name
      .toLowerCase()
      .replace(/[^\w\s-]/g, "")
      .replace(/[\s_]+/g, "-")
      .substring(0, 50) + "-" + Math.random().toString(36).substring(2, 6);

    const station = await prisma.station.create({
      data: {
        userId,
        name,
        slug,
        address: address || "",
        barangay: barangay || "",
        city: city || "Manila",
        province: province || "Metro Manila",
        phone,
      },
    });

    return NextResponse.json({ success: true, data: station }, { status: 201 });
  } catch (error) {
    console.error("Station creation error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to create station" },
      { status: 500 }
    );
  }
}