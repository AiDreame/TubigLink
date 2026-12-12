import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import prisma from "@/lib/prisma";

/**
 * POST /api/payments/webhook
 * Handles PayMongo webhook events.
 *
 * Every request must carry a valid PayMongo signature
 * (header "Paymongo-Signature: t=<ts>,te=<test sig>,li=<live sig>", where the
 * signature is HMAC-SHA256 of "<ts>.<raw body>" keyed with the webhook secret).
 * Set PAYMONGO_WEBHOOK_SECRET to the secret shown when the webhook was created.
 *
 * Flow for GCash sources:
 *   source.chargeable -> we create a Payment for the order total (this is what
 *                        actually charges the customer)
 *   payment.paid      -> order is marked PAID, if the amount matches the order
 *   payment.failed    -> order is marked FAILED
 */

const SIGNATURE_TOLERANCE_SECONDS = 5 * 60;

function verifySignature(header: string | null, rawBody: string, secret: string): boolean {
  if (!header) return false;
  const parts: Record<string, string> = {};
  for (const piece of header.split(",")) {
    const [k, v] = piece.split("=");
    if (k && v) parts[k.trim()] = v.trim();
  }
  const timestamp = parts.t;
  if (!timestamp || !/^\d+$/.test(timestamp)) return false;

  const age = Math.abs(Date.now() / 1000 - Number(timestamp));
  if (age > SIGNATURE_TOLERANCE_SECONDS) return false;

  const expected = crypto
    .createHmac("sha256", secret)
    .update(`${timestamp}.${rawBody}`)
    .digest("hex");

  // Live keys sign into "li", test keys into "te"
  const provided = process.env.PAYMONGO_SECRET_KEY?.startsWith("sk_live") ? parts.li : parts.te;
  if (!provided || provided.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(provided, "hex"), Buffer.from(expected, "hex"));
}

async function notifyStationOnPayment(orderId: string, paymentId: string) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: { total: true, station: { select: { userId: true } } },
  });
  if (!order) return;

  await prisma.notification.create({
    data: {
      userId: order.station.userId,
      type: "ORDER_STATUS",
      title: "New Order Received",
      message: `New order #${orderId.substring(0, 8)} — ₱${order.total.toFixed(2)} (Payment confirmed)`,
      data: JSON.stringify({ orderId, paymentId }),
    },
  });
}

function toCentavos(amount: number) {
  return Math.round(amount * 100);
}

export async function POST(req: NextRequest) {
  const secret = process.env.PAYMONGO_WEBHOOK_SECRET;
  if (!secret) {
    console.error("[PayMongo Webhook] PAYMONGO_WEBHOOK_SECRET is not set; rejecting request");
    return NextResponse.json({ error: "Webhook not configured" }, { status: 503 });
  }

  const rawBody = await req.text();
  const signature =
    req.headers.get("paymongo-signature") || req.headers.get("x-paymongo-signature");

  if (!verifySignature(signature, rawBody, secret)) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  let event;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  try {
    const eventType = event.data?.attributes?.type;
    const resource = event.data?.attributes?.data;
    const orderId = resource?.attributes?.metadata?.order_id;
    const amount = resource?.attributes?.amount;

    console.log(`[PayMongo Webhook] Event: ${eventType}`);

    if (!orderId) return NextResponse.json({ success: true });

    const order = await prisma.order.findUnique({
      where: { id: orderId },
      select: { id: true, total: true, paymentStatus: true },
    });
    if (!order) return NextResponse.json({ success: true });

    const amountMatches = typeof amount === "number" && amount === toCentavos(order.total);

    if (eventType === "source.chargeable") {
      if (order.paymentStatus === "PAID") return NextResponse.json({ success: true });
      if (!amountMatches) {
        console.error(`[PayMongo Webhook] Source amount ${amount} does not match order ${orderId} total`);
        return NextResponse.json({ success: true });
      }

      // The customer authorised GCash; now create the Payment that actually charges them.
      const secretKey = process.env.PAYMONGO_SECRET_KEY;
      if (!secretKey) {
        console.error("[PayMongo Webhook] PAYMONGO_SECRET_KEY missing; cannot create payment");
        return NextResponse.json({ error: "Payments not configured" }, { status: 503 });
      }
      const res = await fetch("https://api.paymongo.com/v1/payments", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Basic ${Buffer.from(secretKey + ":").toString("base64")}`,
        },
        body: JSON.stringify({
          data: {
            attributes: {
              amount,
              currency: "PHP",
              source: { id: resource.id, type: "source" },
              description: `Order ${orderId}`,
              metadata: { order_id: orderId },
            },
          },
        }),
      });
      if (!res.ok) {
        console.error("[PayMongo Webhook] Payment creation failed:", await res.text());
        // Non-2xx so PayMongo retries the event
        return NextResponse.json({ error: "Payment creation failed" }, { status: 502 });
      }
      // The order is marked PAID when the payment.paid event arrives.
    }

    if (eventType === "payment.paid") {
      if (!amountMatches) {
        console.error(`[PayMongo Webhook] Paid amount ${amount} does not match order ${orderId} total`);
        return NextResponse.json({ success: true });
      }
      if (order.paymentStatus !== "PAID") {
        await prisma.order.update({
          where: { id: orderId },
          data: { paymentStatus: "PAID", paymentId: resource.id },
        });
        await notifyStationOnPayment(orderId, resource.id);
      }
    }

    if (eventType === "payment.failed" && order.paymentStatus !== "PAID") {
      await prisma.order.update({
        where: { id: orderId },
        data: { paymentStatus: "FAILED" },
      });
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[PayMongo Webhook] Error:", error);
    // Non-2xx so PayMongo retries
    return NextResponse.json({ error: "Webhook processing failed" }, { status: 500 });
  }
}
