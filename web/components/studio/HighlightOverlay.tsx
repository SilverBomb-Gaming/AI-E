"use client";

import { useLayoutEffect, useRef, useState } from "react";

import {
  clampOverlayRing,
  clampPoint,
  isTargetFullyVisible,
  placeAgentBadge,
  placeWorkstationBadge,
  studioChrome,
  type OverlayBox,
  type Viewport,
} from "@/lib/studio/responsive";
import type { OverlayState } from "@/lib/studio/types";

export function HighlightOverlay({
  overlay,
  onTakeBack,
}: {
  overlay: OverlayState;
  onTakeBack: () => void;
}) {
  const clusterRef = useRef<HTMLDivElement>(null);
  const scrollAttempts = useRef<Record<string, number>>({});
  const [box, setBox] = useState<OverlayBox | null>(null);
  const [viewport, setViewport] = useState<Viewport>({ width: 1440, height: 900 });
  const [cluster, setCluster] = useState({ width: 280, height: 44 });

  useLayoutEffect(() => {
    const read = () => {
      const nextViewport = { width: window.innerWidth, height: window.innerHeight };
      setViewport((prev) => (prev.width === nextViewport.width && prev.height === nextViewport.height ? prev : nextViewport));
      const node = clusterRef.current;
      if (node) {
        const measured = node.getBoundingClientRect();
        const width = Math.ceil(measured.width);
        const height = Math.ceil(measured.height);
        if (width > 0 && height > 0) {
          setCluster((prev) => (prev.width === width && prev.height === height ? prev : { width, height }));
        }
      }
      const nodes = document.querySelectorAll(`[data-aie-target="${CSS.escape(overlay.targetId)}"]`);
      let target: HTMLElement | null = null;
      let rect = new DOMRect();
      for (const node of nodes) {
        if (!(node instanceof HTMLElement)) continue;
        const nextRect = node.getBoundingClientRect();
        if (nextRect.width <= 0 || nextRect.height <= 0) continue;
        target = node;
        rect = nextRect;
        break;
      }
      if (!target) {
        setBox(null);
        return;
      }
      const next = { top: rect.top, left: rect.left, width: rect.width, height: rect.height };
      if (studioChrome(nextViewport.width) === "stacked" && !isTargetFullyVisible(next, nextViewport, 12)) {
        const attempts = scrollAttempts.current[overlay.targetId] ?? 0;
        if (attempts < 8) {
          scrollAttempts.current[overlay.targetId] = attempts + 1;
          target.scrollIntoView({ block: "center", inline: "nearest", behavior: "auto" });
        }
      }
      setBox(next);
    };
    read();
    const timer = window.setInterval(read, 200);
    window.addEventListener("resize", read);
    window.addEventListener("scroll", read, true);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("resize", read);
      window.removeEventListener("scroll", read, true);
    };
  }, [overlay.targetId, overlay.badge]);

  const stacked = studioChrome(viewport.width) === "stacked";
  const ring = box ? (stacked ? clampOverlayRing(box, viewport) : { top: box.top - 4, left: box.left - 4, width: box.width + 8, height: box.height + 8 }) : null;
  const ripple = box
    ? stacked
      ? clampPoint(box.left + box.width / 2, box.top + box.height / 2, viewport)
      : { x: box.left + box.width / 2, y: box.top + box.height / 2 }
    : null;
  const badgeStyle = box
    ? stacked
      ? placeAgentBadge(box, viewport, cluster)
      : placeWorkstationBadge(box, viewport)
    : undefined;

  return (
    <div className="aie-overlay" role="status" aria-live="polite">
      {ring ? <div className="aie-ring" style={{ top: ring.top, left: ring.left, width: ring.width, height: ring.height }} /> : null}
      {ripple ? <div className="aie-ripple" style={{ top: ripple.y, left: ripple.x }} /> : null}
      <div
        ref={clusterRef}
        className={box ? "aie-badge-cluster" : "aie-badge-cluster aie-badge-fallback"}
        style={
          badgeStyle
            ? {
                top: badgeStyle.top,
                left: badgeStyle.left,
                maxWidth: "maxWidth" in badgeStyle && typeof badgeStyle.maxWidth === "number" ? badgeStyle.maxWidth : undefined,
              }
            : undefined
        }
        data-testid="agent-badge"
      >
        <span className="aie-action-badge">{overlay.badge}</span>
        <button type="button" className="aie-takeback" onClick={onTakeBack} data-testid="take-back">
          Take Back Control
        </button>
      </div>
    </div>
  );
}
