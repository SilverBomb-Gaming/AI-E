"use client";

import { createContext, useContext } from "react";
import type { Dispatch } from "react";

import type { PerformanceMode, StudioAction, StudioState } from "@/lib/studio/types";

export type StudioApi = {
  state: StudioState;
  dispatch: Dispatch<StudioAction>;
  sendMessage: (text: string) => void;
  queueLocalJob: (kindLabel: string) => void;
  setPerformanceMode: (mode: PerformanceMode) => void;
};

export const StudioContext = createContext<StudioApi | null>(null);

export function useStudio(): StudioApi {
  const value = useContext(StudioContext);
  if (!value) {
    throw new Error("useStudio must be used inside the AI-E Studio shell.");
  }
  return value;
}
