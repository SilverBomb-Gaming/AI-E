import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import {
  clampOverlayRing,
  clampPoint,
  decisionLayout,
  isTargetFullyVisible,
  placeAgentBadge,
  placeWorkstationBadge,
  sheetForOverlayTarget,
  studioChrome,
} from "./responsive";

function webRoot(): string {
  const cwd = process.cwd();
  if (existsSync(join(cwd, "design-system", "components.css"))) return cwd;
  const nested = join(cwd, "web");
  if (existsSync(join(nested, "design-system", "components.css"))) return nested;
  throw new Error("Could not find web/design-system/components.css from the current working directory.");
}

test("stacked chrome is used below 1024 and the workstation stays at desktop widths", () => {
  assert.equal(studioChrome(390), "stacked");
  assert.equal(studioChrome(768), "stacked");
  assert.equal(studioChrome(1023), "stacked");
  assert.equal(studioChrome(1024), "workstation");
  assert.equal(studioChrome(1200), "workstation");
  assert.equal(studioChrome(1440), "workstation");
  assert.equal(decisionLayout(390), "two-up");
  assert.equal(decisionLayout(844), "two-up");
  assert.equal(decisionLayout(1024), "inline");
  assert.equal(decisionLayout(1440), "inline");
});

test("guide overlay opens chat only for the composer and otherwise leaves the page column", () => {
  assert.equal(sheetForOverlayTarget("composer"), "chat");
  assert.equal(sheetForOverlayTarget("approve"), "closed");
  assert.equal(sheetForOverlayTarget("revise"), "closed");
  assert.equal(sheetForOverlayTarget("play"), "closed");
  assert.equal(sheetForOverlayTarget("filter"), "closed");
});

test("mobile overlay chrome clamps inside a 390x844 viewport", () => {
  const viewport = { width: 390, height: 844 };
  const box = { top: 790, left: 280, width: 176, height: 62 };
  assert.equal(isTargetFullyVisible(box, viewport), false);

  const ring = clampOverlayRing(box, viewport);
  assert.ok(ring.left >= 4);
  assert.ok(ring.top >= 4);
  assert.ok(ring.left + ring.width <= viewport.width - 4);
  assert.ok(ring.top + ring.height <= viewport.height - 4);

  const ripple = clampPoint(box.left + box.width / 2, box.top + box.height / 2, viewport);
  assert.ok(ripple.x >= 8 && ripple.x <= viewport.width - 8);
  assert.ok(ripple.y >= 8 && ripple.y <= viewport.height - 8);

  const badge = placeAgentBadge(box, viewport, { width: 330, height: 72 });
  assert.ok(badge.maxWidth <= viewport.width - 16);
  assert.ok(badge.left >= 8);
  assert.ok(badge.left + badge.maxWidth <= viewport.width - 8);
  assert.ok(badge.top >= 8);
  assert.ok(badge.top + 72 <= viewport.height - 8);
});

test("workstation badge placement stays on the desktop anchor", () => {
  const viewport = { width: 1440, height: 900 };
  const box = { top: 420, left: 640, width: 176, height: 62 };
  assert.deepEqual(placeWorkstationBadge(box, viewport), { top: 380, left: 640 });

  const edge = placeWorkstationBadge({ top: 20, left: 1400, width: 80, height: 40 }, viewport);
  assert.equal(edge.left, 1440 - 330 - 8);
  assert.equal(edge.top, 20 + 40 + 8);
});

test("mobile CSS unlocks page scroll without rewriting the workstation shell", () => {
  const css = readFileSync(join(webRoot(), "design-system", "components.css"), "utf8");
  const mobileAt = css.indexOf("@media (max-width: 1023px)");
  assert.ok(mobileAt > 0, "missing stacked-layout media query");
  const desktop = css.slice(0, mobileAt);
  const mobile = css.slice(mobileAt);

  assert.match(desktop, /\.aie-studio\s*\{[^}]*min-width:\s*1180px/);
  assert.match(desktop, /\.aie-studio\s*\{[^}]*overflow:\s*hidden/);
  assert.match(desktop, /grid-template-columns:\s*var\(--aie-sidebar-w\)\s*minmax\(0,\s*1fr\)\s*var\(--aie-dock-w\)/);
  assert.match(desktop, /height:\s*100dvh/);
  assert.match(desktop, /overflow:\s*hidden/);

  assert.match(mobile, /min-height:\s*100dvh/);
  assert.match(mobile, /overflow-y:\s*auto/);
  assert.match(mobile, /overflow-x:\s*hidden/);
  assert.match(mobile, /grid-template-columns:\s*1fr\s*1fr/);
  assert.match(mobile, /min-height:\s*44px/);
  assert.match(mobile, /overflow-x:\s*auto/);
  assert.doesNotMatch(mobile, /min-width:\s*1180px/);
});
