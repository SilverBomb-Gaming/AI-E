"use client";

import { useEffect, useState } from "react";

import { STUDIO_WORKSTATION_MIN_WIDTH } from "@/lib/studio/responsive";

export function useStackedStudio(): boolean {
  const [stacked, setStacked] = useState(false);

  useEffect(() => {
    const query = window.matchMedia(`(max-width: ${STUDIO_WORKSTATION_MIN_WIDTH - 1}px)`);
    const apply = () => setStacked(query.matches);
    apply();
    query.addEventListener("change", apply);
    return () => query.removeEventListener("change", apply);
  }, []);

  return stacked;
}
