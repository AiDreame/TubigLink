import prisma from "@/lib/prisma";
import { getAdminOverview, peso, PERIOD_LABELS, type StatsPeriod } from "@/lib/admin-stats";

/**
 * Discord admin dashboard.
 *
 * Slash commands are registered and received by scripts/discord-bot.mjs, which
 * forwards them to /api/webhooks/discord as `admin_command` (shared-secret
 * authenticated). This module checks the caller's Discord roles against
 * DISCORD_ADMIN_ROLE_ID and builds the reply embeds. All commands are
 * read-only; document approval keeps using the existing buttons, which are now
 * also restricted to the admin role.
 *
 * Env:
 *   DISCORD_ADMIN_ROLE_ID     role allowed to use admin commands and doc buttons (REQUIRED)
 *   DISCORD_ADMIN_CHANNEL_ID  channel for the daily summary (optional)
 *   DISCORD_DAILY_SUMMARY_HOUR  hour in PH time to post it, 0-23 (default 8)
 */

const COLOR_BLUE = 0x2563eb;
const COLOR_ORANGE = 0xf59e0b;
const COLOR_RED = 0xdc2626;
const COLOR_GREEN = 0x16a34a;

export interface DiscordEmbed {
  title?: string;
  description?: string;
  color?: number;
  url?: string;
  fields?: { name: string; value: string; inline?: boolean }[];
  footer?: { text: string };
  timestamp?: string;
}
export interface DiscordReply {
  content?: string;
  embeds?: DiscordEmbed[];
}

export function getAdminRoleId(): string | null {
  return process.env.DISCORD_ADMIN_ROLE_ID?.trim() || null;
}

/** True only when an admin role is configured and the member holds it. */
export function hasDiscordAdminRole(roles: unknown): boolean {
  const roleId = getAdminRoleId();
  if (!roleId || !Array.isArray(roles)) return false;
  return roles.map(String).includes(roleId);
}

function appUrl(path = ""): string {
  const base = (process.env.NEXT_PUBLIC_APP_URL || process.env.NEXTAUTH_URL || "").replace(/\/$/, "");
  return base ? `${base}${path}` : "";
}

/** Escape Discord markdown in user-supplied text and cap its length. */
function clean(s: string | null | undefined, max = 80): string {
  const t = (s ?? "").replace(/[\\*_`~|>]/g, (c) => `\\${c}`).replace(/@/g, "@​");
  return t.length > max ? t.slice(0, max - 1) + "…" : t || "—";
}

function shortId(id: string): string {
  return id.slice(-8);
}

function ago(d: Date): string {
  const mins = Math.round((Date.now() - d.getTime()) / 60000);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 48) return `${hrs}h ago`;
  return `${Math.round(hrs / 24)}d ago`;
}

export const ADMIN_COMMANDS = [
  {
    name: "stats",
    description: "Platform numbers: orders, revenue, users, stations",
    options: [
      {
        type: 3,
        name: "period",
        description: "Time period (default: today)",
        required: false,
        choices: [
          { name: "Today", value: "today" },
          { name: "Last 7 days", value: "7d" },
          { name: "Last 30 days", value: "30d" },
          { name: "All time", value: "all" },
        ],
      },
    ],
  },
  { name: "attention", description: "Everything waiting on an admin right now" },
  {
    name: "orders",
    description: "Most recent orders",
    options: [
      {
        type: 3,
        name: "status",
        description: "Only orders with this status",
        required: false,
        choices: ["PENDING", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"].map((s) => ({ name: s, value: s })),
      },
    ],
  },
  {
    name: "station",
    description: "Look up a station by name, slug or phone",
    options: [{ type: 3, name: "query", description: "Name, slug or phone", required: true }],
  },
  {
    name: "user",
    description: "Look up a user by phone number",
    options: [{ type: 3, name: "phone", description: "Phone number, e.g. 09171234567", required: true }],
  },
  { name: "disputes", description: "Open disputes" },
  { name: "failed-payments", description: "Recent failed payments" },
] as const;

export async function buildStatsReply(period: StatsPeriod, title?: string): Promise<DiscordReply> {
  const o = await getAdminOverview(period);
  const a = o.attention;
  const attentionLines = [
    a.pendingDocuments && `📄 ${a.pendingDocuments} document(s) to review`,
    a.stationsAwaitingApproval && `🏪 ${a.stationsAwaitingApproval} station(s) awaiting approval`,
    a.openDisputes && `⚠️ ${a.openDisputes} open dispute(s)`,
    a.openSupportTickets && `🎫 ${a.openSupportTickets} open support ticket(s)`,
    a.payoutsAwaitingApproval && `💸 ${a.payoutsAwaitingApproval} payout(s) to approve`,
    a.pendingOrders && `⏳ ${a.pendingOrders} order(s) not yet accepted by stations`,
  ].filter(Boolean);

  return {
    embeds: [
      {
        title: title || `📊 TubigLink — ${PERIOD_LABELS[period]}`,
        color: COLOR_BLUE,
        url: appUrl("/admin") || undefined,
        fields: [
          { name: "Orders", value: `${o.inPeriod.orders}`, inline: true },
          { name: "Delivered", value: `${o.inPeriod.deliveredOrders}`, inline: true },
          { name: "Cancelled", value: `${o.inPeriod.cancelledOrders}`, inline: true },
          { name: "Delivered value", value: peso(o.inPeriod.gmv), inline: true },
          { name: "Paid online", value: peso(o.inPeriod.paidOnline), inline: true },
          { name: "Failed payments", value: `${o.inPeriod.failedPayments}`, inline: true },
          { name: "New customers", value: `${o.inPeriod.newCustomers}`, inline: true },
          { name: "New stations", value: `${o.inPeriod.newStations}`, inline: true },
          { name: "​", value: "​", inline: true },
          {
            name: "Totals",
            value: `${o.totals.activeStations} active stations in ${o.totals.activeCities} cities · ${o.totals.customers} customers · ${o.totals.orders} orders`,
          },
          { name: "Needs attention", value: attentionLines.length ? attentionLines.join("\n") : "✅ Nothing waiting" },
        ],
        footer: { text: "Times in Philippine time" },
        timestamp: o.generatedAt,
      },
    ],
  };
}

async function buildAttentionReply(): Promise<DiscordReply> {
  const [docs, stations, disputes, tickets, payouts] = await Promise.all([
    prisma.stationDocument.findMany({
      where: { verificationStatus: "PENDING" },
      orderBy: { uploadedAt: "asc" },
      take: 10,
      select: { id: true, type: true, uploadedAt: true, station: { select: { name: true } } },
    }),
    prisma.station.findMany({
      where: { onboardingComplete: true, approvedAt: null },
      orderBy: { createdAt: "asc" },
      take: 10,
      select: { id: true, name: true, city: true, createdAt: true },
    }),
    prisma.dispute.findMany({
      where: { status: { in: ["OPEN", "UNDER_REVIEW"] } },
      orderBy: { openedAt: "asc" },
      take: 10,
      select: { id: true, type: true, status: true, openedAt: true, amountHeldCentavos: true },
    }),
    prisma.supportTicket.count({ where: { status: "OPEN" } }),
    prisma.payout.count({ where: { status: "DRAFT" } }),
  ]);

  const list = (rows: string[], empty: string) => (rows.length ? rows.join("\n").slice(0, 1024) : empty);
  const total = docs.length + stations.length + disputes.length + tickets + payouts;

  return {
    embeds: [
      {
        title: "🚨 Needs attention",
        color: total ? COLOR_ORANGE : COLOR_GREEN,
        url: appUrl("/admin") || undefined,
        fields: [
          {
            name: `Documents to review (${docs.length}${docs.length === 10 ? "+" : ""})`,
            value: list(docs.map((d) => `• ${clean(d.station.name, 40)} — ${d.type} (${ago(d.uploadedAt)})`), "None"),
          },
          {
            name: `Stations awaiting approval (${stations.length}${stations.length === 10 ? "+" : ""})`,
            value: list(stations.map((s) => `• ${clean(s.name, 40)}, ${clean(s.city, 30)} (${ago(s.createdAt)})`), "None"),
          },
          {
            name: `Open disputes (${disputes.length}${disputes.length === 10 ? "+" : ""})`,
            value: list(
              disputes.map((d) => `• \`${shortId(d.id)}\` ${clean(d.type, 30)} · ${d.status} · ${peso(d.amountHeldCentavos / 100)} held (${ago(d.openedAt)})`),
              "None"
            ),
          },
          { name: "Support tickets open", value: `${tickets}`, inline: true },
          { name: "Payouts to approve", value: `${payouts}`, inline: true },
        ],
      },
    ],
  };
}

async function buildOrdersReply(status?: string): Promise<DiscordReply> {
  const valid = ["PENDING", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"];
  const where = status && valid.includes(status) ? { status } : {};
  const orders = await prisma.order.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: 15,
    select: {
      id: true,
      status: true,
      paymentMethod: true,
      paymentStatus: true,
      total: true,
      createdAt: true,
      station: { select: { name: true } },
    },
  });
  const lines = orders.map(
    (o) =>
      `\`${shortId(o.id)}\` ${peso(o.total)} · ${o.status} · ${o.paymentMethod}/${o.paymentStatus} · ${clean(o.station.name, 30)} · ${ago(o.createdAt)}`
  );
  return {
    embeds: [
      {
        title: `🧾 Recent orders${where.status ? ` — ${where.status}` : ""}`,
        color: COLOR_BLUE,
        description: lines.length ? lines.join("\n").slice(0, 4000) : "No orders found.",
      },
    ],
  };
}

async function buildStationReply(query: string): Promise<DiscordReply> {
  const q = query.trim().slice(0, 80);
  if (!q) return { content: "Give a station name, slug or phone." };
  const stations = await prisma.station.findMany({
    where: { OR: [{ name: { contains: q } }, { slug: { contains: q } }, { phone: { contains: q } }] },
    take: 5,
    select: {
      id: true,
      name: true,
      slug: true,
      city: true,
      phone: true,
      isActive: true,
      approvedAt: true,
      onboardingComplete: true,
      rating: true,
      totalReviews: true,
      user: { select: { name: true, phone: true } },
      _count: { select: { orders: true, products: true } },
    },
  });
  if (!stations.length) return { content: `No station matches "${clean(q, 40)}".` };

  const ids = stations.map((s) => s.id);
  const [pendingDocs, revenue] = await Promise.all([
    prisma.stationDocument.groupBy({ by: ["stationId"], where: { stationId: { in: ids }, verificationStatus: "PENDING" }, _count: true }),
    prisma.order.groupBy({ by: ["stationId"], where: { stationId: { in: ids }, status: "DELIVERED" }, _sum: { total: true } }),
  ]);

  return {
    embeds: stations.map((s) => {
      const status = !s.isActive ? "⛔ Inactive" : s.approvedAt ? "✅ Approved" : s.onboardingComplete ? "🕒 Awaiting approval" : "📝 Onboarding";
      return {
        title: `🏪 ${clean(s.name, 100)}`,
        color: s.approvedAt && s.isActive ? COLOR_GREEN : COLOR_ORANGE,
        url: appUrl(`/stations/${s.slug}`) || undefined,
        fields: [
          { name: "Status", value: status, inline: true },
          { name: "City", value: clean(s.city, 40), inline: true },
          { name: "Rating", value: `${s.rating.toFixed(2)} (${s.totalReviews})`, inline: true },
          { name: "Owner", value: `${clean(s.user?.name, 40)} · ${clean(s.user?.phone, 20)}`, inline: true },
          { name: "Station phone", value: clean(s.phone, 20), inline: true },
          { name: "Orders / products", value: `${s._count.orders} / ${s._count.products}`, inline: true },
          { name: "Delivered value", value: peso(revenue.find((r) => r.stationId === s.id)?._sum.total || 0), inline: true },
          { name: "Docs pending", value: `${pendingDocs.find((d) => d.stationId === s.id)?._count || 0}`, inline: true },
          { name: "ID", value: `\`${s.id}\``, inline: true },
        ],
      };
    }),
  };
}

async function buildUserReply(phone: string): Promise<DiscordReply> {
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 7) return { content: "Give a full phone number." };
  // Accept 09xx…, 639xx…, +639xx…
  const local = digits.startsWith("63") ? "0" + digits.slice(2) : digits;
  const user = await prisma.user.findFirst({
    where: { OR: [{ phone: local }, { phone: digits }, { phone: `+${digits}` }] },
    select: {
      id: true,
      name: true,
      phone: true,
      email: true,
      role: true,
      createdAt: true,
      _count: { select: { orders: true, stations: true } },
    },
  });
  if (!user) return { content: `No user with phone ${clean(phone, 20)}.` };
  const [spent, lastOrder] = await Promise.all([
    prisma.order.aggregate({ where: { userId: user.id, status: "DELIVERED" }, _sum: { total: true } }),
    prisma.order.findFirst({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, select: { createdAt: true, status: true } }),
  ]);
  return {
    embeds: [
      {
        title: `👤 ${clean(user.name, 100)}`,
        color: COLOR_BLUE,
        fields: [
          { name: "Role", value: user.role, inline: true },
          { name: "Phone", value: clean(user.phone, 20), inline: true },
          { name: "Email", value: clean(user.email, 60), inline: true },
          { name: "Joined", value: user.createdAt.toISOString().slice(0, 10), inline: true },
          { name: "Orders", value: `${user._count.orders}`, inline: true },
          { name: "Delivered spend", value: peso(spent._sum.total || 0), inline: true },
          { name: "Last order", value: lastOrder ? `${ago(lastOrder.createdAt)} (${lastOrder.status})` : "—", inline: true },
          { name: "Stations owned", value: `${user._count.stations}`, inline: true },
          { name: "ID", value: `\`${user.id}\``, inline: true },
        ],
      },
    ],
  };
}

async function buildDisputesReply(): Promise<DiscordReply> {
  const disputes = await prisma.dispute.findMany({
    where: { status: { in: ["OPEN", "UNDER_REVIEW"] } },
    orderBy: { openedAt: "asc" },
    take: 15,
    select: { id: true, orderId: true, type: true, status: true, openedAt: true, responseDeadlineAt: true, amountHeldCentavos: true, description: true },
  });
  const lines = disputes.map((d) => {
    const overdue = d.responseDeadlineAt < new Date() ? " ⏰ station response overdue" : "";
    return `\`${shortId(d.id)}\` ${clean(d.type, 30)} · ${d.status} · ${peso(d.amountHeldCentavos / 100)} held · order \`${shortId(d.orderId)}\` · ${ago(d.openedAt)}${overdue}\n> ${clean(d.description, 120)}`;
  });
  return {
    embeds: [
      {
        title: `⚠️ Open disputes (${disputes.length}${disputes.length === 15 ? "+" : ""})`,
        color: disputes.length ? COLOR_RED : COLOR_GREEN,
        url: appUrl("/admin/disputes") || undefined,
        description: lines.length ? lines.join("\n").slice(0, 4000) : "✅ No open disputes.",
      },
    ],
  };
}

async function buildFailedPaymentsReply(): Promise<DiscordReply> {
  const orders = await prisma.order.findMany({
    where: { paymentStatus: "FAILED" },
    orderBy: { createdAt: "desc" },
    take: 15,
    select: { id: true, total: true, paymentMethod: true, createdAt: true, station: { select: { name: true } } },
  });
  const lines = orders.map((o) => `\`${shortId(o.id)}\` ${peso(o.total)} · ${o.paymentMethod} · ${clean(o.station.name, 30)} · ${ago(o.createdAt)}`);
  return {
    embeds: [
      {
        title: `💳 Failed payments (latest ${orders.length})`,
        color: orders.length ? COLOR_RED : COLOR_GREEN,
        description: lines.length ? lines.join("\n").slice(0, 4000) : "✅ No failed payments.",
      },
    ],
  };
}

/** Run one admin command. Caller must already have checked hasDiscordAdminRole. */
export async function runAdminCommand(name: string, options: Record<string, unknown>): Promise<DiscordReply> {
  const opt = (k: string) => (typeof options?.[k] === "string" ? (options[k] as string) : "");
  switch (name) {
    case "stats": {
      const p = opt("period") as StatsPeriod;
      return buildStatsReply(["today", "7d", "30d", "all"].includes(p) ? p : "today");
    }
    case "attention":
      return buildAttentionReply();
    case "orders":
      return buildOrdersReply(opt("status") || undefined);
    case "station":
      return buildStationReply(opt("query"));
    case "user":
      return buildUserReply(opt("phone"));
    case "disputes":
      return buildDisputesReply();
    case "failed-payments":
      return buildFailedPaymentsReply();
    default:
      return { content: "Unknown command." };
  }
}

// ─── Daily summary ──────────────────────────────────────────────

let lastSummaryDate: string | null = null;

/**
 * Called from the maintenance scheduler (every 10 minutes). Posts yesterday's
 * numbers to DISCORD_ADMIN_CHANNEL_ID once per day, at the configured hour
 * (Philippine time). Needs DISCORD_BOT_TOKEN.
 */
export async function maybePostDailySummary(now = new Date()): Promise<boolean> {
  const channelId = process.env.DISCORD_ADMIN_CHANNEL_ID?.trim();
  const token = process.env.DISCORD_BOT_TOKEN?.trim();
  if (!channelId || !token) return false;

  const hour = Math.min(23, Math.max(0, Number(process.env.DISCORD_DAILY_SUMMARY_HOUR ?? 8) || 0));
  const ph = new Date(now.getTime() + 8 * 3600000);
  const today = ph.toISOString().slice(0, 10);
  if (ph.getUTCHours() < hour || lastSummaryDate === today) return false;
  lastSummaryDate = today;

  const reply = await buildStatsReply("7d", `☀️ Daily summary — ${today}`);
  const res = await fetch(`https://discord.com/api/v10/channels/${channelId}/messages`, {
    method: "POST",
    headers: { Authorization: `Bot ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ ...reply, allowed_mentions: { parse: [] } }),
  });
  if (!res.ok) {
    console.error("[discord-admin] daily summary failed:", res.status, (await res.text().catch(() => "")).slice(0, 200));
    return false;
  }
  return true;
}
