"use client";

// Driver screen: shares the driver's position with the customers of the
// orders currently out for delivery, and shows that it is doing so.

import { useEffect, useRef, useState } from "react";
import { LocateFixed, Pause, Play, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  openLocationSettings,
  startLocationSharing,
  type SharingSession,
  type SharingState,
} from "@/lib/location-sharing";
import { isNativePlatform } from "@/lib/native";

export function DeliverySharingBanner({ activeOrderIds }: { activeOrderIds: string[] }) {
  const [paused, setPaused] = useState(false);
  const [state, setState] = useState<SharingState>("off");
  const [lastSentAt, setLastSentAt] = useState<Date | null>(null);
  const sessionRef = useRef<SharingSession | null>(null);
  const key = activeOrderIds.slice().sort().join(",");

  useEffect(() => {
    const shouldShare = activeOrderIds.length > 0 && !paused;
    if (!shouldShare) {
      void sessionRef.current?.stop();
      sessionRef.current = null;
      return;
    }
    if (sessionRef.current) {
      sessionRef.current.setOrders(activeOrderIds);
      return;
    }
    sessionRef.current = startLocationSharing(activeOrderIds, (s, at) => {
      setState(s);
      if (at) setLastSentAt(at);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, paused]);

  // Stop when leaving the page.
  useEffect(() => () => void sessionRef.current?.stop(), []);

  if (activeOrderIds.length === 0) return null;

  const n = activeOrderIds.length;
  const who = `${n} customer${n === 1 ? "" : "s"}`;

  if (state === "denied" || state === "unavailable") {
    return (
      <div role="alert" className="flex items-start gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
        <div className="flex-1">
          <p className="font-semibold">Your customers can&apos;t see where you are</p>
          <p className="mt-0.5">
            {state === "denied"
              ? "Location is not allowed for TubigLink. Allow it (choose “Allow all the time” or “While using the app”) so customers can follow their delivery."
              : "This phone could not get a location. Check that location (GPS) is turned on."}
          </p>
          {state === "denied" && isNativePlatform() && (
            <Button size="sm" variant="outline" className="mt-2 rounded-xl" onClick={() => void openLocationSettings()}>
              Open settings
            </Button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div role="status" className="flex items-center gap-3 rounded-2xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900 dark:border-blue-900 dark:bg-blue-950/30 dark:text-blue-100">
      <span className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-600 text-white">
        {!paused && state === "sharing" && <span className="absolute inset-0 animate-ping rounded-full bg-blue-500 opacity-40" />}
        <LocateFixed className="relative h-5 w-5" />
      </span>
      <div className="flex-1">
        <p className="font-semibold">
          {paused ? "Location sharing paused" : state === "sharing" ? `Sharing your location with ${who}` : "Starting location sharing…"}
        </p>
        <p className="text-xs opacity-80">
          {paused
            ? "Customers see where you were last."
            : lastSentAt
              ? `Last sent ${lastSentAt.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" })}. Stops automatically when the order is delivered.`
              : "Only while the order is out for delivery. Stops automatically when it is delivered."}
        </p>
      </div>
      <Button size="sm" variant="outline" className="rounded-xl min-h-[40px]" onClick={() => setPaused((p) => !p)}>
        {paused ? <Play className="mr-1 h-4 w-4" /> : <Pause className="mr-1 h-4 w-4" />}
        {paused ? "Resume" : "Pause"}
      </Button>
    </div>
  );
}
