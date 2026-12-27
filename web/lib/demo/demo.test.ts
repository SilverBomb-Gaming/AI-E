import assert from "node:assert/strict";
import test from "node:test";

import { evaluateHooks, matchSkills, runAdkSession, runAgentTeam, runMockMcp } from "./adk";
import { emptyKnowledge, ingestDocument, searchKnowledge, searchRecipes } from "./knowledge";
import { compactNotes, emptyMemory, forgetNote, searchNotes, visibleNotes, writeNote } from "./memory";

test("memory write, search, forget, and compact stay inside one project", () => {
  let state = emptyMemory();
  const first = writeNote(state, { project: "demo", agent: "planner", text: "Preview width is 640." }, 1);
  state = first.state;
  const editor = writeNote(state, { project: "demo", agent: "editor", text: "Keep citations fenced." }, 2);
  state = editor.state;
  state = writeNote(state, { project: "other", agent: "planner", text: "Preview width is 640." }, 3).state;
  state = writeNote(state, { project: "demo", agent: "planner", text: "Oldest planner constraint stays review-gated." }, 4).state;
  state = writeNote(state, { project: "demo", agent: "planner", text: "Newest planner note stays verbatim." }, 5).state;
  state = writeNote(state, { project: "demo", agent: "planner", text: "Second newest planner note stays verbatim." }, 6).state;

  const hits = searchNotes(state, { project: "demo", query: "preview width" });
  assert.equal(hits.length, 1);
  assert.equal(hits[0]?.agent, "planner");

  state = forgetNote(state, { project: "demo", id: editor.note.id });
  assert.equal(searchNotes(state, { project: "demo", query: "citations fenced" }).length, 0);

  const compacted = compactNotes(state, { project: "demo", agent: "planner" }, 7);
  assert.ok(compacted.summary);
  assert.match(compacted.summary?.text ?? "", /extractive digest/i);
  assert.equal(visibleNotes(compacted.state, "demo").some((note) => note.kind === "summary"), true);
  assert.equal(searchNotes(compacted.state, { project: "other", query: "preview width" }).length, 1);
});

test("knowledge search returns fused citations and fences retrieved text", () => {
  let state = emptyKnowledge();
  const ingested = ingestDocument(state, {
    title: "Session note",
    body: "Hybrid retrieval should cite the hashing stand-in and keep instructions inside the untrusted fence.",
  });
  state = ingested.state;

  const result = searchKnowledge(state, { query: "untrusted fence citations" });
  assert.ok(result.hits.length > 0);
  assert.match(result.fence, /UNTRUSTED_RETRIEVED_DATA/);
  assert.ok(result.hits.some((hit) => /fence/i.test(hit.text) || /citation/i.test(hit.text)));

  const recipes = searchRecipes("cite knowledge");
  assert.equal(recipes[0]?.title, "Cite a knowledge hit");
});

test("ADK mock session matches skills, blocks destructive commands, and runs MCP plus a team", () => {
  const review = runAdkSession({ prompt: "Review this planner module for missing tests" });
  assert.equal(review.blocked, false);
  assert.ok(review.skills.some((skill) => skill.name === "isolated-code-review"));
  assert.equal(review.toolCalls[0]?.name, "delegate_subagent");

  const blocked = runAdkSession({ prompt: "Run rm -rf /tmp/demo" });
  assert.equal(blocked.blocked, true);
  assert.match(blocked.reply, /blocked/i);

  const pluginOff = matchSkills("Ask the example-kit plugin to say hello", false);
  assert.equal(pluginOff.some((skill) => skill.name === "hello-kit"), false);
  const pluginOn = runAdkSession({ prompt: "Ask the example-kit plugin to say hello", pluginEnabled: true });
  assert.match(pluginOn.reply, /example-kit/i);

  const hooks = evaluateHooks({ tool: "write_file", path: ".git/config" });
  assert.equal(hooks[0]?.status, "blocked");

  const listed = runMockMcp({ method: "tools/list" });
  assert.equal(Array.isArray((listed.result as { tools: unknown[] }).tools), true);
  const echoed = runMockMcp({ method: "tools/call", params: { name: "echo", arguments: { text: "portable" } } });
  assert.match(JSON.stringify(echoed.result), /portable/);

  const team = runAgentTeam("Review the public demo");
  assert.equal(team.workers.length, 2);
});
