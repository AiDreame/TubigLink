"use client";

// Leaflet map for live delivery tracking (client-only; loaded via
// LiveDeliveryMap with next/dynamic so Leaflet never runs on the server).

import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

export interface LatLng {
  latitude: number;
  longitude: number;
}

function dot(color: string, size: number, emoji = "") {
  return L.divIcon({
    className: "",
    html: `<div style="width:${size}px;height:${size}px;background:${color};border:3px solid white;border-radius:50%;box-shadow:0 2px 6px rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center;font-size:${Math.round(size / 2)}px;">${emoji}</div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

export default function LiveDeliveryMapInner({
  driver,
  destination,
  station,
}: {
  driver: LatLng | null;
  destination: LatLng | null;
  station: LatLng | null;
}) {
  const elRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const driverMarker = useRef<L.Marker | null>(null);
  const fixedLayer = useRef<L.LayerGroup | null>(null);
  const fitted = useRef(false);

  useEffect(() => {
    if (!elRef.current || mapRef.current) return;
    const start = driver ?? destination ?? station ?? { latitude: 12.3, longitude: 122.6 };
    const map = L.map(elRef.current, { center: [start.latitude, start.longitude], zoom: 15, zoomControl: false });
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      maxZoom: 19,
    }).addTo(map);
    L.control.zoom({ position: "bottomright" }).addTo(map);
    fixedLayer.current = L.layerGroup().addTo(map);
    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
      driverMarker.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Destination (customer) and station markers.
  useEffect(() => {
    const layer = fixedLayer.current;
    if (!layer) return;
    layer.clearLayers();
    if (destination) {
      L.marker([destination.latitude, destination.longitude], { icon: dot("#16a34a", 30, "🏠"), title: "Your address" })
        .bindPopup("<strong>Your address</strong>")
        .addTo(layer);
    }
    if (station) {
      L.marker([station.latitude, station.longitude], { icon: dot("#6b7280", 26, "💧"), title: "Station" })
        .bindPopup("<strong>Water station</strong>")
        .addTo(layer);
    }
  }, [destination, station]);

  // Driver marker moves smoothly as new positions arrive.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !driver) return;
    const ll = L.latLng(driver.latitude, driver.longitude);
    if (!driverMarker.current) {
      driverMarker.current = L.marker(ll, { icon: dot("#2563eb", 34, "🛵"), title: "Your rider", zIndexOffset: 1000 })
        .bindPopup("<strong>Your rider</strong>")
        .addTo(map);
    } else {
      driverMarker.current.setLatLng(ll);
    }
    if (!fitted.current) {
      fitted.current = true;
      const pts = [ll];
      if (destination) pts.push(L.latLng(destination.latitude, destination.longitude));
      if (pts.length > 1) map.fitBounds(L.latLngBounds(pts), { padding: [40, 40], maxZoom: 16 });
      else map.setView(ll, 16);
    }
  }, [driver, destination]);

  return (
    <div
      ref={elRef}
      role="application"
      aria-label="Live map of your delivery"
      className="h-64 w-full overflow-hidden rounded-xl border z-0"
    />
  );
}
