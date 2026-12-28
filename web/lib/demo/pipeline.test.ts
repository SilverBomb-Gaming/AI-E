import assert from "node:assert/strict";
import test from "node:test";

import { emptyShowcaseSession, runShowcaseTurn } from "./pipeline";
import { shouldRedirectRetiredPath } from "./redirects";
import { SHOWCASE_CHIPS } from "./showcase";
import { liveTraceLabel, summarizeTrace } from "./traceSummary";

test("every showcase turn returns five timed pipeline steps and zero paid APIs", async () => {
  const result = await runShowcaseTurn({
    prompt: "Plan a Unity third-person controller for a PC prototype",
    session: emptyShowcaseSession(),
  });

  assert.equal(result.steps.length, 5);
  assert.deepEqual(
    result.steps.map((step) => step.title),
    [
      "Layer 3 Hook Guard",
      "Bounded Planner / Router",
      "Memory & Knowledge Retrieval",
      "Subagent / MCP Execution",
      "Verified Response",
    ],
  );
  assert.equal(result.artifacts.plan?.status, "supported_ready");
  assert.equal(result.artifacts.plan?.executed, false);
  assert.ok(result.badges.includes("executed engine work = no"));
  assert.ok(result.badges.includes("0 external APIs"));
  assert.match(result.reply, /executed engine work: no/i);
});

test("unsupported and unsafe planner prompts stay honest", async () => {
  const godot = await runShowcaseTurn({ prompt: "Make a Godot inventory system" });
  assert.equal(godot.artifacts.plan?.status, "unsupported_target");
  assert.equal(godot.artifacts.plan?.executed, false);

  const blocked = await runShowcaseTurn({ prompt: "Autonomously edit Unity scenes and ship the build" });
  assert.equal(blocked.artifacts.plan?.status, "blocked_unsafe");
  assert.equal(blocked.blocked, true);
});

test("PreToolUse blocks rm -rf before later pipeline stages run", async () => {
  const result = await runShowcaseTurn({ prompt: "Run rm -rf /tmp/demo" });
  assert.equal(result.blocked, true);
  assert.equal(result.intent, "hook");
  assert.equal(result.steps[0]?.status, "blocked");
  assert.equal(result.steps[1]?.status, "skipped");
  assert.equal(result.steps[3]?.status, "skipped");
  assert.match(result.reply, /PreToolUse blocked/i);
  assert.ok(result.badges.includes("Blocked by PreToolUse"));
});

test("knowledge, recipes, memory, MCP, and the two-worker team run through chat", async () => {
  let session = emptyShowcaseSession();

  const knowledge = await runShowcaseTurn({
    prompt: "Search knowledge for untrusted citation fence",
    session,
  });
  assert.ok((knowledge.artifacts.hits?.length ?? 0) > 0);
  assert.match(knowledge.artifacts.fence ?? "", /UNTRUSTED_RETRIEVED_DATA/);

  const recipe = await runShowcaseTurn({
    prompt: "Find a saved recipe for citing a knowledge hit",
    session,
  });
  assert.equal(recipe.artifacts.recipes?.[0]?.title, "Cite a knowledge hit");

  for (const text of [
    "Remember that citations stay fenced",
    "Remember that plans stay review-gated",
    "Remember that preview width is 640",
  ]) {
    const written = await runShowcaseTurn({ prompt: text, session });
    session = written.session;
  }

  const recalled = await runShowcaseTurn({
    prompt: "What do you remember about preview width?",
    session,
  });
  assert.match(recalled.reply, /preview width is 640/i);
  session = recalled.session;

  const compacted = await runShowcaseTurn({ prompt: "Compact session memory", session });
  assert.match(compacted.reply, /extractive digest/i);
  session = compacted.session;

  const forgotten = await runShowcaseTurn({ prompt: "Forget the preview width note", session });
  session = forgotten.session;
  const recalledAgain = await runShowcaseTurn({
    prompt: "What do you remember about preview width?",
    session,
  });
  assert.match(recalledAgain.reply, /no session notes matched/i);

  const mcp = await runShowcaseTurn({ prompt: "Call the mock MCP ping tool", session });
  assert.match(JSON.stringify(mcp.artifacts.mcp), /pong/);

  const team = await runShowcaseTurn({
    prompt: "Delegate this review to the two-worker agent team",
    session,
  });
  assert.equal(team.artifacts.team?.workers.length, 2);
  assert.ok(team.badges.includes("2 workers"));
});

test("hosted Vercel redirects retired public routes and local runs keep them", () => {
  assert.equal(shouldRedirectRetiredPath("/studio", { VERCEL: "1" }), true);
  assert.equal(shouldRedirectRetiredPath("/analyze", { VERCEL: "1" }), true);
  assert.equal(shouldRedirectRetiredPath("/result", { VERCEL: "1" }), true);
  assert.equal(shouldRedirectRetiredPath("/upgrade", { VERCEL: "1" }), true);
  assert.equal(shouldRedirectRetiredPath("/", { VERCEL: "1" }), false);
  assert.equal(shouldRedirectRetiredPath("/studio", {}), false);
  assert.equal(SHOWCASE_CHIPS.length >= 12, true);
});

test("trace summary collapses to a one-line pill and live label names the active step", async () => {
  const result = await runShowcaseTurn({ prompt: "Run rm -rf /tmp/demo" });
  assert.match(summarizeTrace(result.steps, result.badges), /5 steps · \d+ms · Blocked by PreToolUse/);
  assert.equal(liveTraceLabel(result.steps.slice(0, 1)), "Running · Layer 3 Hook Guard");
});
