"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import {
  DEFAULT_CITY,
  getCityByName,
  getRegionForCity,
  provinceRegion,
  regionTagline,
} from "@/lib/ph-locations";

interface CityState {
  selectedCity: string;
  selectedRegion: string;
  /** Province selection meaning "all cities in this province" ("" = none). */
  selectedProvince: string;
  /** Province of the selected city, so "San Jose" in Batangas is not mixed up with other San Joses ("" = unknown). */
  selectedCityProvince: string;
  /**
   * @param region Optional explicit region id — use when the picked city name is ambiguous.
   * @param province Optional province of the picked city.
   */
  setCity: (city: string, region?: string, province?: string) => void;
  /** Select a whole province: clears the city, sets province + its region. */
  setProvince: (province: string, region?: string) => void;
  getRegionTagline: () => string;
  getRegionForCity: (city: string) => string;
}

export const useCityStore = create<CityState>()(
  persist(
    (set, get) => ({
      selectedCity: DEFAULT_CITY,
      selectedRegion: getRegionForCity(DEFAULT_CITY),
      // Backward compatible: zustand shallow-merges persisted JSON onto
      // these defaults, so old entries without the field keep "".
      selectedProvince: "",
      selectedCityProvince: "Metro Manila",

      setCity: (city: string, region?: string, province?: string) => {
        if (!city) {
          set({ selectedCity: "", selectedRegion: "nationwide", selectedProvince: "", selectedCityProvince: "" });
          return;
        }
        const info = getCityByName(city);
        const resolved = region || info?.region || getRegionForCity(city);
        // Only guess the province when the name is unambiguous in that region.
        const cityProvince = province || (info && info.region === resolved ? info.province : "");
        set({ selectedCity: city, selectedRegion: resolved, selectedProvince: "", selectedCityProvince: cityProvince });
      },

      setProvince: (province: string, region?: string) => {
        if (!province) {
          set({ selectedCity: "", selectedRegion: "nationwide", selectedProvince: "", selectedCityProvince: "" });
          return;
        }
        const resolved = region || provinceRegion(province) || "nationwide";
        set({ selectedCity: "", selectedProvince: province, selectedRegion: resolved, selectedCityProvince: "" });
      },

      getRegionTagline: () => {
        const { selectedRegion } = get();
        if (selectedRegion === "nationwide") return "The Philippines' trusted water delivery service";
        return regionTagline(selectedRegion) || "The Philippines' trusted water delivery service";
      },

      getRegionForCity: (city: string) => {
        // Prefer live lookup; keep legacy ids working through the fallback.
        const info = getCityByName(city);
        return info?.region || "ncr";
      },
    }),
    {
      name: "aqualink-city",
    }
  )
);
