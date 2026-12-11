import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { POST as postChat } from "../../../app/api/chat/route";
import { GET as getHealth } from "../../../app/api/studio/health/route";
import { GET as getJobs, POST as postJobs } from "../../../app/api/studio/jobs/route";
import { GET as getMedia } from "../../../app/api/studio/media/route";
import { POST as postMode } from "../../../app/api/studio/mode/route";
import { POST as postSession } from "../../../app/api/studio/session/route";
import { GET as getSettings, PUT as putSettings } from "../../../app/api/studio/settings/route";
import { GET as getSnapshot } from "../../../app/api/studio/snapshot/route";
import { GET as getWatchlist } from "../../../app/api/studio/watchlist/route";
import { POST as postDecision } from "../../../app/api/studio/watchlist/decision/route";
import { ensureRemoteToken } from "./auth";
import { tokenFilePath } from "./paths";
import { defaultStudioSettings, writeStudioSettings } from "./settings";
import { clearRuntimeCache } from "./studio-cache";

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

function localRequest(pathname: string, init?: RequestInit) {
  return new Request(`http://127.0.0.1:3000${pathname}`, init);
}

test.describe("studio API", { concurrency: false }, () => {
  let saved: Record<string, string | undefined> = {};
  let dataDir = "";

  test.beforeEach(async () => {
    saved = rememberEnv();
    dataDir = await mkdtemp(path.join(os.tmpdir(), "aie-studio-api-"));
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

  test("settings round-trip and hosted demo snapshot", async () => {
    const created = await getSettings(localRequest("/api/studio/settings"));
    assert.equal(created.status, 200);
    const createdBody = (await created.json()) as { settings: { ollamaBaseUrl: string; watchFolders: unknown[] } };
    assert.equal(createdBody.settings.watchFolders.length, 0);
    assert.match(createdBody.settings.ollamaBaseUrl, /^https?:\/\//);

    const rejected = await putSettings(
      localRequest("/api/studio/settings", {
        method: "PUT",
        body: JSON.stringify({ ...defaultStudioSettings(), ollamaBaseUrl: "ftp://127.0.0.1/ollama" }),
      }),
    );
    assert.equal(rejected.status, 400);

    process.env.AIE_STUDIO_FORCE_DEMO = "1";
    clearRuntimeCache();
    const snapshot = await getSnapshot(localRequest("/api/studio/snapshot"));
    const body = (await snapshot.json()) as {
      runtime: string;
      gpu: { name: string; source: string };
      watchSource: string;
      captures: unknown[];
    };
    assert.equal(body.runtime, "demo");
    assert.equal(body.gpu.name, "Demo GPU");
    assert.equal(body.gpu.source, "demo");
    assert.equal(body.watchSource, "demo");
    assert.ok(body.captures.length > 0);
  });

  test("watch list, media allowlist, decisions, and jobs", async () => {
    const root = path.join(dataDir, "media");
    const outside = path.join(dataDir, "secret");
    await mkdir(root, { recursive: true });
    await mkdir(outside, { recursive: true });
    await writeFile(path.join(root, "still.png"), PNG);
    await writeFile(path.join(outside, "secret.png"), PNG);
    const settings = defaultStudioSettings();
    settings.watchFolders = [{ id: "wf_images", label: "Stills", path: root, module: "image" }];
    await writeStudioSettings(settings);

    const listed = await getWatchlist(localRequest("/api/studio/watchlist"));
    const listBody = (await listed.json()) as { source: string; captures: Array<{ id: string; title: string; mediaUrl?: string }> };
    assert.equal(listBody.source, "local");
    assert.equal(listBody.captures.length, 1);
    assert.equal(listBody.captures[0]?.title, "still.png");
    const id = listBody.captures[0]?.id ?? "";

    const media = await getMedia(localRequest(`/api/studio/media?id=${encodeURIComponent(id)}`));
    assert.equal(media.status, 200);
    assert.equal(media.headers.get("content-type"), "image/png");
    const bytes = Buffer.from(await media.arrayBuffer());
    assert.equal(bytes.equals(PNG), true);

    const escaped = Buffer.from(JSON.stringify({ f: "wf_images", r: "../secret/secret.png" }), "utf8").toString("base64url");
    const blocked = await getMedia(localRequest(`/api/studio/media?id=${encodeURIComponent(escaped)}`));
    assert.equal(blocked.status, 404);

    const approved = await postDecision(
      localRequest("/api/studio/watchlist/decision", {
        method: "POST",
        body: JSON.stringify({ id, decision: "approved" }),
      }),
    );
    assert.equal(approved.status, 200);
    const afterApprove = (await (await getWatchlist(localRequest("/api/studio/watchlist"))).json()) as {
      captures: Array<{ status: string }>;
    };
    assert.equal(afterApprove.captures[0]?.status, "approved");

    const revised = await postDecision(
      localRequest("/api/studio/watchlist/decision", {
        method: "POST",
        body: JSON.stringify({
          id,
          decision: "revise",
          note: "Crop tighter.",
          code: "still.png-redo",
          kindLabel: "Image Render",
        }),
      }),
    );
    assert.equal(revised.status, 200);
    const revisedBody = (await revised.json()) as { jobs: Array<{ code: string; note?: string; status: string }> };
    assert.equal(revisedBody.jobs.some((job) => job.code === "still.png-redo" && job.note === "Crop tighter."), true);

    const empty = await postDecision(
      localRequest("/api/studio/watchlist/decision", {
        method: "POST",
        body: JSON.stringify({ id, decision: "revise", note: " " }),
      }),
    );
    assert.equal(empty.status, 400);
  });

  test("game mode pauses jobs and the bearer guard covers health", async () => {
    const paused = await postMode(
      localRequest("/api/studio/mode", { method: "POST", body: JSON.stringify({ mode: "game" }) }),
    );
    assert.equal(paused.status, 200);
    const pausedBody = (await paused.json()) as {
      performanceMode: string;
      backgroundLabel: string;
      jobs: Array<{ status: string }>;
    };
    assert.equal(pausedBody.performanceMode, "game");
    assert.equal(pausedBody.backgroundLabel, "GAME MODE • PAUSED");
    assert.equal(pausedBody.jobs.some((job) => job.status === "queued"), false);
    assert.equal(pausedBody.jobs.some((job) => job.status === "paused"), true);

    const created = await postJobs(
      localRequest("/api/studio/jobs", { method: "POST", body: JSON.stringify({ kindLabel: "Video Render", code: "LOCAL-CLIP" }) }),
    );
    const createdBody = (await created.json()) as { jobs: Array<{ code: string; status: string }> };
    assert.equal(createdBody.jobs.find((job) => job.code === "LOCAL-CLIP")?.status, "paused");

    const resumed = await postMode(localRequest("/api/studio/mode", { method: "POST", body: JSON.stringify({ mode: "ai" }) }));
    const resumedBody = (await resumed.json()) as { jobs: Array<{ code: string; status: string }> };
    assert.equal(resumedBody.jobs.find((job) => job.code === "LOCAL-CLIP")?.status, "queued");
    const listed = (await (await getJobs(localRequest("/api/studio/jobs"))).json()) as { jobs: Array<{ code: string }> };
    assert.equal(listed.jobs.some((job) => job.code === "LOCAL-CLIP"), true);

    const settings = defaultStudioSettings();
    settings.remoteAccess.enabled = true;
    await writeStudioSettings(settings);
    await ensureRemoteToken(true);
    clearRuntimeCache();
    const token = (await readFile(tokenFilePath(), "utf8")).trim();

    const denied = await getHealth(new Request("http://studio.example/api/studio/health"));
    assert.equal(denied.status, 401);
    const allowed = await getHealth(
      new Request("http://studio.example/api/studio/health", { headers: { authorization: `Bearer ${token}` } }),
    );
    assert.equal(allowed.status, 200);
    const loopback = await getHealth(localRequest("/api/studio/health"));
    assert.equal(loopback.status, 200);

    const session = await postSession(
      new Request("http://studio.example/api/studio/session", {
        method: "POST",
        body: JSON.stringify({ token }),
      }),
    );
    assert.equal(session.status, 200);
    assert.match(session.headers.get("set-cookie") ?? "", /aie_studio_auth=/);
    const badSession = await postSession(
      new Request("http://studio.example/api/studio/session", {
        method: "POST",
        body: JSON.stringify({ token: "nope" }),
      }),
    );
    assert.equal(badSession.status, 401);
  });

  test("studio chat uses the deterministic specialist reply when Ollama is absent", async () => {
    process.env.AIE_STUDIO_FORCE_DEMO = "1";
    clearRuntimeCache();
    const response = await postChat(
      localRequest("/api/chat", {
        method: "POST",
        body: JSON.stringify({
          messages: [{ role: "user", content: "Hold the caption pass." }],
          studio: { botId: "video" },
        }),
      }),
    );
    assert.equal(response.status, 200);
    const body = (await response.json()) as { source?: string; reply: string };
    assert.equal(body.source, "local");
    assert.match(body.reply, /Video Bot/);
  });
});
