import assert from "node:assert/strict";
import test from "node:test";

import { attachmentLabel, validateAttachment } from "./attachments";
import { formatAxisLabel, formatElapsed, formatTimecode, GAME_MODE_LABEL, jobSummary } from "./format";
import { localBotReply } from "./replies";
import { createInitialState, displayedCapture, studioReducer } from "./reducer";
import { GUIDE_SCRIPT, TAKEOVER_SCRIPT } from "./scripts";

test("opens on the Pro Studio watch list with the approved status copy", () => {
  const state = createInitialState();

  assert.equal(state.workspaceId, "watch");
  assert.equal(state.botId, "coordinator");
  assert.equal(state.themeId, "pro-studio");
  assert.equal(state.controlMode, "user");
  assert.equal(state.overlay, null);
  assert.equal(state.gpuUtil, 67);
  assert.equal(formatElapsed(state.elapsedSec), "01:42");
  assert.equal(formatTimecode(767), "00:12:47");
  assert.equal(formatTimecode(2118), "00:35:18");
  assert.equal(formatAxisLabel(41), "10:41 AM");
  assert.equal(state.backgroundLabel, "Rendering episode captions...");
  assert.match(state.threads.coordinator[0]?.text ?? "", /approve this capture/i);
  assert.match(state.threads.coordinator[1]?.text ?? "", /scene looks consistent/i);
  assert.deepEqual(jobSummary(state.jobs), { total: 4, completed: 2, queued: 2, rendering: 0, paused: 0 });
});

test("switches workspaces without dropping the active bot conversation", () => {
  const start = createInitialState();
  const chatting = studioReducer(start, { type: "selectBot", botId: "video" });
  const moved = studioReducer(chatting, { type: "selectWorkspace", workspaceId: "pipeline" });

  assert.equal(moved.workspaceId, "pipeline");
  assert.equal(moved.botId, "video");
  assert.equal(moved.threads.video.length, start.threads.video.length);
  assert.equal(moved.threads.coordinator.length, start.threads.coordinator.length);
});

test("switches bot team threads without leaving the center workspace", () => {
  const start = createInitialState();
  const collapsed = studioReducer(start, { type: "setDockCollapsed", collapsed: true });
  const music = studioReducer(collapsed, { type: "selectBot", botId: "music" });
  const back = studioReducer(music, { type: "selectBot", botId: "coordinator" });

  assert.equal(music.workspaceId, "watch");
  assert.equal(music.botId, "music");
  assert.equal(music.dockCollapsed, false);
  assert.equal(back.workspaceId, "watch");
  assert.equal(back.threads.coordinator.length, start.threads.coordinator.length);
  assert.match(back.threads.coordinator[1]?.text ?? "", /Approving is recommended/);
});

test("filters the watch list and approves the displayed capture", () => {
  const start = createInitialState();
  const images = studioReducer(start, { type: "setFilter", filter: "image" });
  assert.equal(displayedCapture(images)?.kind, "image");

  const approved = studioReducer(start, { type: "approveActive" });
  assert.equal(approved.captures[0]?.status, "approved");
  assert.equal(approved.activeCaptureId, "cap-0017");
  assert.equal(displayedCapture(approved)?.status, "pending");
  assert.match(approved.threads.coordinator.at(-1)?.text ?? "", /Approved WL-2024-05-18_0016/);
  assert.match(approved.threads.coordinator.at(-1)?.text ?? "", /Executed engine work: no/);
});

test("revise queues a local redo with an optional screenshot and ignores an empty note", () => {
  const start = createInitialState();
  const blank = studioReducer(studioReducer(start, { type: "setRevisionDraft", value: "   " }), {
    type: "queueRevision",
  });
  assert.equal(blank.jobs.length, start.jobs.length);
  assert.equal(blank.captures[0]?.status, "pending");

  const named = ["C:", "fakepath", "frame.png"].join("\\");
  let revising = studioReducer(start, { type: "openRevise" });
  revising = studioReducer(revising, { type: "setRevisionDraft", value: "Lift the fog on the spires." });
  revising = studioReducer(revising, { type: "attachScreenshot", name: named, url: "data:image/png;base64,abc" });
  const queued = studioReducer(revising, { type: "queueRevision" });

  assert.equal(queued.revisionOpen, false);
  assert.equal(queued.captures[0]?.status, "revision");
  assert.equal(queued.captures[0]?.attachmentName, "frame.png");
  assert.equal(queued.captures[0]?.note, "Lift the fog on the spires.");
  assert.equal(queued.jobs.at(-1)?.code, "WL-2024-05-18_0016-redo");
  assert.equal(queued.jobs.at(-1)?.status, "queued");
  assert.equal(queued.activeCaptureId, "cap-0017");
  assert.match(queued.threads.coordinator.at(-1)?.text ?? "", /Revision queued/);
  assert.match(queued.threads.coordinator.at(-1)?.text ?? "", /frame\.png/);
});

test("Guide Me highlights controls and does not commit the approve", () => {
  const start = createInitialState();
  let guided = studioReducer(start, { type: "startGuide" });

  assert.equal(guided.controlMode, "guide");
  assert.equal(guided.overlay?.targetId, "approve");
  assert.equal(guided.overlay?.badge, "AI-E • Clicking Approve");
  assert.equal(guided.overlay?.ripple, true);
  assert.equal(guided.captures[0]?.status, "pending");

  guided = studioReducer(guided, { type: "tickAgent" });
  assert.equal(guided.overlay?.targetId, "revise");
  assert.equal(guided.overlay?.badge, "AI-E • Opening Revise");
  assert.equal(guided.captures[0]?.status, "pending");

  guided = studioReducer(guided, { type: "tickAgent" });
  assert.equal(guided.overlay?.badge, "AI-E • Typing…");
  assert.equal(guided.overlay?.targetId, "composer");

  const returned = studioReducer(guided, { type: "takeBackControl" });
  assert.equal(returned.controlMode, "user");
  assert.equal(returned.overlay, null);
  assert.equal(returned.workspaceId, "watch");
  assert.deepEqual(
    GUIDE_SCRIPT.map((step) => step.effect),
    ["none", "none", "none"],
  );
});

test("Take Over shows the approve highlight, then commits on the next beat", () => {
  const start = createInitialState();
  const armed = studioReducer(start, { type: "startTakeover" });
  assert.equal(armed.controlMode, "takeover");
  assert.equal(armed.overlay?.badge, "AI-E • Clicking Approve");
  assert.equal(armed.captures[0]?.status, "pending");

  const clicked = studioReducer(armed, { type: "tickAgent" });
  assert.equal(clicked.captures[0]?.status, "approved");
  assert.equal(clicked.overlay?.badge, "AI-E • Typing…");
  assert.equal(clicked.overlay?.targetId, "composer");

  const noted = studioReducer(clicked, { type: "tickAgent" });
  assert.match(noted.threads.coordinator.at(-1)?.text ?? "", /Take Over logged the review/);
  assert.equal(noted.overlay?.targetId, "composer");
  assert.equal(TAKEOVER_SCRIPT[0]?.effect, "approve");
  assert.equal(TAKEOVER_SCRIPT[1]?.effect, "note");

  const stopped = studioReducer(armed, { type: "takeBackControl" });
  assert.equal(stopped.controlMode, "user");
  assert.equal(stopped.overlay, null);
  assert.equal(stopped.captures[0]?.status, "pending");
});

test("Background mode keeps the activity pill and hides the driving overlay", () => {
  const start = createInitialState();
  const guided = studioReducer(start, { type: "startGuide" });
  const background = studioReducer(guided, { type: "startBackground" });

  assert.equal(background.controlMode, "background");
  assert.equal(background.overlay, null);
  assert.equal(background.backgroundFocused, true);
  assert.equal(background.backgroundLabel, "Rendering episode captions...");
  assert.match(background.threads.coordinator.at(-1)?.text ?? "", /Background mode leaves the workspace/);
  assert.equal(background.workspaceId, "watch");

  const again = studioReducer(background, { type: "startBackground" });
  assert.equal(again.threads.coordinator.length, background.threads.coordinator.length);

  const collapsed = studioReducer(background, { type: "setDockCollapsed", collapsed: true });
  const focused = studioReducer(collapsed, { type: "focusBackground" });
  assert.equal(focused.dockCollapsed, false);
  assert.equal(focused.backgroundFocused, true);
  assert.equal(focused.overlay, null);
});

test("local replies stay on the planner and attachment names drop directory prefixes", () => {
  const plan = localBotReply("coordinator", "Plan a Unity third-person controller for a PC prototype");
  assert.match(plan, /Executed engine work: no/);
  assert.match(plan, /local fallback planner/i);

  const image = { name: "shot.png", size: 1200, type: "image/png" };
  assert.equal(validateAttachment(image), null);
  assert.match(validateAttachment({ name: "notes.txt", size: 10, type: "text/plain" }) ?? "", /image/i);
  assert.equal(attachmentLabel(["shots", "frame.png"].join("/")), "frame.png");
});

test("game mode pauses queued studio jobs and resumes them in AI mode", () => {
  const start = createInitialState();
  const paused = studioReducer(start, { type: "setPerformanceMode", mode: "game" });

  assert.equal(paused.performanceMode, "game");
  assert.equal(paused.backgroundLabel, GAME_MODE_LABEL);
  assert.equal(paused.jobs.filter((job) => job.status === "queued").length, 0);
  assert.equal(paused.jobs.filter((job) => job.status === "paused").length, 2);
  assert.equal(paused.jobs.filter((job) => job.status === "completed").length, 2);
  assert.equal(paused.timeline.filter((bar) => bar.status === "paused").length, 3);

  const resumed = studioReducer(paused, { type: "setPerformanceMode", mode: "ai" });
  assert.equal(resumed.backgroundLabel, "Rendering episode captions...");
  assert.equal(resumed.jobs.filter((job) => job.status === "queued").length, 2);
  assert.equal(resumed.jobs.filter((job) => job.status === "paused").length, 0);
  assert.equal(resumed.jobs.filter((job) => job.status === "rendering").length, 0);
});

test("enqueue and focus job keep the bot and open the matching capture", () => {
  const start = createInitialState();
  const queued = studioReducer(start, { type: "enqueueKind", kindLabel: "Video Render" });
  assert.equal(queued.jobs.length, 5);
  assert.equal(queued.jobs.at(-1)?.status, "queued");
  assert.equal(queued.botId, "coordinator");

  const focused = studioReducer(queued, { type: "focusJob", jobId: "job-0018" });
  assert.equal(focused.workspaceId, "watch");
  assert.equal(focused.activeCaptureId, "cap-0018");
  assert.equal(focused.botId, "coordinator");
});

test("mobile drawers toggle, close on workspace or bot selection, and keep the synced thread", () => {
  const start = createInitialState();
  assert.equal(start.mobileSheet, "closed");

  const nav = studioReducer(start, { type: "toggleMobileSheet", sheet: "nav" });
  assert.equal(nav.mobileSheet, "nav");
  assert.equal(nav.workspaceId, "watch");
  assert.equal(nav.botId, "coordinator");

  const chatInstead = studioReducer(nav, { type: "toggleMobileSheet", sheet: "chat" });
  assert.equal(chatInstead.mobileSheet, "chat");
  assert.equal(chatInstead.dockCollapsed, false);
  assert.equal(chatInstead.threads.coordinator.length, start.threads.coordinator.length);

  const closed = studioReducer(chatInstead, { type: "toggleMobileSheet", sheet: "chat" });
  assert.equal(closed.mobileSheet, "closed");
  assert.equal(closed.workspaceId, "watch");
  assert.equal(closed.botId, "coordinator");

  const pipeline = studioReducer(studioReducer(closed, { type: "openMobileSheet", sheet: "nav" }), {
    type: "selectWorkspace",
    workspaceId: "pipeline",
  });
  assert.equal(pipeline.mobileSheet, "closed");
  assert.equal(pipeline.workspaceId, "pipeline");
  assert.equal(pipeline.botId, "coordinator");
  assert.equal(pipeline.threads.coordinator.length, start.threads.coordinator.length);

  const music = studioReducer(studioReducer(pipeline, { type: "openMobileSheet", sheet: "nav" }), {
    type: "selectBot",
    botId: "music",
  });
  assert.equal(music.mobileSheet, "closed");
  assert.equal(music.workspaceId, "pipeline");
  assert.equal(music.botId, "music");
  assert.equal(music.dockCollapsed, false);
  assert.equal(music.threads.music.length, start.threads.music.length);
  assert.equal(music.threads.coordinator.length, start.threads.coordinator.length);

  const collapsed = studioReducer(music, { type: "setDockCollapsed", collapsed: true });
  assert.equal(collapsed.mobileSheet, "closed");
  const chat = studioReducer(collapsed, { type: "toggleMobileSheet", sheet: "chat" });
  assert.equal(chat.mobileSheet, "chat");
  assert.equal(chat.dockCollapsed, false);
  assert.equal(chat.workspaceId, "pipeline");
  assert.equal(chat.botId, "music");
  assert.equal(chat.threads.music.length, start.threads.music.length);
});
