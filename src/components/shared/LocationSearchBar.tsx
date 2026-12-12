"use client";

// One search bar for the whole Philippines. As you type it suggests
// provinces and all 1,634 cities/municipalities (PSGC), plus a plain
// "search stations for …" option for station names and barangays.
// Pressing Enter picks the place when the text names exactly one place
// ("Cebu", "Davao", "San Jose, Batangas"); otherwise it searches the text.

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { LocateFixed, MapPin, Search, Map as MapIcon, Store } from "lucide-react";
import { Button } from "@/components/ui/button";
import { normalizeSearchKey, regionName, searchCities } from "@/lib/ph-locations";
import { SEARCHABLE_PROVINCES, provinceKey, resolvePlace } from "@/lib/location-match";
import { cn } from "@/lib/utils";

export type LocationPick =
  | { type: "city"; city: string; province: string; region: string }
  | { type: "province"; province: string; region: string };

type Suggestion =
  | { kind: "near" }
  | { kind: "place"; pick: LocationPick; title: string; subtitle: string }
  | { kind: "text"; text: string };

interface LocationSearchBarProps {
  variant?: "hero" | "bar";
  placeholder?: string;
  defaultValue?: string;
  /** Where a plain text search looks, e.g. "Cebu" or "the Philippines". */
  textScopeLabel?: string;
  onPlace: (pick: LocationPick) => void;
  onText: (text: string) => void;
  /** When set, the list starts with "Stations near me" (uses the device location). */
  onNearMe?: () => void;
  className?: string;
}

const MAX_PROVINCES = 3;
const MAX_CITIES = 7;

function buildSuggestions(q: string, withNear: boolean): Suggestion[] {
  const key = normalizeSearchKey(q);
  if (!key) return withNear ? [{ kind: "near" }] : [];
  const pk = provinceKey(q);
  const provinces = SEARCHABLE_PROVINCES.filter((p) => {
    const k = provinceKey(p.name);
    return k.startsWith(pk) || (key.length >= 3 && k.includes(key));
  })
    .sort((a, b) => Number(!provinceKey(a.name).startsWith(pk)) - Number(!provinceKey(b.name).startsWith(pk)) || a.name.localeCompare(b.name))
    .slice(0, MAX_PROVINCES)
    .map<Suggestion>((p) => ({
      kind: "place",
      pick: { type: "province", province: p.name, region: p.region },
      title: `All of ${p.name}`,
      subtitle: p.region === "ncr" ? "National Capital Region" : `Province · ${regionName(p.region)}`,
    }));
  const cities = searchCities(q, MAX_CITIES).map<Suggestion>((c) => ({
    kind: "place",
    pick: { type: "city", city: c.name, province: c.province, region: c.region },
    title: c.name,
    subtitle: `${c.isCity ? "City" : "Municipality"} · ${c.province}`,
  }));
  // Exact city matches first, then provinces, then the rest of the cities.
  const exactCities = cities.filter((s) => s.kind === "place" && normalizeSearchKey(s.title) === key);
  const otherCities = cities.filter((s) => !exactCities.includes(s));
  // Once something is typed, the places come first; "near me" is offered on an empty box.
  return [...exactCities, ...provinces, ...otherCities, { kind: "text", text: q.trim() }];
}

export function LocationSearchBar({
  variant = "bar",
  placeholder = "City, municipality, province or station name…",
  defaultValue = "",
  textScopeLabel = "the Philippines",
  onPlace,
  onText,
  onNearMe,
  className,
}: LocationSearchBarProps) {
  const [value, setValue] = useState(defaultValue);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const rootRef = useRef<HTMLDivElement>(null);
  const listId = useId();

  useEffect(() => setValue(defaultValue), [defaultValue]);

  useEffect(() => {
    function onDown(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  const suggestions = useMemo(() => buildSuggestions(value, !!onNearMe), [value, onNearMe]);

  const choose = (s: Suggestion) => {
    setOpen(false);
    setActive(-1);
    if (s.kind === "near") {
      setValue("");
      onNearMe?.();
    } else if (s.kind === "place") {
      setValue("");
      onPlace(s.pick);
    } else {
      onText(s.text);
    }
  };

  const submit = () => {
    if (open && active >= 0 && suggestions[active]) return choose(suggestions[active]);
    const text = value.trim();
    setOpen(false);
    if (!text) return onText("");
    const place = resolvePlace(text);
    if (place?.type === "city") {
      setValue("");
      onPlace({ type: "city", city: place.city.name, province: place.city.province, region: place.city.region });
    } else if (place?.type === "province") {
      setValue("");
      onPlace(place);
    } else {
      onText(text);
    }
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setActive((i) => Math.min(i + 1, suggestions.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, -1));
    } else if (e.key === "Escape") {
      setOpen(false);
      setActive(-1);
    }
  };

  const hero = variant === "hero";
  const showList = open && suggestions.length > 0;

  return (
    <div ref={rootRef} className={cn("relative", className)}>
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className={cn(
          "flex items-center gap-2",
          hero && "rounded-2xl bg-white dark:bg-gray-800 p-2 shadow-2xl"
        )}
      >
        <div className={cn("relative flex flex-1 items-center gap-2", hero ? "pl-3" : "")}>
          {hero ? (
            <MapPin className="h-5 w-5 text-blue-500 shrink-0" />
          ) : (
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          )}
          <input
            type="text"
            role="combobox"
            aria-expanded={showList}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
            aria-label="Search by place or station name"
            autoComplete="off"
            placeholder={placeholder}
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              setOpen(true);
              setActive(-1);
            }}
            onFocus={() => (value || onNearMe) && setOpen(true)}
            onKeyDown={onKeyDown}
            className={cn(
              "flex-1 outline-none text-sm min-w-0",
              hero
                ? "bg-transparent text-gray-900 dark:text-gray-100 placeholder:text-gray-400 dark:placeholder:text-gray-500"
                : "pl-10 pr-3 rounded-xl bg-muted h-11 text-foreground placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-blue-500"
            )}
          />
        </div>
        {hero && (
          <Button type="submit" className="rounded-xl bg-blue-600 hover:bg-blue-700 px-4 sm:px-6 h-10">
            <Search className="h-4 w-4 sm:mr-2" />
            <span className="hidden sm:inline">Search</span>
          </Button>
        )}
      </form>

      {showList && (
        <ul
          id={listId}
          role="listbox"
          className="absolute left-0 right-0 top-full mt-1 z-50 max-h-80 overflow-y-auto rounded-2xl border border-border bg-card shadow-2xl py-1 text-left"
        >
          {suggestions.map((s, i) => (
            <li
              key={s.kind === "place" ? `${s.pick.type}-${s.title}-${s.subtitle}` : s.kind}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => {
                e.preventDefault();
                choose(s);
              }}
              onMouseMove={() => i !== active && setActive(i)}
              className={cn(
                "flex items-center gap-3 px-3 py-2.5 cursor-pointer text-sm",
                i === active ? "bg-blue-50 dark:bg-blue-950/40" : "",
                s.kind === "text" && "border-t border-border"
              )}
            >
              {s.kind === "near" ? (
                <>
                  <LocateFixed className="h-4 w-4 text-blue-600 shrink-0" />
                  <span className="min-w-0">
                    <span className="block font-medium text-blue-600 dark:text-blue-400">Stations near me</span>
                    <span className="block text-xs text-muted-foreground">Uses your current location</span>
                  </span>
                </>
              ) : s.kind === "place" ? (
                <>
                  {s.pick.type === "province" ? (
                    <MapIcon className="h-4 w-4 text-blue-500 shrink-0" />
                  ) : (
                    <MapPin className="h-4 w-4 text-blue-500 shrink-0" />
                  )}
                  <span className="min-w-0">
                    <span className="block font-medium text-foreground truncate">{s.title}</span>
                    <span className="block text-xs text-muted-foreground truncate">{s.subtitle}</span>
                  </span>
                </>
              ) : (
                <>
                  <Store className="h-4 w-4 text-muted-foreground shrink-0" />
                  <span className="min-w-0 text-foreground break-words">
                    Search stations for “<span className="font-medium">{s.text}</span>” in {textScopeLabel}
                  </span>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
