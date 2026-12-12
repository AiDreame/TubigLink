import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";

/**
 * GET /api/payments/check/[id]
 * Checks the payment status of an order by its ID.
 * Used by the frontend to poll after redirecting to GCash.
 */
export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const session = await getServerSession(authOptions);
    const user = session?.user as any;
    if (!user?.id) {
      return NextResponse.json({ success: false, error: "Authentication required" }, { status: 401 });
    }

    const orderId = params.id;

    if (!orderId) {
      return NextResponse.json(
        { success: false, error: "Missing order ID" },
        { status: 400 }
      );
    }

    const order = await prisma.order.findUnique({
      where: { id: orderId },
      select: {
        id: true,
        paymentStatus: true,
        paymentMethod: true,
        status: true,
        total: true,
        userId: true,
        stationId: true,
      },
    });

    let allowed = !!order && (order.userId === user.id || user.role === "ADMIN");
    if (order && !allowed) {
      const station = await prisma.station.findUnique({ where: { id: order.stationId }, select: { userId: true } });
      const staff = await prisma.stationStaff.findFirst({
        where: { stationId: order.stationId, userId: user.id, status: "ACTIVE" },
        select: { id: true },
      });
      allowed = station?.userId === user.id || !!staff;
    }

    if (!order || !allowed) {
      return NextResponse.json(
        { success: false, error: "Order not found" },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      data: { id: order.id, paymentStatus: order.paymentStatus, paymentMethod: order.paymentMethod, status: order.status, total: order.total },
    });
  } catch (error) {
    console.error("Payment status check error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to check payment status" },
      { status: 500 }
    );
  }
}