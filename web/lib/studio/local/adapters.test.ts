import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { authorizeStudioFromHeaders, ensureRemoteToken, tokensMatch } from "./auth";
import {
  NVIDIA_SMI_ARGS,
  NVIDIA_SMI_TIMEOUT_MS,
  formatGpuName,
  parseNvidiaSmiCsv,
  probeGpu,
} from "./gpu";
import {
  completeOllamaChat,
  effectiveOllamaModel,
  gpuGuardProbeUrl,
  parseOllamaChat,
  parseOllamaTags,
  probeOllama,
} from "./ollama";
import { tokenFilePath } from "./paths";
import {
  defaultStudioSettings,
  normalizeHttpBase,
  readStudioSettings,
  validateStudioSettings,
  writeStudioSettings,
} from "./settings";
import { addStoredJob, readStudioState, saveStoredDecision, setStoredPerformanceMode } from "./state-store";
import { clearRuntimeCache } from "./studio-cache";
import { decodeMediaId, encodeMediaId, expandUserPath, resolveWatchMedia, scanWatchFolders } from "./watch";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

const ENV_KEYS = ["AIE_STUDIO_DATA_DIR", "AIE_STUDIO_FORCE_DEMO", "AIE_STUDIO_API_TOKEN", "VERCEL"] as const;

function rememberEnv(): Record<string, string | undefined> {
  return Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
}

function restoreEnv(saved: Record<string, string | undefined>) {
  for (const key of ENV_KEYS) {
    const value = saved[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  clearRuntimeCache();
}

test("nvidia-smi CSV parsing keeps the detected adapter name", () => {
  assert.deepEqual([...NVIDIA_SMI_ARGS], [
    "--query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu",
    "--format=csv,noheader,nounits",
  ]);
  assert.equal(NVIDIA_SMI_TIMEOUT_MS, 1500);

  const parsed = parseNvidiaSmiCsv("NVIDIA GeForce RTX 4070, 12, 1024, 12288, 41\n");
  assert.ok(parsed);
  assert.equal(parsed?.name, "RTX 4070");
  assert.equal(parsed?.util, 12);
  assert.equal(parsed?.memoryUsedMb, 1024);
  assert.equal(parsed?.memoryTotalMb, 12288);
  assert.equal(parsed?.temperatureC, 41);
  assert.equal(formatGpuName("AMD Radeon RX 7800 XT"), "RX 7800 XT");
  assert.equal(parseNvidiaSmiCsv(""), null);
  assert.equal(parseNvidiaSmiCsv("not,a,gpu,row"), null);
});

test("GPU probe falls back when nvidia-smi is missing or times out", async () => {
  let timeout = 0;
  const missing = await probeGpu(async (_command, _args, timeoutMs) => {
    timeout = timeoutMs;
    return { ok: false, stdout: "", stderr: "not found", errorCode: "ENOENT" };
  });
  assert.equal(timeout, 1500);
  assert.equal(missing.source, "cpu");
  assert.equal(missing.name, "CPU Only");
  assert.equal(missing.available, false);

  const timedOut = await probeGpu(async () => ({ ok: false, stdout: "", stderr: "", errorCode: "ETIMEDOUT" }));
  assert.equal(timedOut.name, "CPU Only");

  const live = await probeGpu();
  assert.ok(live.source === "cpu" || live.source === "nvidia-smi");
  assert.ok(live.name.length > 0);
});

test("Ollama tag parsing, model pick, and unreachable fallback", async () => {
  assert.deepEqual(parseOllamaTags({ models: [{ name: "example:latest" }, { name: " " }, { nope: true }] }), ["example:latest"]);
  assert.equal(parseOllamaTags(null).length, 0);
  assert.equal(effectiveOllamaModel("example:latest", ["other", "example:latest"]), "example:latest");
  assert.equal(effectiveOllamaModel("", ["first:latest"]), "first:latest");
  assert.equal(effectiveOllamaModel("missing", ["first:latest"]), "first:latest");
  assert.equal(parseOllamaChat({ message: { content: "  hello  " } }), "hello");
  assert.equal(parseOllamaChat({ message: { content: "  " } }), null);

  const reply = await completeOllamaChat({
    baseUrl: "http://127.0.0.1:11434",
    model: "example:latest",
    messages: [{ role: "user", content: "hi" }],
    fetchImpl: async () => new Response(JSON.stringify({ message: { content: "Local model reply" } }), { status: 200 }),
  });
  assert.equal(reply, "Local model reply");

  const failed = await completeOllamaChat({
    baseUrl: "http://127.0.0.1:11434",
    model: "example:latest",
    messages: [{ role: "user", content: "hi" }],
    fetchImpl: async () => {
      throw new Error("offline");
    },
  });
  assert.equal(failed, null);
  assert.equal(await completeOllamaChat({ baseUrl: "file:///tmp/ollama", model: "example", messages: [] }), null);

  const offline = await probeOllama(
    { ollamaBaseUrl: "http://127.0.0.1:9", selectedModel: "" },
    async () => {
      throw new Error("refused");
    },
  );
  assert.equal(offline.reachable, false);
  assert.equal(gpuGuardProbeUrl("http://127.0.0.1:8765"), "http://127.0.0.1:8765/health");
  assert.equal(gpuGuardProbeUrl("http://127.0.0.1:8765/status"), "http://127.0.0.1:8765/status");
  assert.equal(gpuGuardProbeUrl("file:///tmp/guard"), null);
  assert.equal(normalizeHttpBase("http://user:pass@127.0.0.1:11434"), null);
});

test.describe("studio settings, watch folders, and queue", { concurrency: false }, () => {
  let saved: Record<string, string | undefined> = {};
  let dataDir = "";

  test.beforeEach(async () => {
    saved = rememberEnv();
    dataDir = await mkdtemp(path.join(os.tmpdir(), "aie-studio-"));
    process.env.AIE_STUDIO_DATA_DIR = dataDir;
    delete process.env.AIE_STUDIO_FORCE_DEMO;
    delete process.env.AIE_STUDIO_API_TOKEN;
    delete process.env.VERCEL;
    clearRuntimeCache();
  });

  test.afterEach(async () => {
    restoreEnv(saved);
    await rm(dataDir, { recursive: true, force: true });
  });

  test("settings persist, reject bad URLs, and stay free of fixed machine paths", async () => {
    const defaults = defaultStudioSettings();
    assert.equal(defaults.watchFolders.length, 0);
    assert.equal(defaults.remoteAccess.enabled, false);
    assert.match(defaults.ollamaBaseUrl, /^https?:\/\//);

    const invalid = validateStudioSettings({
      ...defaults,
      ollamaBaseUrl: "file:///tmp/ollama",
      watchFolders: [{ id: "wf_1", label: "Clips", path: "/tmp/clips", module: "reel" }],
    });
    assert.equal(invalid.ok, false);

    const folder = path.join(dataDir, "incoming");
    const savedSettings = validateStudioSettings({
      ...defaults,
      watchFolders: [{ id: "wf_images", label: "Stills", path: folder, module: "image" }],
      selectedModel: "example:latest",
    });
    assert.equal(savedSettings.ok, true);
    if (!savedSettings.ok) return;
    await writeStudioSettings(savedSettings.value);
    const loaded = await readStudioSettings();
    assert.equal(loaded.watchFolders[0]?.path, folder);
    assert.equal(loaded.selectedModel, "example:latest");
    const raw = await readFile(path.join(dataDir, "studio-settings.json"), "utf8");
    assert.doesNotMatch(raw, /[A-Za-z]:\\/);
    assert.equal(expandUserPath("~/Videos"), path.join(os.homedir(), "Videos"));
  });

  test("watch scan is bounded and media ids cannot escape the folder", async () => {
    const root = path.join(dataDir, "watch");
    const outside = path.join(dataDir, "outside");
    await mkdir(path.join(root, "nested", "deep", "too"), { recursive: true });
    await mkdir(outside, { recursive: true });
    await writeFile(path.join(root, "keep.png"), PNG);
    await writeFile(path.join(root, "notes.txt"), "nope");
    await writeFile(path.join(root, "nested", "also.png"), PNG);
    await writeFile(path.join(root, "nested", "deep", "still.png"), PNG);
    await writeFile(path.join(root, "nested", "deep", "too", "skip.png"), PNG);
    await writeFile(path.join(outside, "secret.png"), PNG);
    await symlink(path.join(outside, "secret.png"), path.join(root, "escape.png"));

    const settings = defaultStudioSettings();
    settings.watchFolders = [
      { id: "wf_images", label: "Stills", path: root, module: "image" },
      { id: "wf_video", label: "Clips", path: root, module: "video" },
    ];
    settings.enabledModules.video = false;
    const hits = await scanWatchFolders(settings);
    const names = hits.map((hit) => hit.name).sort();
    assert.deepEqual(names, ["also.png", "keep.png", "still.png"]);

    const keep = hits.find((hit) => hit.name === "keep.png");
    assert.ok(keep);
    const resolved = await resolveWatchMedia(keep?.id ?? "", settings.watchFolders);
    assert.equal(resolved?.filePath, path.join(root, "keep.png"));

    const traversal = Buffer.from(JSON.stringify({ f: "wf_images", r: "../outside/secret.png" }), "utf8").toString("base64url");
    assert.equal(decodeMediaId(traversal), null);
    assert.equal(await resolveWatchMedia(traversal, settings.watchFolders), null);
    const linkId = encodeMediaId("wf_images", "escape.png");
    assert.equal(await resolveWatchMedia(linkId, settings.watchFolders), null);
    assert.equal(await resolveWatchMedia(encodeMediaId("missing", "keep.png"), settings.watchFolders), null);
  });

  test("approve and revise persist, and game mode pauses the queue", async () => {
    const approved = await saveStoredDecision({ id: "cap-0016", decision: "approved" });
    assert.equal(approved.ok, true);
    if (!approved.ok) return;
    assert.equal(approved.state.decisions["cap-0016"]?.status, "approved");

    const revised = await saveStoredDecision({
      id: "cap-0017",
      decision: "revise",
      note: "Lift the fog on the spires.",
      code: "WL-demo-0017-redo",
      kindLabel: "Video Render",
    });
    assert.equal(revised.ok, true);
    if (!revised.ok) return;
    assert.equal(revised.state.jobs.some((job) => job.code === "WL-demo-0017-redo" && job.status === "queued"), true);
    const again = await saveStoredDecision({
      id: "cap-0017",
      decision: "revise",
      note: "Lift the fog on the spires.",
      code: "WL-demo-0017-redo",
      kindLabel: "Video Render",
    });
    assert.equal(again.ok, true);
    if (!again.ok) return;
    assert.equal(again.state.jobs.filter((job) => job.code === "WL-demo-0017-redo").length, 1);

    const blank = await saveStoredDecision({ id: "cap-0018", decision: "revise", note: "   " });
    assert.equal(blank.ok, false);

    const paused = await setStoredPerformanceMode("game");
    assert.equal(paused.performanceMode, "game");
    assert.equal(paused.jobs.some((job) => job.status === "queued"), false);
    assert.equal(paused.jobs.some((job) => job.status === "paused"), true);
    const added = await addStoredJob({ kindLabel: "Image Render", code: "LOCAL-STILL" });
    assert.equal(added.ok, true);
    if (!added.ok) return;
    assert.equal(added.state.jobs.find((job) => job.code === "LOCAL-STILL")?.status, "paused");
    const resumed = await setStoredPerformanceMode("ai");
    assert.equal(resumed.jobs.find((job) => job.code === "LOCAL-STILL")?.status, "queued");
    const stored = await readStudioState();
    assert.equal(stored.performanceMode, "ai");
    assert.equal(stored.decisions["cap-0016"]?.status, "approved");
  });

  test("remote bearer token allows loopback without a header and rejects other hosts", async () => {
    const settings = defaultStudioSettings();
    settings.remoteAccess.enabled = true;
    await writeStudioSettings(settings);
    await ensureRemoteToken(true);
    const token = (await readFile(tokenFilePath(), "utf8")).trim();
    assert.equal(tokensMatch(token, token), true);
    assert.equal(tokensMatch(token, "nope"), false);

    const remote = await authorizeStudioFromHeaders({
      host: "studio.example",
      authorization: null,
      forwardedFor: null,
      cookie: null,
    });
    assert.equal(remote.ok, false);
    const bearer = await authorizeStudioFromHeaders({
      host: "studio.example",
      authorization: `Bearer ${token}`,
      forwardedFor: null,
      cookie: null,
    });
    assert.equal(bearer.ok, true);
    const cookie = await authorizeStudioFromHeaders({
      host: "studio.example",
      authorization: null,
      forwardedFor: null,
      cookie: `aie_studio_auth=${encodeURIComponent(token)}`,
    });
    assert.equal(cookie.ok, true);
    const loopback = await authorizeStudioFromHeaders({
      host: "127.0.0.1:3000",
      authorization: null,
      forwardedFor: null,
      cookie: null,
    });
    assert.equal(loopback.ok, true);
    const forwarded = await authorizeStudioFromHeaders({
      host: "127.0.0.1:3000",
      authorization: null,
      forwardedFor: "203.0.113.10",
      cookie: null,
    });
    assert.equal(forwarded.ok, false);
  });
});
