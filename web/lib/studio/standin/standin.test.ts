import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { GOLDEN_EXAMPLES } from "./golden";
import { STANDIN_LIB_SOURCE } from "./library";
import { buildStandinLaunch, resolveStandinOutput, standinJobDir } from "./launch";
import { generateStandin, type StandinResult } from "./pipeline";
import { readStandinRequest } from "./request";
import { STANDIN_DEFAULT_SEED, validateShotPlan, type ShotPlan } from "./schema";
import { callsFromPlan, callsMatch, emitScene, parseComposition } from "./script";
import type { ToolRunner } from "../tools/run";

const settings = { ollamaModel: "standin-test", ollamaBaseUrl: "http://127.0.0.1:9" };
const running = { available: true, detail: "Ollama · standin-test", models: ["standin-test"] };

test("golden prompts validate and compile to helper calls", () => {
  const kick = GOLDEN_EXAMPLES[0];
  const drop = GOLDEN_EXAMPLES[1];
  assert.equal(kick.prompt, "two characters kick a ball, camera orbits left");
  assert.equal(drop.prompt, "a crate drops onto the stage and the camera holds still");

  for (const example of GOLDEN_EXAMPLES) {
    const validated = validateShotPlan(example.plan);
    assert.equal(validated.ok, true, example.id);
    if (!validated.ok) return;
    const calls = callsFromPlan(validated.plan);
    const source = emitScene(calls);
    const parsed = parseComposition(source);
    assert.equal(parsed.ok, true, example.id);
    if (!parsed.ok) return;
    assert.equal(callsMatch(parsed.calls, calls), null);
    assert.match(source, /^import standin_lib as s\n/);
    assert.doesNotMatch(source, /\b(bpy|open|subprocess|socket|urllib)\b/);
  }

  const kickPlan = validateShotPlan(kick.plan);
  assert.equal(kickPlan.ok, true);
  if (!kickPlan.ok) return;
  assert.equal(kickPlan.plan.actors.filter((actor) => actor.kind === "character").length, 2);
  assert.equal(kickPlan.plan.actors.filter((actor) => actor.kind === "ball").length, 1);
  assert.equal(kickPlan.plan.camera.mode, "orbit");
  assert.ok(kickPlan.plan.camera.degrees < 0);

  const dropPlan = validateShotPlan(drop.plan);
  assert.equal(dropPlan.ok, true);
  if (!dropPlan.ok) return;
  assert.equal(dropPlan.plan.actors[0].kind, "box");
  assert.equal(dropPlan.plan.camera.mode, "static");
  assert.ok(dropPlan.plan.keys[0].position[2] > dropPlan.plan.keys[dropPlan.plan.keys.length - 1].position[2]);
});

test("shot plans reject unknown fields, bad ids, and missing actors", () => {
  const extra = structuredClone(GOLDEN_EXAMPLES[0].plan) as ShotPlan & { note?: string };
  extra.note = "nope";
  const rejected = validateShotPlan(extra);
  assert.equal(rejected.ok, false);
  if (rejected.ok) return;
  assert.match(rejected.errors.join(" "), /note/);

  const escaped = structuredClone(GOLDEN_EXAMPLES[1].plan);
  escaped.actors[0].id = "../secret";
  const badId = validateShotPlan(escaped);
  assert.equal(badId.ok, false);

  const missing = structuredClone(GOLDEN_EXAMPLES[1].plan);
  missing.keys[0].actor = "ghost";
  const badKey = validateShotPlan(missing);
  assert.equal(badKey.ok, false);
  if (badKey.ok) return;
  assert.match(badKey.errors.join(" "), /actor/);
});

test("script validation allows helper calls and blocks file or network access", () => {
  const blocked = [
    "import os\nimport standin_lib as s\ns.seed(1)\n",
    "import standin_lib as s\nopen('preview.mp4')\n",
    "import standin_lib as s\nimport bpy\n",
    "import standin_lib as s\ns.render('../../preview.mp4')\n",
    "import standin_lib as s\ns.render('C:/out.mp4')\n",
    "import standin_lib as s\ns.seed(1); import socket\n",
    "import standin_lib as s\ns.__import__('os')\n",
  ];
  for (const source of blocked) {
    const parsed = parseComposition(source);
    assert.equal(parsed.ok, false, source);
  }
  assert.doesNotMatch(STANDIN_LIB_SOURCE, /\b(urllib|socket|subprocess|requests|webbrowser)\b/);
  assert.doesNotMatch(STANDIN_LIB_SOURCE, /NVIDIA|GeForce|RTX|CUDA|OPTIX|HIP|ONEAPI|[A-Za-z]:\\/);
});

test("stand-in launch uses blender -b -P and pins cycles through the guard", () => {
  const dir = path.join(tmpdir(), "standin-launch");
  const script = path.join(dir, "scene.py");
  const launch = buildStandinLaunch({
    blender: path.join(dir, "blender"),
    scriptPath: script,
    outputDir: dir,
    cyclesDevice: "CPU",
    baseEnv: { PATH: "/usr/bin" },
  });
  assert.ok(!("error" in launch));
  if ("error" in launch) return;
  assert.deepEqual(launch.args, ["-b", "--factory-startup", "-P", script]);
  assert.equal(launch.env.PYTHONUTF8, "1");
  assert.equal(launch.env.AIE_STANDIN_CYCLES, "CPU");
  assert.equal(launch.env.AIE_STANDIN_DIR, dir);
  assert.equal(path.basename(launch.command), "blender");

  const helper = buildStandinLaunch({
    blender: path.join(dir, "find_blender.sh"),
    scriptPath: script,
    outputDir: dir,
    cyclesDevice: "GPU",
  });
  assert.ok("error" in helper);

  const outside = buildStandinLaunch({
    blender: path.join(dir, "blender"),
    scriptPath: path.join(dir, "other", "scene.py"),
    outputDir: dir,
    cyclesDevice: "CPU",
  });
  assert.ok("error" in outside);
});

test("stand-in output paths stay inside the job folder", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "standin-paths-"));
  const job = standinJobDir(dir, "job1");
  assert.equal(path.basename(job), "job1");
  assert.equal(resolveStandinOutput(dir, "job1", "preview.mp4"), path.join(job, "preview.mp4"));
  assert.equal(resolveStandinOutput(dir, "job1", "../preview.mp4"), null);
  assert.equal(resolveStandinOutput(dir, "../job", "preview.mp4"), null);
  assert.equal(resolveStandinOutput(dir, "job1", "notes.txt"), null);
  assert.throws(() => standinJobDir(dir, "../job"));
});

test("a prompt request keeps the default seed and rejects a path-like model", () => {
  const parsed = readStandinRequest({ prompt: "  a crate drops  " });
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(parsed.request.seed, STANDIN_DEFAULT_SEED);
  assert.equal(parsed.request.prompt, "a crate drops");
  assert.equal(readStandinRequest({ prompt: "" }).ok, false);
  assert.equal(readStandinRequest({ prompt: "hello", model: "../weights" }).ok, false);
});

test("ollama and blender failures degrade without launching a process", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "standin-missing-"));
  let launched = 0;
  const runner: ToolRunner = async () => {
    launched += 1;
    return { code: 0, stdout: "", stderr: "" };
  };
  const offline = await run(dir, { probe: async () => ({ available: false, detail: "down", models: [] }), runner });
  assert.equal(offline.degraded, true);
  assert.match(offline.summary, /Ollama is not running/);
  assert.equal(launched, 0);

  const noBlender = await run(dir, {
    resolveBlender: async () => null,
    runner,
    fetchImpl: chatFetch(() => JSON.stringify(GOLDEN_EXAMPLES[0].plan), () => emitScene(callsFromPlan(GOLDEN_EXAMPLES[0].plan))),
  });
  assert.equal(noBlender.degraded, true);
  assert.equal(noBlender.plan?.title, GOLDEN_EXAMPLES[0].plan.title);
  assert.match(noBlender.script ?? "", /import standin_lib as s/);
  assert.equal(launched, 0);
});

test("plan and script retries use the validator error, then render with a cpu blender command", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "standin-retry-"));
  const plan = GOLDEN_EXAMPLES[0].plan;
  const script = emitScene(callsFromPlan(plan));
  const bodies: string[] = [];
  let step = 0;
  const fetchImpl: typeof fetch = async (_url, init) => {
    const raw = String(init?.body ?? "");
    bodies.push(raw);
    step += 1;
    const content = step === 1 ? "not json" : step === 2 ? JSON.stringify(plan) : step === 3 ? "import os\n" : script;
    return Response.json({ message: { content } });
  };
  const seen: { args: string[]; env: Record<string, string | undefined>; cwd: string | null }[] = [];
  const runner: ToolRunner = async (command, args, _timeout, env, cwd) => {
    seen.push({ args, env, cwd });
    assert.equal(path.basename(command), "blender");
    if (cwd) await writeFile(path.join(cwd, "preview.mp4"), "mp4");
    return { code: 0, stdout: "rendered", stderr: "" };
  };
  const result = await run(dir, { fetchImpl, runner, resolveBlender: async () => path.join(dir, "blender"), jobId: "job1" });
  assert.equal(result.ok, true);
  assert.equal(result.attempts.plan, 2);
  assert.equal(result.attempts.script, 2);
  assert.equal(result.scriptSource, "model");
  assert.match(bodies[1], /Plan rejected: The reply was not a JSON object/);
  assert.match(bodies[3], /Script rejected:/);
  assert.equal(result.videoUrl, "/api/studio/stand-in/file?job=job1&name=preview.mp4");
  assert.deepEqual(seen[0].args.slice(0, 3), ["-b", "--factory-startup", "-P"]);
  assert.equal(seen[0].args[3], path.join(standinJobDir(dir, "job1"), "scene.py"));
  assert.equal(seen[0].env.AIE_STANDIN_CYCLES, "CPU");
  assert.equal(seen[0].env.PYTHONUTF8, "1");
  assert.equal(await readFile(path.join(standinJobDir(dir, "job1"), "standin_lib.py"), "utf8"), STANDIN_LIB_SOURCE);
  assert.equal(await readFile(path.join(standinJobDir(dir, "job1"), "scene.py"), "utf8"), result.script);
});

test("a script that never matches is compiled from the plan", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "standin-compile-"));
  const plan = GOLDEN_EXAMPLES[1].plan;
  const fetchImpl = chatFetch(() => JSON.stringify(plan), () => "print('no')\n");
  const result = await run(dir, { fetchImpl, demo: true, jobId: "crate1" });
  assert.equal(result.simulated, true);
  assert.equal(result.scriptSource, "compiled-from-plan");
  assert.match(result.summary, /compiled into the helper calls/);
  assert.doesNotMatch(result.script ?? "", /print/);
  const parsed = parseComposition(result.script ?? "");
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(callsMatch(parsed.calls, callsFromPlan(plan)), null);
});

test("cycles uses the gpu only when the guard admits it and a busy guard does not start", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "standin-gpu-"));
  const plan = structuredClone(GOLDEN_EXAMPLES[0].plan);
  plan.engine = "cycles";
  const fetchImpl = chatFetch(() => JSON.stringify(plan), () => emitScene(callsFromPlan(plan)));
  const admitted: string[] = [];
  const runner: ToolRunner = async (_command, _args, _timeout, env, cwd) => {
    admitted.push(String(env.AIE_STANDIN_CYCLES));
    if (cwd) await writeFile(path.join(cwd, "preview.mp4"), "mp4");
    return { code: 0, stdout: "", stderr: "" };
  };
  const gpu = await run(dir, {
    fetchImpl,
    runner,
    resolveBlender: async () => path.join(dir, "blender"),
    cyclesDevice: "GPU",
    gpuGuardUrl: "http://127.0.0.1:9/health",
    guard: "ready",
    jobId: "gpu1",
  });
  assert.equal(gpu.ok, true);
  assert.deepEqual(admitted, ["GPU"]);
  assert.equal(gpu.cycles.device, "GPU");

  let blocked = 0;
  const busy = await run(dir, {
    fetchImpl,
    runner: async () => {
      blocked += 1;
      return { code: 0, stdout: "", stderr: "" };
    },
    resolveBlender: async () => path.join(dir, "blender"),
    cyclesDevice: "GPU",
    gpuGuardUrl: "http://127.0.0.1:9/health",
    guard: "busy",
    jobId: "busy1",
  });
  assert.equal(blocked, 0);
  assert.equal(busy.degraded, true);
  assert.match(busy.summary, /GPU guard is busy/);
  assert.ok(busy.plan);

  const noGuard = await run(dir, {
    fetchImpl,
    runner,
    resolveBlender: async () => path.join(dir, "blender"),
    cyclesDevice: "GPU",
    gpuGuardUrl: "",
    guard: "ready",
    jobId: "cpu1",
  });
  assert.equal(noGuard.cycles.device, "CPU");
  assert.match(noGuard.cycles.reason, /CPU/);
});

test("studio model selection prefers the request, then AIE_STANDIN_MODEL, then the studio model", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "standin-model-"));
  const plan = GOLDEN_EXAMPLES[1].plan;
  const names: string[] = [];
  const fetchImpl: typeof fetch = async (_url, init) => {
    const body = JSON.parse(String(init?.body ?? "")) as { model?: string; messages?: { content?: string }[] };
    names.push(body.model ?? "");
    const system = body.messages?.[0]?.content ?? "";
    const content = system.includes("JSON shot plan") ? JSON.stringify(plan) : emitScene(callsFromPlan(plan));
    return Response.json({ message: { content } });
  };
  const requested = await run(dir, { fetchImpl, model: "request-model", demo: true, env: { AIE_STANDIN_MODEL: "env-model" } });
  assert.equal(requested.model, "request-model");
  const fromEnv = await run(dir, { fetchImpl, demo: true, env: { AIE_STANDIN_MODEL: "env-model" } });
  assert.equal(fromEnv.model, "env-model");
  const fromStudio = await run(dir, { fetchImpl, demo: true });
  assert.equal(fromStudio.model, "standin-test");
  assert.deepEqual(names.filter((_name, index) => index % 2 === 0), ["request-model", "env-model", "standin-test"]);
});

function chatFetch(planBody: () => string, scriptBody: () => string): typeof fetch {
  return async (_url, init) => {
    const body = JSON.parse(String(init?.body ?? "")) as { messages?: { content?: string }[] };
    const system = body.messages?.[0]?.content ?? "";
    const content = system.includes("JSON shot plan") ? planBody() : scriptBody();
    return Response.json({ message: { content } });
  };
}

function run(dataDir: string, extra: Partial<Parameters<typeof generateStandin>[0]>): Promise<StandinResult> {
  return generateStandin({
    dataDir,
    prompt: GOLDEN_EXAMPLES[0].prompt,
    seed: STANDIN_DEFAULT_SEED,
    settings,
    probe: async () => running,
    demo: extra.demo ?? false,
    resolveBlender: extra.resolveBlender ?? (async () => null),
    ...extra,
  });
}
