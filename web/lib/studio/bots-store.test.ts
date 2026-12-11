import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { createBot, deleteBot, readBots, updateBot } from "./bots-store";
import { handleStudioMessage } from "./studio-chat";
import { readStudioState } from "./studio-state";

async function tempDir(t: { after: (fn: () => unknown) => void }): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "aie-bots-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

test("seeds built-in bots and allows edit, custom create, and custom delete", async (t) => {
  const dir = await tempDir(t);
  const seeded = await readBots(dir);
  assert.deepEqual(
    seeded.map((bot) => bot.id),
    ["coordinator", "video", "music", "image", "babylon", "github"],
  );
  assert.equal(seeded.every((bot) => bot.builtIn), true);

  const edited = await updateBot(dir, "video", {
    name: "Video Specialist",
    role: "Local preview passes",
    systemPrompt: "Stay on this machine.",
    model: "llama3.2",
    module: "video",
    allowedWatchFolderIds: ["wf-video"],
  });
  assert.ok(!("error" in edited));
  if ("error" in edited) return;
  assert.equal(edited.bot.name, "Video Specialist");
  assert.equal(edited.bot.model, "llama3.2");
  assert.equal(edited.bot.builtIn, true);
  assert.deepEqual(edited.bot.allowedWatchFolderIds, ["wf-video"]);

  const created = await createBot(dir, {
    name: "Thumbnail Clerk",
    role: "Custom stills",
    module: "image",
    systemPrompt: "Copy previews only.",
    model: "auto",
  });
  assert.ok(!("error" in created));
  if ("error" in created) return;
  assert.equal(created.bot.builtIn, false);
  assert.equal(created.bot.module, "image");
  assert.match(created.bot.id, /^bot-thumbnail-clerk/);

  const blocked = await deleteBot(dir, "video");
  assert.ok("error" in blocked);
  if (!("error" in blocked)) return;
  assert.equal(blocked.status, 409);
  assert.match(blocked.error, /Built-in bots can be edited but not deleted/);

  const removed = await deleteBot(dir, created.bot.id);
  assert.ok(!("error" in removed));
  if ("error" in removed) return;
  assert.equal(removed.bots.some((bot) => bot.id === created.bot.id), false);
  assert.equal((await readBots(dir)).some((bot) => bot.id === "video"), true);
});

test("coordinator delegation persists team chat and a real queued job", async (t) => {
  const dir = await tempDir(t);
  const result = await handleStudioMessage(dir, {
    botId: "coordinator",
    text: "Run video pass on the trailer",
    messageId: "m-501",
  });
  assert.ok(!("error" in result));
  if ("error" in result) return;
  assert.equal(result.delegation?.botId, "video");
  assert.match(result.reply, /Handoff → Video Bot/);
  assert.equal(result.jobs.at(-1)?.status, "queued");

  const state = await readStudioState(dir);
  assert.equal(state.jobs.length, 1);
  assert.equal(state.jobs[0]?.botId, "video");
  assert.equal(state.threads.coordinator.some((line) => line.id === "m-501"), true);
  assert.equal(state.teamChat.some((entry) => entry.kind === "handoff" && entry.jobId === state.jobs[0]?.id), true);

  const team = await handleStudioMessage(dir, { botId: "team", text: "queue a thumbnail from the inbox" });
  assert.ok(!("error" in team));
  if ("error" in team) return;
  assert.equal(team.delegation?.module, "video");
  const after = await readStudioState(dir);
  assert.equal(after.jobs.length, 2);
});
