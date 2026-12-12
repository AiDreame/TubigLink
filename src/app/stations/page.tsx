"use client";

import { useState, useEffect, useMemo, useRef } from "react";
import { useRouter } from "next/navigation";
import { Search, SlidersHorizontal, MapPin, X, Loader2, ArrowLeft, Home } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import Link from "next/link";
import { StationCard } from "@/components/customer/StationCard";
import { StationWithProducts } from "@/types";
import { Skeleton } from "@/components/ui/skeleton";
import { NotificationBell } from "@/components/shared/NotificationBell";
import { CitySelector } from "@/components/shared/CitySelector";
import { LocationSearchBar, type LocationPick } from "@/components/shared/LocationSearchBar";
import { useCityStore } from "@/hooks/use-city";
import {
  haversineKm,
  isStationSortKey,
  sortStations,
  type StationSortKey,
} from "@/lib/station-utils";

// Drawer sort options in display order: label + shared sort key.
const STATION_SORT_OPTIONS: { label: string; key: StationSortKey }[] = [
  { label: "Recommended", key: "recommended" },
  { label: "Nearest", key: "nearest" },
  { label: "Top Rated", key: "rated" },
  { label: "Lowest Delivery Fee", key: "fee" },
  { label: "Open Now First", key: "open" },
  { label: "Featured First", key: "featured" },
  { label: "Name A–Z", key: "name" },
];

export default function StationsPage() {
  const router = useRouter();
  const { selectedCity, selectedProvince, selectedCityProvince, nearMe, areaChosen, setCity, setProvince, setNearMe } = useCityStore();
  // The committed text search (set when the user submits the search bar).
  const [searchQuery, setSearchQuery] = useState("");
  // When the chosen city has no stations yet: stations elsewhere in its province.
  const [nearby, setNearby] = useState<StationWithProducts[]>([]);
  const [ready, setReady] = useState(false);
  const [stations, setStations] = useState<StationWithProducts[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  // Which search the shown results belong to; until they match the current
  // one, the page says "Searching…" instead of a stale count for a new place.
  const [resultsKey, setResultsKey] = useState("");
  const [showFilters, setShowFilters] = useState(false);
  const [activeFilter, setActiveFilter] = useState<string | null>(null);
  const [totalCount, setTotalCount] = useState(0);
  const [sortKey, setSortKey] = useState<StationSortKey>("recommended");
  const [userLoc, setUserLoc] = useState<{ lat: number; lng: number } | null>(null);
  const [locState, setLocState] = useState<"pending" | "found" | "off">("pending");
  const urlHadArea = useRef(false);
  const requestId = useRef(0);

  // Honor deep links: ?province=X selects the whole province (clearing any
  // city), ?city=X selects a city (clearing any province). Runs when the
  // page mounts with URL params.
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const prov = sp.get("province");
    const city = sp.get("city");
    urlHadArea.current = !!(city || prov || sp.get("near"));
    if (sp.get("near")) setNearMe(true);
    else if (city) setCity(city === "Nationwide" ? "" : city, undefined, prov || undefined);
    else if (prov) setProvince(prov);
    const q = sp.get("query");
    if (q) setSearchQuery(q.slice(0, 100));
    setReady(true);
    const sort = sp.get("sort");
    if (isStationSortKey(sort)) setSortKey(sort);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Request the device position once; cached for "Nearest" sorting via
  // haversineKm. If denied/unavailable, sortStations degrades gracefully.
  useEffect(() => {
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      setLocState("off");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setUserLoc({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setLocState("found");
      },
      () => setLocState("off"),
      { maximumAge: 300000, timeout: 8000 }
    );
  }, []);

  // First visit, no area picked yet and the location is known: show the
  // stations nearest the visitor instead of the default city.
  useEffect(() => {
    if (ready && locState === "found" && !areaChosen && !urlHadArea.current) setNearMe(true);
  }, [ready, locState, areaChosen, setNearMe]);

  useEffect(() => {
    if (!ready) return; // wait until URL parameters are applied
    fetchStations();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, selectedCity, selectedProvince, selectedCityProvince, activeFilter, searchQuery, nearMe, nearMe ? locState : null, nearMe ? userLoc : null]);

  // "All of {province}" label for province selections, else the city (or nationwide).
  const nearYou = nearMe && locState === "found";
  const viewKey = [selectedCity, selectedProvince, selectedCityProvince, activeFilter, searchQuery, nearMe, nearMe ? locState : ""].join("|");
  const showLoading = isLoading || resultsKey !== viewKey;
  // Short copy for "N stations in {area}" headings.
  const areaShort = nearYou ? "your area" : selectedProvince || selectedCity || "the Philippines";
  const areaPhrase = nearYou ? "near you" : `in ${areaShort}`;
  const areaLabel = nearMe
    ? "Near me"
    : selectedProvince
      ? `All of ${selectedProvince}`
      : selectedCity || "Nationwide";

  const fetchStations = async () => {
    const myRequest = ++requestId.current;
    const myKey = viewKey;
    setIsLoading(true);
    // "Near me" waits for the location; if it is off, it shows the whole country.
    if (nearMe && locState === "pending") return;
    try {
      const params = new URLSearchParams();
      if (nearMe && userLoc) {
        params.append("lat", userLoc.lat.toFixed(4));
        params.append("lng", userLoc.lng.toFixed(4));
      }
      if (searchQuery) params.append("query", searchQuery);
      if (activeFilter) params.append("type", activeFilter);
      if (selectedProvince) params.append("province", selectedProvince);
      else if (selectedCity) {
        params.append("city", selectedCity);
        if (selectedCityProvince) params.append("province", selectedCityProvince);
      }

      const res = await fetch(`/api/stations?${params.toString()}`);
      const data = await res.json();
      if (myRequest !== requestId.current) return; // a newer search replaced this one
      setStations(data.data || []);
      setTotalCount(data.total || 0);

      // No stations in this city yet: offer the rest of its province.
      let near: StationWithProducts[] = [];
      if ((data.total || 0) === 0 && selectedCity && selectedCityProvince && !searchQuery) {
        const np = new URLSearchParams({ province: selectedCityProvince, limit: "12" });
        if (activeFilter) np.append("type", activeFilter);
        const nd = await fetch(`/api/stations?${np.toString()}`).then((r) => r.json()).catch(() => null);
        near = nd?.data || [];
      }
      if (myRequest !== requestId.current) return;
      setNearby(near);
      setResultsKey(myKey);
      setIsLoading(false);
    } catch (error) {
      console.error("Failed to fetch stations", error);
      if (myRequest === requestId.current) {
        setResultsKey(myKey);
        setIsLoading(false);
      }
    }
  };

  const handlePlace = (pick: LocationPick) => {
    setSearchQuery("");
    if (pick.type === "province") setProvince(pick.province, pick.region);
    else setCity(pick.city, pick.region, pick.province);
  };

  const distances = useMemo(() => {
    const d: Record<string, number> = {};
    if (!userLoc) return d;
    for (const st of stations) {
      if (st.latitude != null && st.longitude != null) {
        d[st.id] = haversineKm(userLoc.lat, userLoc.lng, st.latitude, st.longitude);
      }
    }
    return d;
  }, [stations, userLoc]);

  // Client-side re-sort of the fetched list (API order = "recommended").
  const sortedStations = useMemo(
    () => sortStations(stations, sortKey, { distances }),
    [stations, sortKey, distances]
  );

  const handleSortSelect = (key: StationSortKey) => {
    setSortKey(key);
    if (window.innerWidth < 768) setShowFilters(false);
  };

  const waterTypes = ["PURIFIED", "MINERAL", "ALKALINE"];

  return (
    <div className="min-h-screen bg-background pb-20">
      {/* Search Header */}
      <div className="bg-card sticky top-0 z-30 border-b border-border">
        <div className="max-w-7xl mx-auto px-4 py-3">
          <div className="flex items-center gap-2 mb-3">
            <Button
              variant="ghost"
              size="icon"
              className="rounded-full min-h-[44px] min-w-[44px] shrink-0"
              onClick={() => router.back()}
              aria-label="Go back"
            >
              <ArrowLeft className="h-5 w-5" />
            </Button>
            <div className="flex gap-2 flex-1 min-w-0">
              <LocationSearchBar
                className="flex-1 min-w-0"
                placeholder="Search a place or station…"
                defaultValue={searchQuery}
                textScopeLabel={areaShort}
                onPlace={handlePlace}
                onText={(text) => setSearchQuery(text)}
                onNearMe={() => {
                  setSearchQuery("");
                  setNearMe(true);
                }}
              />
              <Button
                type="button"
                variant="outline"
                className="rounded-xl h-11 w-11 p-0 shrink-0"
                onClick={() => setShowFilters(!showFilters)}
                aria-label="Filters and sorting"
              >
                <SlidersHorizontal className="h-5 w-5 text-muted-foreground" />
              </Button>
            </div>
            <Link href="/" aria-label="Home" className="shrink-0 hidden sm:block">
              <Button variant="ghost" size="icon" className="rounded-full min-h-[44px] min-w-[44px]">
                <Home className="h-5 w-5" />
              </Button>
            </Link>
            <NotificationBell className="hidden sm:block shrink-0" />
          </div>

          {/* City Selector + Quick Filter Pills */}
          <div className="flex items-center gap-2 mt-3">
            {/* CitySelector rendered OUTSIDE overflow container so dropdown isn't clipped */}
            <CitySelector />
            
            {/* Scrollable filter pills — overflow-x-auto only on the badges, not the dropdown */}
            <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
              <div className="h-5 w-px bg-border shrink-0" />

              <Badge 
                variant={activeFilter === null ? "default" : "outline"}
                className={`cursor-pointer rounded-full px-4 py-1.5 whitespace-nowrap shrink-0 ${activeFilter === null ? "bg-blue-600" : "text-muted-foreground"}`}
                onClick={() => setActiveFilter(null)}
              >
                All
              </Badge>
              {waterTypes.map((type) => (
                <Badge 
                  key={type}
                  variant={activeFilter === type ? "default" : "outline"}
                  className={`cursor-pointer rounded-full px-4 py-1.5 whitespace-nowrap shrink-0 ${activeFilter === type ? "bg-blue-600" : "text-muted-foreground"}`}
                  onClick={() => setActiveFilter(type)}
                >
                  {type.charAt(0) + type.slice(1).toLowerCase()}
                </Badge>
              ))}
            </div>
          </div>
        </div>
      </div>

      <main className="max-w-7xl mx-auto px-4 py-6">
        {nearMe && locState === "off" && (
          <div role="status" className="mb-4 rounded-xl border border-amber-200 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-900 px-4 py-3 text-sm text-amber-900 dark:text-amber-200">
            Location is off, so we can&apos;t tell which stations are nearest. Allow location for this site in your browser, or search for your city above.
          </div>
        )}
        <div className="flex items-center justify-between mb-4">
          <h1 className="text-lg lg:text-xl font-bold text-foreground">
            {showLoading ? (nearMe && locState === "pending" ? "Finding stations near you..." : "Searching...") : `${totalCount} station${totalCount !== 1 ? 's' : ''} ${areaPhrase}`}
          </h1>
          <div className="flex items-center gap-1 text-xs text-muted-foreground">
            <MapPin className="h-3 w-3" />
            <span>{nearYou ? "Nearest first" : `${areaShort}, PH`}</span>
          </div>
        </div>

        {showLoading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <div key={i} className="bg-card rounded-2xl border border-border p-4 space-y-3">
                <Skeleton className="h-32 w-full rounded-xl" />
                <Skeleton className="h-5 w-3/4" />
                <Skeleton className="h-4 w-1/2" />
              </div>
            ))}
          </div>
        ) : sortedStations.length > 0 && nearYou ? (
          // Near me: one list, strictly nearest first (no featured section on top).
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {sortedStations.map((station) => (
              <StationCard key={station.id} station={station} distanceKm={distances[station.id]} />
            ))}
          </div>
        ) : sortedStations.length > 0 ? (
          <div>
            {/* Featured stations section */}
            {sortedStations.filter(s => s.isFeatured).length > 0 && (
              <div className="mb-8">
                <h2 className="text-sm font-bold text-yellow-600 dark:text-yellow-400 uppercase tracking-wider mb-3 flex items-center gap-2">
                  <span className="h-5 w-5 rounded-full bg-yellow-400 flex items-center justify-center text-[10px]">★</span>
                  Featured Stations
                </h2>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {sortedStations.filter(s => s.isFeatured).map((station) => (
                    <StationCard key={station.id} station={station} distanceKm={distances[station.id]} />
                  ))}
                </div>
              </div>
            )}
            {/* Regular stations section */}
            {sortedStations.filter(s => !s.isFeatured).length > 0 && (
              <div>
                {sortedStations.filter(s => s.isFeatured).length > 0 && (
                  <h2 className="text-sm font-bold text-muted-foreground uppercase tracking-wider mb-3 flex items-center gap-2">
                    <span className="h-1 w-4 rounded-full bg-muted-foreground/30" />
                    All Stations
                  </h2>
                )}
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {sortedStations.filter(s => !s.isFeatured).map((station) => (
                    <StationCard key={station.id} station={station} distanceKm={distances[station.id]} />
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center py-20 text-center">
            <div className="h-20 w-20 rounded-full bg-muted flex items-center justify-center mb-4">
              <Search className="h-10 w-10 text-muted-foreground/50" />
            </div>
            <h2 className="text-xl font-bold text-foreground">
              {searchQuery ? `No stations matching “${searchQuery}” ${areaPhrase}` : `No stations ${areaPhrase} yet`}
            </h2>
            <p className="text-muted-foreground mt-1">
              {nearby.length > 0
                ? `Here are stations elsewhere in ${selectedCityProvince}. Check if they deliver to you.`
                : "We're expanding! Try a nearby city, the whole province, or all of the Philippines."}
            </p>
            <div className="flex flex-wrap justify-center gap-2 mt-4">
              {(searchQuery || activeFilter) && (
                <Button
                  variant="outline"
                  className="rounded-xl"
                  onClick={() => {
                    setSearchQuery("");
                    setActiveFilter(null);
                  }}
                >
                  Clear search and filters
                </Button>
              )}
              {selectedCity && selectedCityProvince && nearby.length === 0 && (
                <Button variant="outline" className="rounded-xl" onClick={() => setProvince(selectedCityProvince)}>
                  Search all of {selectedCityProvince}
                </Button>
              )}
              {(selectedCity || selectedProvince || nearMe) && (
                <Button className="rounded-xl bg-blue-600 hover:bg-blue-700" onClick={() => setCity("")}>
                  Search all of the Philippines
                </Button>
              )}
            </div>
            {nearby.length > 0 && (
              <div className="w-full mt-8 text-left">
                <h3 className="text-sm font-bold text-muted-foreground uppercase tracking-wider mb-3">
                  Elsewhere in {selectedCityProvince}
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {nearby.map((station) => (
                    <StationCard key={station.id} station={station} distanceKm={distances[station.id]} />
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </main>

      {/* Filter Sidebar/Modal */}
      {showFilters && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div 
            className="absolute inset-0 bg-black/20 dark:bg-black/50 backdrop-blur-sm" 
            onClick={() => setShowFilters(false)}
          />
          <div className="relative w-full max-w-xs bg-card h-full shadow-xl flex flex-col border-l border-border">
            <div className="flex items-center justify-between px-6 py-5 pb-4 border-b border-border">
              <h2 className="text-xl font-bold text-card-foreground">Filters</h2>
              <Button variant="ghost" size="icon" onClick={() => setShowFilters(false)}>
                <X className="h-6 w-6" />
              </Button>
            </div>
            
            <div className="flex-1 min-h-0 overflow-y-auto space-y-6 px-6 py-6">
              <div>
                <h3 className="font-semibold mb-3 text-card-foreground">Sort By</h3>
                <div className="grid grid-cols-1 gap-2">
                  {STATION_SORT_OPTIONS.map((opt) => {
                    const active = sortKey === opt.key;
                    return (
                      <Button
                        key={opt.key}
                        variant={active ? "default" : "outline"}
                        onClick={() => handleSortSelect(opt.key)}
                        aria-pressed={active}
                        className={`justify-start rounded-xl font-normal ${active ? "bg-blue-600" : "text-muted-foreground"}`}
                      >
                        {opt.label}
                      </Button>
                    );
                  })}
                </div>
              </div>

              <div>
                <h3 className="font-semibold mb-3 text-card-foreground">Service area</h3>
                <div className="text-sm text-muted-foreground mb-2">
                  Currently browsing: <strong className="text-card-foreground">{areaLabel}</strong>
                </div>
              </div>
            </div>

            <div className="px-6 py-4 border-t border-border flex gap-3">
              <Button 
                variant="outline" 
                className="flex-1 rounded-xl"
                onClick={() => setShowFilters(false)}
              >
                Close
              </Button>
              <Button 
                className="flex-1 rounded-xl"
                onClick={() => setShowFilters(false)}
              >
                Done
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}