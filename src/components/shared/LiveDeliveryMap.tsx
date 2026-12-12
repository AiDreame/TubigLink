"use client";

// Customer order page: follow the rider live while the order is out for delivery.

import { useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { Navigation } from "lucide-react";
import { formatDistance, haversineKm } from "@/lib/station-utils";
import { useLiveRefresh } from "@/hooks/use-live-refresh";
import type { LatLng } from "@/components/shared/LiveDeliveryMapInner";

const MapInner = dynamic(() => import("@/components/shared/LiveDeliveryMapInner"), {
  ssr: false,
  loading: () => <div className="h-64 w-full animate-pulse rounded-xl bg-muted" />,
});

/** How often the customer's map asks for the rider's position. */
const POLL_MS = 5_000;

interface LocationData {
  status: string;
  active: boolean;
  driverName?: string | null;
  destination: LatLng | null;
  station: LatLng | null;
  driver: (LatLng & { updatedAt: string; live: boolean }) | null;
}

function ago(iso: string): string {
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 10) return "just now";
  if (s < 60) return `${s} s ago`;
  const m = Math.round(s / 60);
  return m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`;
}

export function LiveDeliveryMap({ orderId, onEnded }: { orderId: string; onEnded?: () => void }) {
  const [data, setData] = useState<LocationData | null>(null);
  const [, setTick] = useState(0);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}/location`, { cache: "no-store" });
      if (!res.ok) return;
      const json = await res.json();
      if (!json.success) return;
      setData(json.data);
      if (!json.data.active) onEnded?.();
    } catch {
      /* keep the last position on a network blip */
    }
  }, [orderId, onEnded]);

  useEffect(() => {
    void load();
  }, [load]);
  useLiveRefresh(() => void load(), POLL_MS);
  // Keep "updated N s ago" fresh between polls.
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 5_000);
    return () => clearInterval(t);
  }, []);

  if (!data || !data.active) return null;

  const driver = data.driver;
  const distanceKm =
    driver && data.destination
      ? haversineKm(driver.latitude, driver.longitude, data.destination.latitude, data.destination.longitude)
      : null;

  return (
    <section aria-label="Live delivery tracking" className="bg-card rounded-2xl p-4 shadow-sm border border-border space-y-3">
      <div className="flex items-center gap-2">
        <span className="relative flex h-3 w-3">
          {driver?.live && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-green-400 opacity-75" />}
          <span className={`relative inline-flex h-3 w-3 rounded-full ${driver?.live ? "bg-green-500" : "bg-gray-400"}`} />
        </span>
        <h2 className="font-bold text-card-foreground">
          {driver ? (driver.live ? "Your rider is on the way" : "Rider location paused") : "Waiting for your rider's location"}
        </h2>
      </div>

      {driver ? (
        <MapInner driver={driver} destination={data.destination} station={data.station} />
      ) : (
        <p className="text-sm text-muted-foreground">
          The map appears as soon as {data.driverName || "your rider"} starts sharing their location.
        </p>
      )}

      {driver && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span className="flex items-center gap-1.5 text-card-foreground">
            <Navigation className="h-4 w-4 text-blue-600" aria-hidden="true" />
            {distanceKm != null ? `${formatDistance(distanceKm)} from you` : data.driverName || "Your rider"}
          </span>
          <span className="text-xs text-muted-foreground">Updated {ago(driver.updatedAt)}</span>
        </div>
      )}
      {driver && !data.destination && (
        <p className="text-xs text-muted-foreground">Your saved address has no map pin, so only the rider is shown.</p>
      )}
    </section>
  );
}
