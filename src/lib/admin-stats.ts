import prisma from "@/lib/prisma";

/**
 * Real platform metrics for admins. Used by the web admin dashboard
 * (/api/admin/overview) and by the Discord admin commands and daily summary,
 * so both always show the same numbers.
 */

export type StatsPeriod = "today" | "7d" | "30d" | "all";

export const PERIOD_LABELS: Record<StatsPeriod, string> = {
  today: "Today",
  "7d": "Last 7 days",
  "30d": "Last 30 days",
  all: "All time",
};

const OPEN_DISPUTE_STATUSES = ["OPEN", "UNDER_REVIEW"];

/** Start of the period in Philippine time (UTC+8, no DST). */
export function periodStart(period: StatsPeriod, now = new Date()): Date | null {
  if (period === "all") return null;
  const PH_OFFSET_MS = 8 * 60 * 60 * 1000;
  const phNow = new Date(now.getTime() + PH_OFFSET_MS);
  const phMidnightUtc =
    Date.UTC(phNow.getUTCFullYear(), phNow.getUTCMonth(), phNow.getUTCDate()) - PH_OFFSET_MS;
  const days = period === "today" ? 0 : period === "7d" ? 6 : 29;
  return new Date(phMidnightUtc - days * 24 * 60 * 60 * 1000);
}

export interface AdminOverview {
  period: StatsPeriod;
  periodLabel: string;
  generatedAt: string;
  totals: {
    activeStations: number;
    customers: number;
    providers: number;
    orders: number;
    activeCities: number;
  };
  inPeriod: {
    orders: number;
    deliveredOrders: number;
    cancelledOrders: number;
    gmv: number; // PHP, delivered orders
    paidOnline: number; // PHP, paymentStatus PAID and not COD
    newCustomers: number;
    newStations: number;
    failedPayments: number;
  };
  attention: {
    pendingOrders: number;
    pendingDocuments: number;
    stationsAwaitingApproval: number;
    openDisputes: number;
    openSupportTickets: number;
    payoutsAwaitingApproval: number;
  };
  daily: { date: string; orders: number; gmv: number }[];
}

export async function getAdminOverview(period: StatsPeriod = "7d"): Promise<AdminOverview> {
  const since = periodStart(period);
  const created = since ? { createdAt: { gte: since } } : {};

  const [
    activeStations,
    customers,
    providers,
    orders,
    cities,
    periodOrders,
    deliveredAgg,
    cancelledOrders,
    paidOnlineAgg,
    newCustomers,
    newStations,
    failedPayments,
    pendingOrders,
    pendingDocuments,
    stationsAwaitingApproval,
    openDisputes,
    openSupportTickets,
    payoutsAwaitingApproval,
  ] = await Promise.all([
    prisma.station.count({ where: { isActive: true } }),
    prisma.user.count({ where: { role: "CUSTOMER" } }),
    prisma.user.count({ where: { role: "PROVIDER" } }),
    prisma.order.count(),
    prisma.station.findMany({ where: { isActive: true }, select: { city: true }, distinct: ["city"] }),
    prisma.order.count({ where: created }),
    prisma.order.aggregate({ where: { ...created, status: "DELIVERED" }, _sum: { total: true }, _count: true }),
    prisma.order.count({ where: { ...created, status: "CANCELLED" } }),
    prisma.order.aggregate({
      where: { ...created, paymentStatus: "PAID", paymentMethod: { not: "COD" } },
      _sum: { total: true },
    }),
    prisma.user.count({ where: { ...created, role: "CUSTOMER" } }),
    prisma.station.count({ where: created }),
    prisma.order.count({ where: { ...created, paymentStatus: "FAILED" } }),
    prisma.order.count({ where: { status: "PENDING" } }),
    prisma.stationDocument.count({ where: { verificationStatus: "PENDING" } }),
    prisma.station.count({ where: { onboardingComplete: true, approvedAt: null } }),
    prisma.dispute.count({ where: { status: { in: OPEN_DISPUTE_STATUSES } } }),
    prisma.supportTicket.count({ where: { status: "OPEN" } }),
    prisma.payout.count({ where: { status: "DRAFT" } }),
  ]);

  // Daily series for the chart: last 7 days (or the period, capped at 30).
  const seriesDays = period === "30d" ? 30 : 7;
  const seriesStart = periodStart(seriesDays === 30 ? "30d" : "7d")!;
  const seriesOrders = await prisma.order.findMany({
    where: { createdAt: { gte: seriesStart } },
    select: { createdAt: true, total: true, status: true },
  });
  const daily: AdminOverview["daily"] = [];
  for (let i = 0; i < seriesDays; i++) {
    const dayStart = new Date(seriesStart.getTime() + i * 86400000);
    const dayEnd = new Date(dayStart.getTime() + 86400000);
    const inDay = seriesOrders.filter((o) => o.createdAt >= dayStart && o.createdAt < dayEnd);
    daily.push({
      // Label in PH time
      date: new Date(dayStart.getTime() + 8 * 3600000).toISOString().slice(0, 10),
      orders: inDay.length,
      gmv: inDay.filter((o) => o.status === "DELIVERED").reduce((s, o) => s + o.total, 0),
    });
  }

  return {
    period,
    periodLabel: PERIOD_LABELS[period],
    generatedAt: new Date().toISOString(),
    totals: { activeStations, customers, providers, orders, activeCities: cities.length },
    inPeriod: {
      orders: periodOrders,
      deliveredOrders: deliveredAgg._count,
      cancelledOrders,
      gmv: deliveredAgg._sum.total || 0,
      paidOnline: paidOnlineAgg._sum.total || 0,
      newCustomers,
      newStations,
      failedPayments,
    },
    attention: {
      pendingOrders,
      pendingDocuments,
      stationsAwaitingApproval,
      openDisputes,
      openSupportTickets,
      payoutsAwaitingApproval,
    },
    daily,
  };
}

export function peso(n: number): string {
  return "₱" + n.toLocaleString("en-PH", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}
