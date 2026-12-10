import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import { DEFAULT_THEME_ID, REQUIRED_TOKENS, THEMES, resolveTheme } from "./themes";

function webRoot(): string {
  const cwd = process.cwd();
  if (existsSync(join(cwd, "design-system", "tokens.css"))) return cwd;
  const nested = join(cwd, "web");
  if (existsSync(join(nested, "design-system", "tokens.css"))) return nested;
  throw new Error("Could not find web/design-system/tokens.css from the current working directory.");
}

function themeBlock(css: string, id: string): string {
  const marker = `[data-theme="${id}"]`;
  const start = css.indexOf(marker);
  assert.ok(start >= 0, `missing theme selector ${id}`);
  const open = css.indexOf("{", start);
  const close = css.indexOf("}", open);
  assert.ok(close > open, `missing theme block ${id}`);
  return css.slice(open + 1, close);
}

function filesUnder(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === ".next") continue;
    const path = join(dir, entry);
    const info = statSync(path);
    if (info.isDirectory()) out.push(...filesUnder(path));
    else if (/\.(ts|tsx|css|md)$/.test(entry)) out.push(path);
  }
  return out;
}

test("ships three switchable presets and defaults to Pro Studio Workstation", () => {
  assert.equal(THEMES.length, 3);
  assert.deepEqual(
    THEMES.map((theme) => theme.id),
    ["pro-studio", "precision-minimal", "silverbomb-flagship"],
  );
  assert.equal(new Set(THEMES.map((theme) => theme.id)).size, 3);
  assert.equal(DEFAULT_THEME_ID, "pro-studio");
  assert.equal(THEMES[0]?.label, "Pro Studio Workstation");
  assert.equal(resolveTheme(null), "pro-studio");
  assert.equal(resolveTheme("precision-minimal"), "precision-minimal");
  assert.equal(resolveTheme("not-a-theme"), "pro-studio");
  assert.equal(THEMES[0]?.swatch.bg, "#141519");
  assert.equal(THEMES[0]?.swatch.elevated, "#1B1D23");
  assert.equal(THEMES[0]?.swatch.accent, "#E59A2B");
});

test("each theme block defines the shared token contract", () => {
  const css = readFileSync(join(webRoot(), "design-system", "tokens.css"), "utf8");
  const pro = themeBlock(css, "pro-studio");
  const precision = themeBlock(css, "precision-minimal");
  const flagship = themeBlock(css, "silverbomb-flagship");

  for (const block of [pro, precision, flagship]) {
    for (const token of REQUIRED_TOKENS) {
      assert.match(block, new RegExp(`${token}\\s*:`), `missing ${token}`);
    }
    assert.match(block, /--aie-border-width:\s*1px/);
    assert.match(block, /--aie-font-sans:/);
    assert.match(block, /--aie-font-mono:/);
    assert.match(block, /--aie-success:/);
    assert.match(block, /--aie-danger:/);
  }

  assert.match(pro, /#141519/);
  assert.match(pro, /#1B1D23/);
  assert.match(pro, /#E59A2B/);
  assert.match(precision, /#0C0F14/i);
  assert.match(precision, /#3CB4FF/i);
  assert.match(flagship, /#141618/i);
  assert.match(flagship, /#E4572E/i);
});

test("studio sources do not hardcode drive-letter paths", () => {
  const root = webRoot();
  const paths = [
    ...filesUnder(join(root, "design-system")),
    ...filesUnder(join(root, "lib", "studio")),
    ...filesUnder(join(root, "components", "studio")),
    ...filesUnder(join(root, "app", "studio")),
    ...filesUnder(join(root, "app", "api", "studio")),
    join(root, "..", "docs", "design-system.md"),
  ];
  const offenders: string[] = [];
  for (const path of paths) {
    if (!existsSync(path) || path.endsWith(".test.ts")) continue;
    const source = readFileSync(path, "utf8");
    if (/C:\\|C:\//.test(source)) offenders.push(path);
  }
  assert.deepEqual(offenders, []);
});
