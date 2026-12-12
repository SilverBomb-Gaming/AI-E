"use client";

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from "react";

import { STUDIO_WORKSTATION_MIN_WIDTH, placeAnchoredPanel } from "@/lib/studio/responsive";

type OverlayOptions = {
  width: number;
  align?: "start" | "end";
  height?: number;
};

/**
 * Fixed-position style for a popup on stacked studio layouts.
 * Desktop (>= 1024px) returns undefined so the existing absolute CSS stays put.
 */
export function useAnchoredOverlay(
  open: boolean,
  anchorRef: RefObject<HTMLElement | null>,
  options: OverlayOptions,
): CSSProperties | undefined {
  const [style, setStyle] = useState<CSSProperties | undefined>(undefined);
  const { width, align = "end", height = 160 } = options;

  useLayoutEffect(() => {
    if (!open) {
      setStyle(undefined);
      return;
    }

    const place = () => {
      if (window.innerWidth >= STUDIO_WORKSTATION_MIN_WIDTH) {
        setStyle(undefined);
        return;
      }
      const rect = anchorRef.current?.getBoundingClientRect();
      if (!rect) return;
      const placement = placeAnchoredPanel(
        { top: rect.top, left: rect.left, width: rect.width, height: rect.height },
        { width: window.innerWidth, height: window.innerHeight },
        { width, height },
        { align },
      );
      setStyle({
        position: "fixed",
        top: placement.top,
        left: placement.left,
        width: placement.width,
        maxWidth: placement.width,
        maxHeight: placement.maxHeight,
        right: "auto",
        bottom: "auto",
        minWidth: 0,
        margin: 0,
        overflow: "auto",
        zIndex: 80,
      });
    };

    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, anchorRef, width, align, height]);

  return style;
}

/** Close a popup on an outside tap or Escape. Clicks inside `rootRef` stay open. */
export function useDismissOnOutside(open: boolean, rootRef: RefObject<HTMLElement | null>, onClose: () => void) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Node && rootRef.current?.contains(target)) return;
      onCloseRef.current();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCloseRef.current();
    };
    window.addEventListener("pointerdown", onPointer);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onPointer);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, rootRef]);
}
