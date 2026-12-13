import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { GET as toolsGet, POST as toolsPost } from "../../../app/api/studio/tools/route";
import { withStudioDataDir } from "../data-dir";
import { musicWorker } from "../workers/music";
import { threeDWorker } from "../workers/threed";
import type { WorkerContext } from "../workers/types";
import { videoWorker } from "../workers/video";
import { applyToolEnv, loadToolConfig, saveToolConfig } from "./config";
import { locateTools, type LocatedTools } from "./detect";
import { admitCyclesDevice } from "./gpu";
import { executeToolAction, executeToolHealth, type ToolRunner } from "./run";
import { planHealth, planStitch, planToolAction, reportTools, TOOL_CATALOG } from "./registry";
import { EMPTY_TOOL_CONFIG, type EnvMap, type ToolConfig } from "./types";

const noopFind = async () => null;

async function tempDir(t: { after: (fn: () => unknown) => void }, prefix: string): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), prefix));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

async function writeTree(root: string, files: Record<string, string>): Promise<void> {
  for (const [rel, body] of Object.entries(files)) {
    const full = path.join(root, rel);
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, body);
  }
}

function located(partial: Partial<LocatedTools> = {}): LocatedTools {
  return {
    blender: null,
    ffmpeg: null,
    node: null,
    python: null,
    blenderSkills: null,
    blenderAgentSkills: null,
    sfx: null,
    sloptrim: null,
    explainer: null,
    sculta: null,
    openFactory: null,
    ...partial,
  };
}

function config(partial: Partial<ToolConfig> = {}): ToolConfig {
  return { ...EMPTY_TOOL_CONFIG, ...partial };
}

test("tool catalog records licenses and keeps GPL external", () => {
  assert.equal(TOOL_CATALOG.length, 7);
  const sculta = TOOL_CATALOG.find((entry) => entry.id === "sculta");
  const factory = TOOL_CATALOG.find((entry) => entry.id === "open-factory-spec");
  assert.equal(sculta?.license, "GPL-3.0-or-later");
  assert.equal(sculta?.distribution, "external-process");
  assert.equal(factory?.distribution, "reference-only");
  assert.equal(factory?.invocation, "not executed");
  const missing = reportTools(located());
  assert.equal(missing.length, 7);
  assert.equal(missing.every((tool) => tool.available === false), true);
  assert.equal(/E:\\|SBG_PC|RTX 3090/.test(JSON.stringify(missing)), false);
});

test("env paths override the config file and unknown cycles values stay on CPU", async (t) => {
  const dir = await tempDir(t, "aie-tool-config-");
  await saveToolConfig(dir, {
    blenderSkills: path.join(dir, "from-file"),
    cyclesDevice: "GPU",
    explainerVoice: true,
    ignored: "nope",
  });
  const fromFile = await loadToolConfig(dir, {});
  assert.equal(fromFile.blenderSkills, path.join(dir, "from-file"));
  assert.equal(fromFile.cyclesDevice, "GPU");
  assert.equal(fromFile.explainerVoice, true);

  const overridden = applyToolEnv(fromFile, {
    AIE_BLENDER_SKILLS: path.join(dir, "from-env"),
    AIE_CYCLES_DEVICE: "cuda",
    AIE_EXPLAINER_VOICE: "0",
    AIE_SFX_SKILL: "",
  });
  assert.equal(overridden.blenderSkills, path.join(dir, "from-env"));
  assert.equal(overridden.cyclesDevice, "CPU");
  assert.equal(overridden.explainerVoice, false);
  assert.equal(overridden.sfxSkill, "");

  await writeFile(path.join(dir, "studio-tools.json"), "{not json", "utf8");
  const fallback = await loadToolConfig(dir, {});
  assert.equal(fallback.blenderSkills, "");
  assert.equal(fallback.cyclesDevice, "CPU");
});

test("auto-detects tool roots and skips gallery and render-video.mjs", async (t) => {
  const home = await tempDir(t, "aie-tool-home-");
  const root = path.join(home, "AI-E-Tools");
  await writeTree(root, {
    "repos/blender-skills-headless/skills/demo/SKILL.md": "# demo\n",
    "repos/blender-skills-headless/find_blender.sh": "#!/bin/sh\n",
    "repos/blender-skills-headless/stitch.sh": "#!/bin/sh\n",
    "repos/blender-agent-skills/installed-skills/gallery/scene_audit.py": "print('gallery')\n",
    "repos/blender-agent-skills/installed-skills/gallery/art/SKILL.md": "# art\n",
    "repos/blender-agent-skills/installed-skills/3d-modeling/SKILL.md": "# model\n",
    "repos/blender-agent-skills/installed-skills/3d-modeling/scripts/scene_audit.py": "import bpy\n",
    "repos/sfx-skill/skills/sound-effects/scripts/sfx.py": "print('sfx')\n",
    "repos/sfx-skill/.venv/bin/python": "#!/bin/sh\n",
    "repos/sloptrim/scripts/detect.py": "print('detect')\n",
    "repos/explainer-video/core/render/render-video.mjs": "export {}\n",
    "repos/sculta/node_modules/sculta-3d/bin/sculta.mjs": "#!/usr/bin/env node\n",
    "repos/open-factory-spec/docs/workers.md": "# workers\n",
  });

  const hiddenExplainer = await locateTools({
    home,
    env: {},
    config: EMPTY_TOOL_CONFIG,
    findOnPath: noopFind,
  });
  assert.equal(hiddenExplainer.explainer, null);
  assert.equal(hiddenExplainer.blenderSkills?.skillCount, 1);
  assert.ok(hiddenExplainer.blenderAgentSkills?.sceneAudit?.includes(`${path.sep}3d-modeling${path.sep}`));
  assert.equal(hiddenExplainer.blenderAgentSkills?.sceneAudit?.includes(`${path.sep}gallery${path.sep}`), false);
  assert.equal(hiddenExplainer.blenderAgentSkills?.skillCount, 1);
  assert.ok(hiddenExplainer.sfx?.script.endsWith(`${path.sep}sfx.py`));
  assert.ok(hiddenExplainer.sfx?.python?.endsWith(`${path.sep}python`));
  assert.ok(hiddenExplainer.sloptrim?.script.endsWith(`${path.sep}detect.py`));
  assert.ok(hiddenExplainer.sculta?.bin.endsWith(`${path.sep}sculta.mjs`));
  assert.ok(hiddenExplainer.openFactory);

  await writeTree(root, { "repos/explainer-video/bin/cli.mjs": "console.log('cli')\n" });
  const explicit = path.join(home, "custom-skills");
  await writeTree(explicit, { "props/SKILL.md": "# props\n" });
  const found = await locateTools({
    home,
    env: { AIE_TOOLS_ROOT: root },
    config: config({ blenderSkills: explicit, node: path.join(root, "node-bin") }),
    findOnPath: noopFind,
  });
  await writeFile(path.join(root, "node-bin"), "node");
  const withNode = await locateTools({
    home,
    env: {},
    config: config({ blenderSkills: explicit, node: path.join(root, "node-bin") }),
    findOnPath: noopFind,
  });
  assert.equal(found.blenderSkills?.root, explicit);
  assert.equal(withNode.explainer?.cli.endsWith(`${path.sep}cli.mjs`), true);
  assert.equal(withNode.explainer?.cli.includes("render-video.mjs"), false);
  assert.equal(withNode.node, path.join(root, "node-bin"));
});

test("adapter commands pin Cycles, skip voice, and keep Sculta external", async (t) => {
  const dir = await tempDir(t, "aie-tool-plan-");
  const script = path.join(dir, "shot.py");
  const blend = path.join(dir, "room.blend");
  const project = path.join(dir, "project.json");
  const prop = path.join(dir, "crate.sculta");
  await writeFile(script, "import bpy\n");
  const blender = path.join(dir, "blender");
  const node = path.join(dir, "node");
  const python = path.join(dir, "python");
  const tools = located({
    blender,
    ffmpeg: path.join(dir, "ffmpeg"),
    node,
    python,
    blenderSkills: { root: path.join(dir, "skills"), skillCount: 2 },
    blenderAgentSkills: { root: path.join(dir, "agent"), skillCount: 8, sceneAudit: path.join(dir, "agent", "scene_audit.py") },
    sfx: { root: path.join(dir, "sfx"), script: path.join(dir, "sfx", "sfx.py"), python },
    sloptrim: { root: path.join(dir, "slop"), script: path.join(dir, "slop", "detect.py"), python },
    explainer: { root: path.join(dir, "explainer"), cli: path.join(dir, "explainer", "bin", "cli.mjs"), node },
    sculta: { prefix: path.join(dir, "sculta"), bin: path.join(dir, "sculta", "node_modules", "sculta-3d", "bin", "sculta.mjs"), node },
  });

  const cpu = planToolAction(dir, config(), tools, admitCyclesDevice("GPU", "", "ready"), {
    toolId: "blender-skills-headless",
    scriptPath: script,
  });
  assert.equal(cpu.ok, true);
  if (!cpu.ok) return;
  assert.deepEqual(cpu.args.slice(0, 2), ["-b", "-P"]);
  assert.equal(cpu.args.some((arg) => arg.includes("find_blender")), false);
  assert.match(cpu.wrapperSource ?? "", /CYCLES/);
  assert.match(cpu.wrapperSource ?? "", /NONE/);
  assert.equal(cpu.wrapperSource?.includes("CUDA"), false);
  assert.equal(cpu.env.PYTHONUTF8, "1");
  assert.match(cpu.detail, /stays on CPU/);

  const gpu = planToolAction(dir, config({ cyclesDevice: "GPU" }), tools, admitCyclesDevice("GPU", "http://127.0.0.1:9/health", "ready"), {
    toolId: "blender-skills-headless",
    scriptPath: script,
  });
  assert.equal(gpu.ok, true);
  if (gpu.ok) {
    assert.match(gpu.wrapperSource ?? "", /"GPU"/);
    assert.equal(gpu.wrapperSource?.includes("CUDA"), false);
    assert.equal(gpu.wrapperSource?.includes("OPTIX"), false);
  }

  const busy = admitCyclesDevice("GPU", "http://127.0.0.1:9/health", "busy");
  assert.equal(busy.device, "CPU");
  assert.equal(admitCyclesDevice("CPU", "http://127.0.0.1:9/health", "ready").device, "CPU");

  const audit = planToolAction(dir, config(), tools, admitCyclesDevice("CPU", "", "ready"), {
    toolId: "blender-agent-skills",
    blendPath: blend,
  });
  assert.equal(audit.ok, true);
  if (audit.ok) {
    assert.ok(audit.args.includes("-b"));
    assert.ok(audit.args.includes("-P"));
    assert.ok(audit.args.includes(blend));
    assert.match(audit.wrapperSource ?? "", /scene_audit\.py/);
    assert.equal(audit.env.PYTHONUTF8, "1");
  }

  const sfx = planToolAction(dir, config(), tools, admitCyclesDevice("CPU", "", "ready"), {
    toolId: "sfx-skill",
    mode: "render",
    projectPath: project,
  });
  assert.equal(sfx.ok, true);
  if (sfx.ok) {
    assert.deepEqual(sfx.args.slice(1, 3), ["render", project]);
    assert.ok(sfx.args.includes("--output"));
    assert.equal(sfx.command, python);
    assert.equal(sfx.env.PYTHONUTF8, "1");
  }
  const doctor = planHealth(dir, config(), tools, "sfx-skill");
  assert.equal(doctor.ok, true);
  if (doctor.ok) assert.deepEqual(doctor.args.slice(-1), ["doctor"]);

  const quiet = planToolAction(dir, config(), tools, admitCyclesDevice("CPU", "", "ready"), {
    toolId: "explainer-video",
    template: "title-card",
    durationSec: 8,
    fps: 30,
  });
  assert.equal(quiet.ok, true);
  if (quiet.ok) {
    assert.equal(quiet.command, node);
    assert.equal(quiet.args[1], "render");
    assert.equal(quiet.args[2], "title-card");
    assert.ok(quiet.args.includes("--duration"));
    assert.ok(quiet.args.includes("--fps"));
    assert.ok(quiet.args.includes("--out"));
    assert.equal(quiet.args.includes("--voice"), false);
    assert.equal(quiet.args.some((arg) => arg.includes("render-video.mjs")), false);
  }
  const voiced = planToolAction(dir, config({ explainerVoice: true }), tools, admitCyclesDevice("CPU", "", "ready"), {
    toolId: "explainer-video",
    template: "title-card",
    durationSec: 8,
    fps: 30,
  });
  assert.equal(voiced.ok, true);
  if (voiced.ok) assert.equal(voiced.args.at(-1), "--voice");
  const badTemplate = planToolAction(dir, config(), tools, admitCyclesDevice("CPU", "", "ready"), {
    toolId: "explainer-video",
    template: "--voice",
    durationSec: 8,
    fps: 30,
  });
  assert.equal(badTemplate.ok, false);

  const propPlan = planToolAction(dir, config(), tools, admitCyclesDevice("CPU", "", "ready"), {
    toolId: "sculta",
    scriptPath: prop,
  });
  assert.equal(propPlan.ok, true);
  if (propPlan.ok) {
    assert.equal(propPlan.command, node);
    assert.equal(propPlan.args[1], "eval");
    assert.ok(propPlan.args.includes("--strict"));
    assert.equal(propPlan.args.includes("--no-strict"), false);
    assert.equal(propPlan.args.at(-1), prop);
    assert.ok(String(propPlan.args[0]).endsWith("sculta.mjs"));
  }
  const banned = planToolAction(dir, config(), tools, admitCyclesDevice("CPU", "", "ready"), {
    toolId: "sculta",
    scriptPath: tools.sculta?.bin ?? "",
  });
  assert.equal(banned.ok, false);

  const reference = planToolAction(dir, config(), tools, admitCyclesDevice("CPU", "", "ready"), { toolId: "open-factory-spec" });
  assert.equal(reference.ok, false);
  if (!reference.ok) assert.match(reference.detail, /does not execute/);

  const stitch = planStitch(tools, "frames/%04d.png", 24, path.join(dir, "shot.mp4"));
  assert.equal(stitch.ok, true);
  if (stitch.ok) {
    assert.equal(stitch.command.endsWith("ffmpeg"), true);
    assert.equal(stitch.args.includes("stitch.sh"), false);
  }
  const bashStitch = planStitch(located({ ffmpeg: path.join(dir, "stitch.sh") }), "frames/%04d.png", 24, path.join(dir, "shot.mp4"));
  assert.equal(bashStitch.ok, false);

  const shellBlender = planToolAction(
    dir,
    config(),
    located({ ...tools, blender: path.join(dir, "find_blender.sh") }),
    admitCyclesDevice("CPU", "", "ready"),
    { toolId: "blender-skills-headless", scriptPath: script },
  );
  assert.equal(shellBlender.ok, false);
});

test("execution uses the planned command and does not spawn when the tool or GPU guard is unavailable", async (t) => {
  const dir = await tempDir(t, "aie-tool-run-");
  const script = path.join(dir, "shot.py");
  await writeFile(script, "import bpy\n");
  const calls: { command: string; args: string[]; env: EnvMap }[] = [];
  const runner: ToolRunner = async (command, args, _timeout, env) => {
    calls.push({ command, args, env });
    return { code: 0, stdout: "{\"_metrics\":{\"ai_tell_score\":45,\"ai_tell_band\":\"mixed\"}}\n", stderr: "" };
  };
  const tools = located({
    blender: path.join(dir, "blender"),
    blenderSkills: { root: path.join(dir, "skills"), skillCount: 1 },
    sloptrim: { root: path.join(dir, "slop"), script: path.join(dir, "slop", "detect.py"), python: path.join(dir, "python") },
  });

  const missing = await executeToolAction({
    dataDir: dir,
    request: { toolId: "explainer-video", template: "title-card", durationSec: 4, fps: 24 },
    config: EMPTY_TOOL_CONFIG,
    located: located(),
    guard: "ready",
    runner,
  });
  assert.equal(missing.ok, false);
  assert.match(missing.summary, /not installed/);
  assert.equal(calls.length, 0);

  const busy = await executeToolAction({
    dataDir: dir,
    request: { toolId: "blender-skills-headless", scriptPath: script },
    config: EMPTY_TOOL_CONFIG,
    located: tools,
    guard: "busy",
    gpuGuardUrl: "http://127.0.0.1:9/health",
    runner,
  });
  assert.equal(busy.ok, false);
  assert.match(busy.summary, /GPU guard is busy/);
  assert.equal(calls.length, 0);

  const rendered = await executeToolAction({
    dataDir: dir,
    request: { toolId: "blender-skills-headless", scriptPath: script },
    config: config({ cyclesDevice: "GPU" }),
    located: tools,
    guard: "ready",
    gpuGuardUrl: "",
    runner,
  });
  assert.equal(rendered.ok, true);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0]?.args.slice(0, 2), ["-b", "-P"]);
  assert.equal(calls[0]?.env.PYTHONUTF8, "1");
  const wrapper = await readFile(calls[0]?.args[2] ?? "", "utf8");
  assert.match(wrapper, /"CPU"/);
  assert.doesNotMatch(wrapper, /CUDA|OPTIX|HIP|METAL|ONEAPI/);

  calls.length = 0;
  const copy = await executeToolAction({
    dataDir: dir,
    request: { toolId: "sloptrim", text: "It is important to note that the level is ready." },
    config: EMPTY_TOOL_CONFIG,
    located: tools,
    guard: "ready",
    runner,
  });
  assert.equal(copy.ok, true);
  assert.match(copy.summary, /45/);
  assert.match(copy.summary, /mixed/);
  assert.equal(calls[0]?.args[1]?.endsWith("copy-check.txt"), true);

  const health = await executeToolHealth({
    dataDir: dir,
    toolId: "sfx-skill",
    config: EMPTY_TOOL_CONFIG,
    located: located({ sfx: { root: dir, script: path.join(dir, "sfx.py"), python: path.join(dir, "python") } }),
    runner,
  });
  assert.equal(health.ok, true);
  assert.deepEqual(health.plan.ok ? health.plan.args.slice(-1) : [], ["doctor"]);
});

test("workers report a missing optional tool instead of launching it", async (t) => {
  const dir = await tempDir(t, "aie-tool-worker-");
  const context: WorkerContext = { dataDir: dir, demo: false, env: {}, home: dir, log: () => undefined };
  const video = await videoWorker.execute(
    {
      id: "job-explainer",
      botId: "video",
      module: "video",
      title: "Explainer",
      toolRequest: { toolId: "explainer-video", template: "title-card", durationSec: 8, fps: 30 },
    },
    context,
  );
  assert.equal(video.simulated, true);
  assert.match(video.summary, /explainer-video/);
  assert.match(video.summary, /stay off/);

  const music = await musicWorker.execute(
    {
      id: "job-sfx",
      botId: "music",
      module: "music",
      title: "Cue",
      toolRequest: { toolId: "sfx-skill", mode: "render", projectPath: path.join(dir, "missing.json") },
    },
    context,
  );
  assert.equal(music.simulated, true);
  assert.match(music.summary, /sfx-skill/);

  const scene = path.join(dir, "shot.py");
  await writeFile(scene, "import bpy\n");
  const three = await threeDWorker.execute(
    {
      id: "job-scene",
      botId: "babylon",
      module: "3d",
      title: "Scene",
      inputPath: scene,
      toolRequest: { toolId: "blender-skills-headless", scriptPath: scene },
    },
    context,
  );
  assert.equal(three.simulated, true);
  assert.match(three.summary, /blender-skills-headless/);
  assert.equal(await readFile(scene, "utf8"), "import bpy\n");
});

test("tools route saves config and refuses an unknown tool", async (t) => {
  const dir = await tempDir(t, "aie-tool-route-");
  await withStudioDataDir(dir, async () => {
    const saved = await toolsPost(
      new Request("http://127.0.0.1/api/studio/tools", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "save", config: { sloptrim: path.join(dir, "sloptrim"), cyclesDevice: "GPU" } }),
      }),
    );
    const savedBody = (await saved.json()) as { ok: boolean; tools: { id: string; available: boolean }[]; config: { sloptrim: string; cyclesDevice: string } };
    assert.equal(saved.status, 200);
    assert.equal(savedBody.ok, true);
    assert.equal(savedBody.tools.length, 7);
    assert.equal(savedBody.config.cyclesDevice, "GPU");
    assert.equal(savedBody.tools.some((tool) => tool.id === "sculta" && tool.available === false), true);

    const listed = await toolsGet();
    const listedBody = (await listed.json()) as { tools: { id: string }[] };
    assert.equal(listed.status, 200);
    assert.equal(listedBody.tools.length, 7);

    const unknown = await toolsPost(
      new Request("http://127.0.0.1/api/studio/tools", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "invoke", request: { toolId: "not-a-tool" } }),
      }),
    );
    assert.equal(unknown.status, 400);

    const missing = await toolsPost(
      new Request("http://127.0.0.1/api/studio/tools", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "invoke", request: { toolId: "sculta", scriptPath: path.join(dir, "missing.sculta") } }),
      }),
    );
    const missingBody = (await missing.json()) as { ok: boolean; summary: string };
    assert.equal(missing.status, 200);
    assert.equal(missingBody.ok, false);
    assert.match(missingBody.summary, /not installed|not found/);
  });
});

test("blender and ffmpeg follow Workers settings, then env vars, then PATH", async (t) => {
  const dir = await tempDir(t, "aie-bin-env-");
  const settingsBlender = path.join(dir, "settings-blender");
  const envBlender = path.join(dir, "env-blender");
  const envFfmpeg = path.join(dir, "env-ffmpeg");
  await writeFile(settingsBlender, "s");
  await writeFile(envBlender, "e");
  await writeFile(envFfmpeg, "f");
  const asked: string[] = [];
  const find = async (name: string) => {
    asked.push(name);
    return path.join(dir, "from-path");
  };
  const preferred = await locateTools({
    home: dir,
    env: { AIE_BLENDER_PATH: envBlender, AIE_FFMPEG_PATH: envFfmpeg },
    config: EMPTY_TOOL_CONFIG,
    blenderPath: settingsBlender,
    findOnPath: find,
  });
  assert.equal(preferred.blender, settingsBlender);
  assert.equal(preferred.ffmpeg, envFfmpeg);
  assert.equal(asked.includes("blender") || asked.includes("ffmpeg"), false);

  const fromEnv = await locateTools({
    home: dir,
    env: { AIE_BLENDER_PATH: envBlender },
    config: EMPTY_TOOL_CONFIG,
    findOnPath: find,
  });
  assert.equal(fromEnv.blender, envBlender);

  asked.length = 0;
  const missingEnv = await locateTools({
    home: dir,
    env: { AIE_BLENDER_PATH: path.join(dir, "missing-blender") },
    config: EMPTY_TOOL_CONFIG,
    findOnPath: find,
  });
  assert.equal(missingEnv.blender, null);
  assert.equal(asked.includes("blender"), false);
});

test("blender-agent-skills detects a repository clone without requiring installed-skills", async (t) => {
  const home = await tempDir(t, "aie-agent-skills-");
  const root = path.join(home, "tools-root");
  await writeTree(root, {
    "repos/blender-agent-skills/skills/3d-modeling/SKILL.md": "# model\n",
    "repos/blender-agent-skills/skills/3d-art-director/SKILL.md": "# director\n",
    "repos/blender-agent-skills/shared/blender-scripts/scene_audit.py": "import bpy\n",
    "repos/blender-agent-skills/gallery/art/SKILL.md": "# hidden\n",
    "repos/blender-agent-skills/gallery/scene_audit.py": "print('gallery')\n",
  });
  const found = await locateTools({
    home,
    env: { AIE_TOOLS_ROOT: root },
    config: EMPTY_TOOL_CONFIG,
    findOnPath: noopFind,
  });
  assert.equal(found.blenderAgentSkills?.root, path.join(root, "repos", "blender-agent-skills"));
  assert.equal(found.blenderAgentSkills?.skillCount, 2);
  assert.equal(found.blenderAgentSkills?.sceneAudit, path.join(root, "repos", "blender-agent-skills", "shared", "blender-scripts", "scene_audit.py"));
});
