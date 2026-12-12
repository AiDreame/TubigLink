// Location matching for station search, shared by the API and the search bar.
// Everything compares normalized keys (see normalizeCityName), so accents,
// spacing, hyphens and case never matter: "Paranaque" = "Parañaque",
// "lapu lapu" = "Lapu-Lapu", "CEBU CITY" = "Cebu City".

import {
  PH_CITIES_MUNICIPALITIES,
  PH_PROVINCES,
  normalizeCityName as norm,
  provinceRegion,
  getCityByName,
  regionName,
  regionShortName,
  type CityLocation,
  type ProvinceInfo,
} from "@/lib/ph-locations";

/** Provinces plus Metro Manila, which the PSGC list keeps as a region, not a province. */
export const SEARCHABLE_PROVINCES: ProvinceInfo[] = PH_PROVINCES.some((p) => p.name === "Metro Manila")
  ? PH_PROVINCES
  : [{ id: "ncr", name: "Metro Manila", region: "ncr" }, ...PH_PROVINCES];

/** City key without "City of" / "City" so "Cebu" = "Cebu City" = "City of Cebu". */
export function cityKey(name: string): string {
  const k = norm(name);
  const stripped = k.replace(/^cityof/, "").replace(/city$/, "");
  return stripped || k;
}

const PROVINCE_ALIASES: Record<string, string> = {
  ncr: "metromanila",
  nationalcapitalregion: "metromanila",
  metromanila: "metromanila",
  mm: "metromanila",
};

/** Province key; NCR / National Capital Region / Metro Manila are the same. */
export function provinceKey(name: string): string {
  const k = norm(name);
  return PROVINCE_ALIASES[k] ?? k;
}

export interface StationLocationFields {
  name?: string | null;
  description?: string | null;
  barangay?: string | null;
  city?: string | null;
  province?: string | null;
}

/** Region id for a station, from its province (or its city as a fallback). */
export function stationRegionId(s: StationLocationFields): string {
  return (
    (s.province && provinceRegion(s.province)) ||
    (s.city ? getCityByName(s.city)?.region ?? "" : "")
  );
}

/** True when the station is in the given city (and province, if given). */
export function inCity(s: StationLocationFields, city: string, province?: string | null): boolean {
  if (!s.city || cityKey(s.city) !== cityKey(city)) return false;
  return province ? inProvince(s, province) : true;
}

export function inProvince(s: StationLocationFields, province: string): boolean {
  return !!s.province && provinceKey(s.province) === provinceKey(province);
}

const STOP_WORDS = new Set(["of", "the", "ng", "sa", "in", "near"]);

/**
 * Free-text match. Every word must appear in at least one of the station's
 * name, description, barangay, city, province or region, so "Mandaue Cebu"
 * and "alkaline Davao" both work.
 */
export function matchesQuery(s: StationLocationFields, query: string): boolean {
  const words = query
    .split(/[\s,]+/)
    .map((w) => norm(w))
    .filter((w) => w && !STOP_WORDS.has(w));
  if (words.length === 0) return true;
  const region = stationRegionId(s);
  const fields = [
    s.name,
    s.description,
    s.barangay,
    s.city,
    s.province,
    s.province ? provinceKey(s.province) : "",
    region ? regionName(region) : "",
    region ? regionShortName(region) : "",
    region,
  ]
    .filter(Boolean)
    .map((f) => norm(String(f)));
  return words.every((w) => fields.some((f) => f.includes(w)));
}

export type ResolvedPlace =
  | { type: "city"; city: CityLocation }
  | { type: "province"; province: string; region: string };

/**
 * Turn typed text into one unambiguous place, or null. Order:
 *   1. exact city/municipality name that exists only once ("Cebu City", "Makati")
 *   2. "City, Province" or "City Province" ("San Jose, Batangas")
 *   3. exact province name or alias ("Cebu", "Bohol", "NCR")
 *   4. city name without "City" that exists only once ("Davao" → Davao City)
 * Ambiguous names like "San Jose" (in many provinces) return null, so the
 * search bar lists the choices instead of guessing.
 */
export function resolvePlace(text: string): ResolvedPlace | null {
  const raw = text.trim();
  if (!raw) return null;
  const k = norm(raw);

  const exact = PH_CITIES_MUNICIPALITIES.filter((c) => norm(c.name) === k);
  if (exact.length === 1) return { type: "city", city: exact[0] };

  const parts = raw.split(",").map((p) => p.trim()).filter(Boolean);
  const combos = PH_CITIES_MUNICIPALITIES.filter((c) => {
    if (parts.length >= 2) {
      return cityKey(c.name) === cityKey(parts[0]) && provinceKey(c.province) === provinceKey(parts.slice(1).join(" "));
    }
    const pk = provinceKey(c.province);
    return (
      (k === norm(c.name) + norm(c.province) || k === cityKey(c.name) + pk) &&
      k !== norm(c.name)
    );
  });
  if (combos.length === 1) return { type: "city", city: combos[0] };

  const pk = provinceKey(raw);
  const prov = SEARCHABLE_PROVINCES.find((p) => provinceKey(p.name) === pk);
  if (prov) return { type: "province", province: prov.name, region: prov.region };

  const loose = PH_CITIES_MUNICIPALITIES.filter((c) => cityKey(c.name) === cityKey(raw));
  if (loose.length === 1) return { type: "city", city: loose[0] };

  return null;
}
