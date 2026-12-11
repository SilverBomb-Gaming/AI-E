import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { POST as chatPost } from "../../app/api/chat/route";
import { GET as botsGet, POST as botsPost } from "../../app/api/studio/bots/route";
import { DELETE as botsDelete, PUT as botsPut } from "../../app/api/studio/bots/[id]/route";
import { GET as productionGet, POST as productionPost } from "../../app/api/studio/production/route";
import { GET as teamGet, POST as teamPost } from "../../app/api/studio/team-chat/route";
import { GET as workersGet } from "../../app/api/studio/workers/route";
import { withStudioDataDir } from "./data-dir";
import type { StudioBot } from "./bot-model";

async function tempDir(t: { after: (fn: () => unknown) => void }): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "aie-api-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

function jsonRequest(url: string, body: unknown, method = "POST"): Request {
  return new Request(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

test("bot routes persist built-in edits and custom create, edit, and delete", async (t) => {
  const dir = await tempDir(t);
  await withStudioDataDir(dir, async () => {
    const listed = await botsGet();
    const seeded = (await listed.json()) as { bots: StudioBot[] };
    assert.equal(listed.status, 200);
    assert.equal(seeded.bots.length, 6);

    const renamed = await botsPut(jsonRequest("http://local/api/studio/bots/music", { bot: { name: "Score Bot" } }), {
      params: { id: "music" },
    });
    const renamedBody = (await renamed.json()) as { bot: StudioBot };
    assert.equal(renamed.status, 200);
    assert.equal(renamedBody.bot.name, "Score Bot");
    assert.equal(renamedBody.bot.builtIn, true);

    const created = await botsPost(jsonRequest("http://local/api/studio/bots", { bot: { name: "Thumbnail Clerk", role: "Custom stills", module: "custom" } }));
    const createdBody = (await created.json()) as { bot: StudioBot };
    assert.equal(created.status, 200);
    assert.equal(createdBody.bot.builtIn, false);

    const blocked = await botsDelete(new Request("http://local/api/studio/bots/music", { method: "DELETE" }), { params: { id: "music" } });
    assert.equal(blocked.status, 409);

    const removed = await botsDelete(new Request(`http://local/api/studio/bots/${createdBody.bot.id}`, { method: "DELETE" }), {
      params: { id: createdBody.bot.id },
    });
    const removedBody = (await removed.json()) as { bots: StudioBot[] };
    assert.equal(removed.status, 200);
    assert.equal(removedBody.bots.some((bot) => bot.id === createdBody.bot.id), false);
  });
});

test("team chat and studio chat routes create a coordinator job", async (t) => {
  const dir = await tempDir(t);
  await withStudioDataDir(dir, async () => {
    const posted = await teamPost(jsonRequest("http://local/api/studio/team-chat", { text: "run video pass on the trailer" }));
    const body = (await posted.json()) as { delegation?: { botId: string; code: string }; jobs: { status: string }[] };
    assert.equal(posted.status, 200);
    assert.equal(body.delegation?.botId, "video");
    assert.equal(body.jobs.at(-1)?.status, "queued");

    const feed = await teamGet();
    const entries = (await feed.json()) as { entries: { kind?: string; text: string }[] };
    assert.equal(entries.entries.some((entry) => entry.kind === "handoff"), true);

    const chat = await chatPost(
      jsonRequest("http://local/api/chat", {
        messages: [{ role: "user", content: "queue a thumbnail for the episode" }],
        studio: { botId: "coordinator" },
      }),
    );
    const chatBody = (await chat.json()) as { delegation?: { module: string }; reply: string };
    assert.equal(chat.status, 200);
    assert.equal(chatBody.delegation?.module, "video");
    assert.match(chatBody.reply, /Handoff/);
  });
});

test("worker and production routes expose tools, scan dedupe, and game-mode pause", async (t) => {
  const dir = await tempDir(t);
  await withStudioDataDir(dir, async () => {
    const workers = await workersGet();
    const status = (await workers.json()) as { ok: boolean; adapters: { id: string; detail: string }[]; gpu: { name: string } };
    assert.equal(workers.status, 200);
    assert.equal(status.ok, true);
    assert.ok(status.adapters.some((adapter) => adapter.id === "video" && adapter.detail.length > 0));
    assert.equal(typeof status.gpu.name, "string");
    assert.equal(/RTX 3090|SBG_PC/.test(JSON.stringify(status)), false);

    const { mkdir, writeFile } = await import("node:fs/promises");
    const source = path.join(dir, "inbox", "image", "frame.png");
    await mkdir(path.dirname(source), { recursive: true });
    await writeFile(source, Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64"));

    await productionPost(jsonRequest("http://local/api/studio/production", { action: "set", constantProduction: true, performanceMode: "ai" }));
    const scanned = await productionPost(jsonRequest("http://local/api/studio/production", { action: "scan" }));
    const first = (await scanned.json()) as { jobs: { status: string }[]; watchItems: { status: string }[] };
    assert.equal(first.jobs.length, 1);

    const again = await productionPost(jsonRequest("http://local/api/studio/production", { action: "scan" }));
    const second = (await again.json()) as { jobs: { status: string }[] };
    assert.equal(second.jobs.length, 1);

    const paused = await productionPost(jsonRequest("http://local/api/studio/production", { action: "set", performanceMode: "game", constantProduction: true }));
    const pausedBody = (await paused.json()) as { pill: string; jobs: { status: string }[] };
    assert.equal(pausedBody.pill, "GAME MODE • PAUSED");

    const view = await productionGet();
    const viewBody = (await view.json()) as { settings: { performanceMode: string }; watchItems: { status: string }[] };
    assert.equal(view.status, 200);
    assert.equal(viewBody.settings.performanceMode, "game");
    if (first.watchItems[0]) assert.equal(first.watchItems[0].status, "pending");
  });
});
