"use client";

import { useLayoutEffect, useState } from "react";

import type { OverlayState } from "@/lib/studio/types";

type Box = { top: number; left: number; width: number; height: number };

function placeBadge(box: Box): { top: number; left: number } {
  const clusterWidth = 330;
  const left = Math.min(Math.max(8, box.left), window.innerWidth - clusterWidth - 8);
  const above = box.top - 40;
  return { top: above > 8 ? above : box.top + box.height + 8, left };
}

export function HighlightOverlay({
  overlay,
  onTakeBack,
}: {
  overlay: OverlayState;
  onTakeBack: () => void;
}) {
  const [box, setBox] = useState<Box | null>(null);

  useLayoutEffect(() => {
    const read = () => {
      const target = document.querySelector(`[data-aie-target="${CSS.escape(overlay.targetId)}"]`);
      if (!(target instanceof HTMLElement)) {
        setBox(null);
        return;
      }
      const rect = target.getBoundingClientRect();
      setBox({ top: rect.top, left: rect.left, width: rect.width, height: rect.height });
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

  const badge = (
    <div className={box ? "aie-badge-cluster" : "aie-badge-cluster aie-badge-fallback"} style={box ? placeBadge(box) : undefined} data-testid="agent-badge">
      <span className="aie-action-badge">{overlay.badge}</span>
      <button type="button" className="aie-takeback" onClick={onTakeBack} data-testid="take-back">
        Take Back Control
      </button>
    </div>
  );

  return (
    <div className="aie-overlay" role="status" aria-live="polite">
      {box ? (
        <>
          <div className="aie-ring" style={{ top: box.top - 4, left: box.left - 4, width: box.width + 8, height: box.height + 8 }} />
          <div className="aie-ripple" style={{ top: box.top + box.height / 2, left: box.left + box.width / 2 }} />
        </>
      ) : null}
      {badge}
    </div>
  );
}
