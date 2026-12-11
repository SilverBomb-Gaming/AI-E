/**
 * Layout decisions for the studio shell.
 * Workstation rules apply at >= 1024px. Narrower viewports stack and scroll.
 */

export const STUDIO_WORKSTATION_MIN_WIDTH = 1024;

export type StudioChrome = "workstation" | "stacked";

export type OverlayBox = {
  top: number;
  left: number;
  width: number;
  height: number;
};

export type Viewport = {
  width: number;
  height: number;
};

export function studioChrome(viewportWidth: number): StudioChrome {
  return viewportWidth >= STUDIO_WORKSTATION_MIN_WIDTH ? "workstation" : "stacked";
}

/** Approve / Revise stay inline on the workstation and split the row on small screens. */
export function decisionLayout(viewportWidth: number): "inline" | "two-up" {
  return studioChrome(viewportWidth) === "workstation" ? "inline" : "two-up";
}

/** Guide Me / Take Over targets that live in the agent dock. */
export function sheetForOverlayTarget(targetId: string): "chat" | "closed" {
  return targetId === "composer" ? "chat" : "closed";
}

export function isTargetFullyVisible(box: OverlayBox, viewport: Viewport, margin = 8): boolean {
  if (box.width <= 0 || box.height <= 0 || viewport.width <= 0 || viewport.height <= 0) return false;
  return (
    box.top >= margin &&
    box.left >= margin &&
    box.top + box.height <= viewport.height - margin &&
    box.left + box.width <= viewport.width - margin
  );
}

export function clampOverlayRing(box: OverlayBox, viewport: Viewport, pad = 4): OverlayBox {
  const margin = 4;
  const rawTop = box.top - pad;
  const rawLeft = box.left - pad;
  const rawRight = box.left + box.width + pad;
  const rawBottom = box.top + box.height + pad;
  const left = Math.min(Math.max(margin, rawLeft), Math.max(margin, viewport.width - margin - 8));
  const top = Math.min(Math.max(margin, rawTop), Math.max(margin, viewport.height - margin - 8));
  const right = Math.min(Math.max(left + 8, rawRight), viewport.width - margin);
  const bottom = Math.min(Math.max(top + 8, rawBottom), viewport.height - margin);
  return {
    top,
    left,
    width: Math.max(8, right - left),
    height: Math.max(8, bottom - top),
  };
}

export function clampPoint(x: number, y: number, viewport: Viewport, margin = 8): { x: number; y: number } {
  return {
    x: Math.min(Math.max(margin, x), Math.max(margin, viewport.width - margin)),
    y: Math.min(Math.max(margin, y), Math.max(margin, viewport.height - margin)),
  };
}

export type BadgePlacement = {
  top: number;
  left: number;
  maxWidth: number;
};

export function placeAgentBadge(
  box: OverlayBox,
  viewport: Viewport,
  cluster: { width: number; height: number },
): BadgePlacement {
  const margin = 8;
  const maxWidth = Math.max(96, viewport.width - margin * 2);
  const width = Math.min(Math.max(cluster.width, 44), maxWidth);
  const height = Math.max(44, cluster.height);
  let left = box.left;
  if (left + width > viewport.width - margin) left = viewport.width - margin - width;
  if (left < margin) left = margin;
  let top = box.top - height - 8;
  if (top < margin) top = box.top + box.height + 8;
  if (top + height > viewport.height - margin) top = Math.max(margin, viewport.height - margin - height);
  return { top, left, maxWidth: Math.max(44, viewport.width - margin - left) };
}

/** Desktop badge anchor. Kept identical to the workstation overlay so wide layouts do not shift. */
export function placeWorkstationBadge(box: OverlayBox, viewport: Viewport): { top: number; left: number } {
  const clusterWidth = 330;
  const left = Math.min(Math.max(8, box.left), viewport.width - clusterWidth - 8);
  const above = box.top - 40;
  return { top: above > 8 ? above : box.top + box.height + 8, left };
}
