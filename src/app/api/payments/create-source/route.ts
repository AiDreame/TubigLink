import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { getSessionUser, unauthorized } from "@/lib/session";

/**
 * POST /api/payments/create-source
 * Creates a PayMongo Source for GCash payment.
 * Returns the checkout_url the customer needs to visit.
 *
 * Requires: PAYMONGO_SECRET_KEY and PAYMONGO_PUBLIC_KEY in env.
 * See: https://developers.paymongo.com/v1/reference#create-a-source
 */
export async function POST(req: NextRequest) {
  try {
    const secretKey = process.env.PAYMONGO_SECRET_KEY;
    if (!secretKey) {
      return NextResponse.json(
        { success: false, error: "PayMongo not configured" },
        { status: 500 }
      );
    }

    const user = await getSessionUser();
    if (!user) return unauthorized();

    const body = await req.json();
    const { orderId } = body;

    // The amount always comes from the order in the database, never from the client.
    const order = orderId
      ? await prisma.order.findUnique({
          where: { id: String(orderId) },
          select: { id: true, userId: true, total: true, paymentStatus: true },
        })
      : null;

    if (!order || order.userId !== user.id) {
      return NextResponse.json(
        { success: false, error: "Order not found" },
        { status: 404 }
      );
    }

    if (order.paymentStatus === "PAID") {
      return NextResponse.json(
        { success: false, error: "Order is already paid" },
        { status: 400 }
      );
    }

    const amount = order.total;
    const description = `Water delivery order #${order.id.slice(-8)}`;
    if (!amount || amount <= 0) {
      return NextResponse.json(
        { success: false, error: "Invalid amount" },
        { status: 400 }
      );
    }

    // PayMongo uses centavo format (PHP amount * 100)
    const amountCentavos = Math.round(amount * 100);
    const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";

    const payload = {
      data: {
        attributes: {
          type: "gcash",
          amount: amountCentavos,
          currency: "PHP",
          redirect: {
            success: `${appUrl}/payment/success?order_id=${order.id}`,
            failed: `${appUrl}/payment/cancel?order_id=${order.id}`,
          },
          description,
          metadata: {
            order_id: order.id,
          },
        },
      },
    };

    const res = await fetch("https://api.paymongo.com/v1/sources", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Basic ${Buffer.from(secretKey + ":").toString("base64")}`,
      },
      body: JSON.stringify(payload),
    });

    const data = await res.json();

    if (!res.ok) {
      console.error("PayMongo error:", JSON.stringify(data));
      return NextResponse.json(
        { success: false, error: data.errors?.[0]?.detail || "Payment source creation failed" },
        { status: 422 }
      );
    }

    const source = data.data;
    return NextResponse.json({
      success: true,
      data: {
        id: source.id,
        type: source.attributes.type,
        amount: source.attributes.amount,
        status: source.attributes.status,
        redirect: source.attributes.redirect,
        checkout_url: source.attributes.redirect?.checkout_url,
      },
    });
  } catch (error) {
    console.error("PayMongo create-source error:", error);
    return NextResponse.json(
      { success: false, error: "Payment initialization failed" },
      { status: 500 }
    );
  }
}