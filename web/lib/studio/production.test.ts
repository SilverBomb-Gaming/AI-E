import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { defaultWatchFolders } from "./bot-model";
import { readBots } from "./bots-store";
import { ensureStudioLayout, enqueueTestJob, pumpProduction, scanWatchFolders, updateSettings } from "./production";
import { readStudioState } from "./studio-state";
import type { StudioWorkerAdapter } from "./workers";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

async function tempDir(t: { after: (fn: () => unknown) => void }): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "aie-prod-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

function slowImageAdapter(seen: string[], dir: string): { adapter: StudioWorkerAdapter; max: () => number } {
  let active = 0;
  let maxActive = 0;
  const adapter: StudioWorkerAdapter = {
    id: "image",
    module: "image",
    label: "Image Worker",
    async checkAvailability() {
      return { available: true, detail: "test" };
    },
    async execute(job) {
      active += 1;
      maxActive = Math.max(maxActive, active);
      const bots = await readBots(dir);
      seen.push(bots.find((bot) => bot.id === job.botId)?.status ?? "missing");
      await new Promise((resolve) => setTimeout(resolve, 40));
      active -= 1;
      return { ok: true, summary: `done ${job.id}`, logs: ["ran"], outputs: [], simulated: true };
    },
  };
  return { adapter, max: () => maxActive };
}

test("watch-folder scan deduplicates path, mtime, and size", async (t) => {
  const dir = await tempDir(t);
  await ensureStudioLayout(dir, defaultWatchFolders());
  const inbox = path.join(dir, "inbox", "image");
  const source = path.join(inbox, "shot.png");
  await writeFile(source, PNG);

  const first = await scanWatchFolders(dir);
  assert.equal(first.length, 1);
  assert.equal((await scanWatchFolders(dir)).length, 0);

  const later = new Date(Date.now() + 4000);
  await utimes(source, later, later);
  const again = await scanWatchFolders(dir);
  assert.equal(again.length, 1);
  assert.notEqual(again[0]?.fingerprint, first[0]?.fingerprint);
  assert.deepEqual(await readFile(source), PNG);
});

test("runs one FIFO job at a time, then records a pending watch item", async (t) => {
  const dir = await tempDir(t);
  const seen: string[] = [];
  const { adapter, max } = slowImageAdapter(seen, dir);
  await updateSettings(dir, { constantProduction: true, performanceMode: "ai" });
  const first = await enqueueTestJob(dir, "image");
  const second = await enqueueTestJob(dir, "image");
  await Promise.all([
    pumpProduction(dir, { limit: 1, adapters: [adapter.module === "image" ? adapter : adapter] }),
    pumpProduction(dir, { limit: 1, adapters: [adapter] }),
  ]);
  assert.equal(max(), 1);
  assert.deepEqual(seen, ["working", "working"]);
  const state = await readStudioState(dir);
  assert.deepEqual(
    state.jobs.map((job) => job.id),
    [first.job.id, second.job.id],
  );
  assert.equal(state.jobs.every((job) => job.status === "completed"), true);
  assert.equal(state.watchItems.length, 2);
  assert.equal(state.watchItems.every((item) => item.status === "pending"), true);
  const bots = await readBots(dir);
  assert.equal(bots.find((bot) => bot.id === "image")?.status, "idle");
});

test("game mode pauses the queue and AI mode resumes it", async (t) => {
  const dir = await tempDir(t);
  const { adapter } = slowImageAdapter([], dir);
  await updateSettings(dir, { constantProduction: true, performanceMode: "game" });
  await enqueueTestJob(dir, "image");
  const paused = await pumpProduction(dir, { limit: 3, adapters: [adapter] });
  assert.equal(paused.phase, "paused");
  assert.equal(paused.pill, "GAME MODE • PAUSED");
  assert.equal(paused.jobs[0]?.status, "queued");

  await updateSettings(dir, { constantProduction: true, performanceMode: "ai" });
  const resumed = await pumpProduction(dir, { limit: 3, adapters: [adapter] });
  assert.equal(resumed.jobs[0]?.status, "completed");
  assert.equal(resumed.watchItems[0]?.status, "pending");
  assert.equal(resumed.phase === "paused", false);
});

test("a busy gpu guard waits instead of starting the next job", async (t) => {
  const dir = await tempDir(t);
  let ran = 0;
  const adapter: StudioWorkerAdapter = {
    id: "image",
    module: "image",
    label: "Image Worker",
    async checkAvailability() {
      return { available: true, detail: "test" };
    },
    async execute() {
      ran += 1;
      return { ok: true, summary: "ran", logs: [], outputs: [], simulated: true };
    },
  };
  await updateSettings(dir, { constantProduction: true, performanceMode: "ai", gpuGuardUrl: "http://127.0.0.1:9/gpu" });
  await enqueueTestJob(dir, "video");
  const waiting = await pumpProduction(dir, { limit: 2, adapters: [adapter], guard: async () => "busy" });
  assert.equal(waiting.phase, "waiting-gpu");
  assert.equal(ran, 0);
  assert.equal(waiting.jobs[0]?.status, "queued");
  assert.match(waiting.jobs[0]?.logs.join("\n") ?? "", /GPU guard is busy/);
});

test("constant production scan executes a real image copy into the watch list", async (t) => {
  const dir = await tempDir(t);
  await ensureStudioLayout(dir, defaultWatchFolders());
  const source = path.join(dir, "inbox", "image", "arrival.png");
  await mkdir(path.dirname(source), { recursive: true });
  await writeFile(source, PNG);
  await updateSettings(dir, { constantProduction: true, performanceMode: "ai" });
  const found = await scanWatchFolders(dir);
  assert.equal(found.length, 1);
  const snapshot = await pumpProduction(dir, { limit: 2 });
  assert.equal(snapshot.jobs[0]?.status, "completed");
  assert.equal(snapshot.watchItems[0]?.status, "pending");
  assert.match(snapshot.watchItems[0]?.title ?? "", /arrival\.png/);
  assert.deepEqual(await readFile(source), PNG);
  assert.ok((snapshot.jobs[0]?.outputPaths.length ?? 0) > 0);
});
