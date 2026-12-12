import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getAdminOverview, type StatsPeriod } from "@/lib/admin-stats";

export const dynamic = "force-dynamic";

const PERIODS: StatsPeriod[] = ["today", "7d", "30d", "all"];

// GET /api/admin/overview?period=today|7d|30d|all — real platform metrics (admins only)
export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user || (session.user as any).role !== "ADMIN") {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }
  const requested = new URL(req.url).searchParams.get("period") as StatsPeriod | null;
  const period = requested && PERIODS.includes(requested) ? requested : "7d";
  try {
    const data = await getAdminOverview(period);
    return NextResponse.json({ success: true, data });
  } catch (error) {
    console.error("Admin overview error:", error);
    return NextResponse.json({ success: false, error: "Failed to load overview" }, { status: 500 });
  }
}
