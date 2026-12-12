"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Users,
  Store,
  ShoppingBag,
  AlertTriangle,
  Map,
  CheckCircle2,
} from "lucide-react";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { MESSAGES } from "@/lib/constants";
import type { AdminOverview } from "@/lib/admin-stats";

type Period = "7d" | "30d";

const fmt = (n: number) => n.toLocaleString("en-PH");
const peso = (n: number) => "₱" + n.toLocaleString("en-PH", { maximumFractionDigits: 0 });

export default function AdminDashboardPage() {
  const [period, setPeriod] = useState<Period>("7d");
  const [data, setData] = useState<AdminOverview | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    fetch(`/api/admin/overview?period=${period}`)
      .then((r) => r.json())
      .then((j) => {
        if (cancelled) return;
        if (j.success) setData(j.data);
        else setError(j.error || "Failed to load overview");
      })
      .catch(() => !cancelled && setError("Failed to load overview"));
    return () => {
      cancelled = true;
    };
  }, [period]);

  const stats = data
    ? [
        { label: MESSAGES.totalStations, value: fmt(data.totals.activeStations), icon: Store, trend: `+${fmt(data.inPeriod.newStations)}`, color: "bg-blue-500" },
        { label: "Customers", value: fmt(data.totals.customers), icon: Users, trend: `+${fmt(data.inPeriod.newCustomers)}`, color: "bg-purple-500" },
        { label: "Total Orders", value: fmt(data.totals.orders), icon: ShoppingBag, trend: `+${fmt(data.inPeriod.orders)}`, color: "bg-green-500" },
        { label: MESSAGES.activeAreas, value: fmt(data.totals.activeCities), icon: Map, trend: data.periodLabel, color: "bg-orange-500" },
      ]
    : [];

  const alerts = data
    ? [
        { title: "Pending documents", desc: `${data.attention.pendingDocuments} document(s) awaiting review`, count: data.attention.pendingDocuments, href: "/admin/verification", high: true },
        { title: "Stations awaiting approval", desc: `${data.attention.stationsAwaitingApproval} submitted station(s)`, count: data.attention.stationsAwaitingApproval, href: "/admin/verification", high: true },
        { title: "Open disputes", desc: `${data.attention.openDisputes} dispute(s) open or under review`, count: data.attention.openDisputes, href: "/admin/disputes", high: true },
        { title: "Support tickets", desc: `${data.attention.openSupportTickets} open ticket(s)`, count: data.attention.openSupportTickets, href: "/support", high: false },
        { title: "Payouts to approve", desc: `${data.attention.payoutsAwaitingApproval} draft payout(s)`, count: data.attention.payoutsAwaitingApproval, href: "/admin/payouts", high: false },
        { title: "Failed payments", desc: `${data.inPeriod.failedPayments} in ${data.periodLabel.toLowerCase()}`, count: data.inPeriod.failedPayments, href: "/admin/payouts", high: false },
      ].filter((a) => a.count > 0)
    : [];

  const maxOrders = data ? Math.max(1, ...data.daily.map((d) => d.orders)) : 1;

  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100">{MESSAGES.systemOverview}</h2>
        <p className="text-slate-500 dark:text-slate-400">{MESSAGES.globalMetrics}</p>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">{error}</div>
      )}

      {/* Stats Grid */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4" role="region" aria-label="System statistics">
        {!data && !error
          ? [0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[156px] rounded-xl" />)
          : stats.map((stat) => (
              <Card key={stat.label} className="border-none shadow-sm overflow-hidden bg-white dark:bg-gray-800/50">
                <CardContent className="p-6">
                  <div className="flex items-center justify-between">
                    <div className={`p-3 rounded-2xl ${stat.color} text-white shadow-lg`}>
                      <stat.icon className="h-6 w-6" aria-hidden="true" />
                    </div>
                    <Badge variant="outline" className="text-green-600 dark:text-green-400 border-green-100 dark:border-green-800 bg-green-50 dark:bg-green-900/30">
                      {stat.trend}
                    </Badge>
                  </div>
                  <div className="mt-6">
                    <p className="text-sm font-medium text-slate-500 dark:text-slate-400">{stat.label}</p>
                    <h3 className="text-3xl font-bold text-slate-900 dark:text-white">{stat.value}</h3>
                  </div>
                </CardContent>
              </Card>
            ))}
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {/* Needs attention */}
        <Card className="col-span-1 border-none shadow-sm bg-white dark:bg-gray-800/50">
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle className="text-lg dark:text-white">{MESSAGES.criticalAlerts}</CardTitle>
              <AlertTriangle className="h-5 w-5 text-red-500" aria-hidden="true" />
            </div>
            <CardDescription>{MESSAGES.requiringAttention}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {!data && !error && [0, 1, 2].map((i) => <Skeleton key={i} className="h-14 rounded-xl" />)}
            {data && alerts.length === 0 && (
              <div className="flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400">
                <CheckCircle2 className="h-4 w-4 text-green-500" aria-hidden="true" /> Nothing needs attention right now.
              </div>
            )}
            {alerts.map((alert) => (
              <Link key={alert.title} href={alert.href} className="flex items-start gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border dark:border-slate-700 hover:border-blue-300">
                <div className={`mt-1 h-2 w-2 rounded-full shrink-0 ${alert.high ? "bg-red-500" : "bg-orange-500"}`} aria-hidden="true" />
                <div>
                  <p className="text-sm font-bold dark:text-white">{alert.title}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{alert.desc}</p>
                </div>
              </Link>
            ))}
          </CardContent>
        </Card>

        {/* Orders per day */}
        <Card className="col-span-2 border-none shadow-sm bg-white dark:bg-gray-800/50">
          <CardHeader>
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="text-lg dark:text-white">{MESSAGES.growthAnalytics}</CardTitle>
                {data && (
                  <CardDescription>
                    {fmt(data.inPeriod.orders)} orders · {peso(data.inPeriod.gmv)} delivered · {peso(data.inPeriod.paidOnline)} paid online
                  </CardDescription>
                )}
              </div>
              <div className="flex gap-2">
                {(["7d", "30d"] as Period[]).map((p) => (
                  <button key={p} type="button" onClick={() => setPeriod(p)} aria-pressed={period === p}>
                    <Badge variant={period === p ? "secondary" : "outline"}>{p === "7d" ? "7 Days" : "30 Days"}</Badge>
                  </button>
                ))}
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {!data ? (
              <Skeleton className="h-[250px] w-full rounded-2xl" />
            ) : (
              <>
                <div className="h-[250px] w-full bg-slate-50 dark:bg-slate-800/50 rounded-2xl flex items-end justify-between p-6 gap-1" aria-label="Orders per day">
                  {data.daily.map((d) => (
                    <div
                      key={d.date}
                      className="w-full bg-blue-500 rounded-t-lg hover:bg-blue-600 min-h-[2px]"
                      style={{ height: `${(d.orders / maxOrders) * 100}%` }}
                      role="img"
                      aria-label={`${d.date}: ${d.orders} orders, ${peso(d.gmv)} delivered`}
                      title={`${d.date}: ${d.orders} orders, ${peso(d.gmv)} delivered`}
                    />
                  ))}
                </div>
                <div className="flex justify-between mt-4 text-[10px] text-slate-400 dark:text-slate-500 font-bold uppercase tracking-widest px-2">
                  <span>{data.daily[0]?.date}</span>
                  <span>{data.daily[data.daily.length - 1]?.date}</span>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
