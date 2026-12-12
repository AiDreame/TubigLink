// Where to centre the map when the visitor has not shared their location.
// Uses the real coordinates of stations in the chosen area (city, then its
// province), then a few known city centres, and finally the whole country,
// so nobody outside Manila is shown a map of Manila.

import { normalizeCityName } from "@/lib/ph-locations";
import { cityKey, inCity, inProvince } from "@/lib/location-match";

export interface AreaCenter {
  lat: number;
  lng: number;
  zoom: number;
}

/** Whole-Philippines view. */
export const PH_CENTER: AreaCenter = { lat: 12.3, lng: 122.6, zoom: 6 };

const KNOWN_CITY_CENTERS: Record<string, { lat: number; lng: number }> = {
  manila: { lat: 14.5995, lng: 120.9842 },
  quezon: { lat: 14.676, lng: 121.0437 },
  makati: { lat: 14.5547, lng: 121.0244 },
  taguig: { lat: 14.5176, lng: 121.0509 },
  pasig: { lat: 14.5608, lng: 121.0775 },
  mandaluyong: { lat: 14.5773, lng: 121.038 },
  pasay: { lat: 14.5378, lng: 121.0014 },
  paranaque: { lat: 14.4793, lng: 120.9917 },
  caloocan: { lat: 14.6558, lng: 120.9838 },
  muntinlupa: { lat: 14.4238, lng: 121.041 },
  marikina: { lat: 14.6346, lng: 121.097 },
  laspinas: { lat: 14.4495, lng: 120.9841 },
  valenzuela: { lat: 14.7012, lng: 120.979 },
  malabon: { lat: 14.6631, lng: 120.9632 },
  navotas: { lat: 14.6555, lng: 120.9466 },
  sanjuan: { lat: 14.6032, lng: 121.0324 },
  cebu: { lat: 10.3157, lng: 123.8854 },
  mandaue: { lat: 10.3311, lng: 123.9227 },
  lapulapu: { lat: 10.3127, lng: 123.9492 },
  davao: { lat: 7.1907, lng: 125.4553 },
  cagayandeoro: { lat: 8.4542, lng: 124.6319 },
  generalsantos: { lat: 6.1109, lng: 125.1746 },
};

/** Known centre for a city name, matched loosely ("Paranaque" = "Parañaque"). */
export function knownCityCenter(city: string): { lat: number; lng: number } | null {
  if (!city) return null;
  return KNOWN_CITY_CENTERS[cityKey(city)] ?? KNOWN_CITY_CENTERS[normalizeCityName(city)] ?? null;
}

interface StationPoint {
  city?: string | null;
  province?: string | null;
  latitude?: number | null;
  longitude?: number | null;
}

function average(points: StationPoint[]): { lat: number; lng: number } | null {
  const pts = points.filter((p) => typeof p.latitude === "number" && typeof p.longitude === "number");
  if (pts.length === 0) return null;
  return {
    lat: pts.reduce((s, p) => s + (p.latitude as number), 0) / pts.length,
    lng: pts.reduce((s, p) => s + (p.longitude as number), 0) / pts.length,
  };
}

export function areaCenter(
  area: { city?: string; cityProvince?: string; province?: string },
  stations: StationPoint[]
): AreaCenter {
  if (area.city) {
    const c = average(stations.filter((s) => inCity(s, area.city!, area.cityProvince || null)));
    if (c) return { ...c, zoom: 13 };
    const known = knownCityCenter(area.city);
    if (known) return { ...known, zoom: 13 };
    if (area.cityProvince) {
      const p = average(stations.filter((s) => inProvince(s, area.cityProvince!)));
      if (p) return { ...p, zoom: 10 };
    }
    return PH_CENTER;
  }
  if (area.province) {
    const p = average(stations.filter((s) => inProvince(s, area.province!)));
    if (p) return { ...p, zoom: 10 };
    return PH_CENTER;
  }
  return PH_CENTER;
}
