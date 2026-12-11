import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { isStudioDemo, resolveStudioDataDir, withStudioDataDir } from "./data-dir";
import { isInsideDir } from "./paths";

async function tempDir(): Promise<string> {
  return mkdtemp(path.join(tmpdir(), "aie-dir-"));
}

test("prefers the env data dir, then home, then a repo-local folder", async (t) => {
  const root = await tempDir();
  t.after(() => rm(root, { recursive: true, force: true }));
  const envDir = path.join(root, "env-data");
  const home = path.join(root, "home");
  const cwd = path.join(root, "repo");
  await mkdir(home);
  await mkdir(cwd);

  assert.equal(resolveStudioDataDir({ env: { AIE_STUDIO_DATA_DIR: envDir }, cwd, home, tmp: path.join(root, "tmp") }), path.resolve(envDir));

  const fromHome = resolveStudioDataDir({ env: {}, cwd, home, tmp: path.join(root, "tmp") });
  assert.equal(fromHome, path.join(home, ".aie-studio"));

  const blockedHome = path.join(root, "not-a-directory");
  await writeFile(blockedHome, "x");
  const fromRepo = resolveStudioDataDir({ env: {}, cwd, home: blockedHome, tmp: path.join(root, "tmp") });
  assert.equal(fromRepo, path.join(cwd, ".aie-studio"));
  assert.equal(isInsideDir(fromRepo, path.join(fromRepo, "outputs", "image")), true);
  assert.equal(isInsideDir(fromRepo, path.join(root, "outside")), false);
});

test("demo mode follows the studio and hosted flags", () => {
  assert.equal(isStudioDemo({ AIE_STUDIO_FORCE_DEMO: "1" }), true);
  assert.equal(isStudioDemo({ VERCEL: "1" }), true);
  assert.equal(isStudioDemo({ AIE_FORCE_DEMO: "yes" }), true);
  assert.equal(isStudioDemo({}), false);
});

test("withStudioDataDir isolates the directory used by route handlers", async (t) => {
  const root = await tempDir();
  t.after(() => rm(root, { recursive: true, force: true }));
  const { studioDataDir } = await import("./data-dir");
  const seen = await withStudioDataDir(root, async () => studioDataDir());
  assert.equal(seen, root);
});
