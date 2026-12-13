import path from "node:path";

import { boundedInt, planBlenderHeadless, planExplainer, planFrameStitch, planOpenFactory, planSceneAudit, planSculta, planSfx, planSloptrim, type PlanContext } from "./commands";
import type { LocatedTools } from "./detect";
import type { CyclesAdmission, LocalToolId, LocalToolReport, ToolActionRequest, ToolConfig, ToolDistribution, ToolPlan, ToolWorker } from "./types";

export type ToolCatalogEntry = {
  id: LocalToolId;
  name: string;
  license: string;
  upstream: string;
  distribution: ToolDistribution;
  worker: ToolWorker;
  envVar: string;
  invocation: string;
  summary: string;
};

export const TOOL_CATALOG: readonly ToolCatalogEntry[] = [
  {
    id: "blender-skills-headless",
    name: "blender-skills-headless",
    license: "MIT",
    upstream: "automatorsplus/blender-skills headless fork",
    distribution: "external-process",
    worker: "3d",
    envVar: "AIE_BLENDER_SKILLS",
    invocation: "blender -b -P scene.py",
    summary: "Headless bpy scene scripts for gameplay shots. Cycles stays on CPU unless the GPU guard admits the render.",
  },
  {
    id: "blender-agent-skills",
    name: "blender-agent-skills",
    license: "MIT",
    upstream: "digitalkeed/blender-agent-skills",
    distribution: "external-process",
    worker: "3d",
    envVar: "AIE_BLENDER_AGENT_SKILLS",
    invocation: "blender -b --factory-startup scene.blend -P scene_audit.py",
    summary: "Prompt skills and scene_audit.py for the 3D worker. gallery/ is never read or shipped.",
  },
  {
    id: "sfx-skill",
    name: "sfx-skill",
    license: "MIT",
    upstream: "owoevan-dev/sfx-skill",
    distribution: "external-process",
    worker: "music",
    envVar: "AIE_SFX_SKILL",
    invocation: "python sfx.py render project.json --output dir",
    summary: "Procedural sound effects for the music worker. doctor checks the local install.",
  },
  {
    id: "sloptrim",
    name: "sloptrim",
    license: "Apache-2.0",
    upstream: "seyedehsanhadi/sloptrim",
    distribution: "external-process",
    worker: "copy",
    envVar: "AIE_SLOPTRIM",
    invocation: "python scripts/detect.py file",
    summary: "Scores AI-filler in titles, descriptions, and scripts. A writing check, not an authorship verdict.",
  },
  {
    id: "explainer-video",
    name: "explainer-video",
    license: "MIT",
    upstream: "kaomei/explainer-video",
    distribution: "external-process",
    worker: "video",
    envVar: "AIE_EXPLAINER_VIDEO",
    invocation: "node bin/cli.mjs render template --duration N --fps N --out file.mp4",
    summary: "Template videos for the video worker. Voice synthesis stays off unless AIE_EXPLAINER_VOICE=1.",
  },
  {
    id: "sculta",
    name: "Sculta",
    license: "GPL-3.0-or-later",
    upstream: "wrong-nebula/sculta",
    distribution: "external-process",
    worker: "3d",
    envVar: "AIE_SCULTA_PREFIX",
    invocation: "node sculta.mjs eval --strict --out file.glb script",
    summary: "Hard-surface props. GPL code runs only as an external process and is never vendored.",
  },
  {
    id: "open-factory-spec",
    name: "open-factory-spec",
    license: "MIT",
    upstream: "warpdotdev/open-factory-spec",
    distribution: "reference-only",
    worker: "none",
    envVar: "AIE_OPEN_FACTORY_SPEC",
    invocation: "not executed",
    summary: "Reference for how a bot team can be described. No code dependency and no process is started.",
  },
];

function catalog(id: LocalToolId): ToolCatalogEntry {
  const entry = TOOL_CATALOG.find((item) => item.id === id);
  if (!entry) throw new Error(`unknown tool ${id}`);
  return entry;
}

export function planContext(dataDir: string, config: ToolConfig, located: LocatedTools, admission: CyclesAdmission): PlanContext {
  return {
    dataDir,
    blender: located.blender,
    ffmpeg: located.ffmpeg,
    node: located.node,
    python: located.python,
    config,
    admission,
    blenderSkillsRoot: located.blenderSkills?.root ?? null,
    sceneAudit: located.blenderAgentSkills?.sceneAudit ?? null,
    sfx: located.sfx?.python ? { script: located.sfx.script, python: located.sfx.python } : null,
    sloptrim: located.sloptrim?.python ? { script: located.sloptrim.script, python: located.sloptrim.python } : null,
    explainer: located.explainer?.node ? { root: located.explainer.root, cli: located.explainer.cli, node: located.explainer.node } : null,
    sculta: located.sculta?.node ? { prefix: located.sculta.prefix, bin: located.sculta.bin, node: located.sculta.node } : null,
  };
}

export function planToolAction(dataDir: string, config: ToolConfig, located: LocatedTools, admission: CyclesAdmission, request: ToolActionRequest): ToolPlan {
  const ctx = planContext(dataDir, config, located, admission);
  switch (request.toolId) {
    case "blender-skills-headless":
      return planBlenderHeadless(ctx, request.scriptPath ?? "", request.outputName);
    case "blender-agent-skills":
      return planSceneAudit(ctx, request.blendPath ?? "");
    case "sfx-skill":
      return planSfx(ctx, request.mode === "doctor" ? "doctor" : "render", request.projectPath, request.outputName);
    case "sloptrim":
      return planSloptrim(ctx, request.filePath ?? "");
    case "explainer-video": {
      const duration = boundedInt(request.durationSec, 8, 1, 120);
      const fps = boundedInt(request.fps, 30, 1, 60);
      if (duration === null || fps === null) {
        return { ok: false, toolId: "explainer-video", detail: "Duration must be 1-120 seconds and fps must be 1-60." };
      }
      return planExplainer(ctx, (request.template ?? "").trim(), duration, fps, request.outputName);
    }
    case "sculta":
      return planSculta(ctx, request.scriptPath ?? "", request.outputName);
    case "open-factory-spec":
      return planOpenFactory();
    default:
      return { ok: false, toolId: request.toolId, detail: "That tool is not registered." };
  }
}

export function planHealth(dataDir: string, config: ToolConfig, located: LocatedTools, id: LocalToolId): ToolPlan {
  const ctx = planContext(dataDir, config, located, { device: "CPU", reason: "Health checks do not render." });
  switch (id) {
    case "blender-skills-headless":
      if (!located.blender) return { ok: false, toolId: id, detail: "Blender was not found." };
      return { ok: true, toolId: id, command: located.blender, args: ["--version"], cwd: null, env: {}, detail: "blender --version", timeoutMs: 8000 };
    case "blender-agent-skills":
      if (!located.blender) return { ok: false, toolId: id, detail: "Blender was not found." };
      return { ok: true, toolId: id, command: located.blender, args: ["--version"], cwd: null, env: { PYTHONUTF8: "1" }, detail: "blender --version", timeoutMs: 8000 };
    case "sfx-skill":
      return planSfx(ctx, "doctor");
    case "sloptrim":
      return planSloptrim(ctx, requestlessHealthFile(dataDir));
    case "explainer-video":
      if (!located.explainer?.node) return { ok: false, toolId: id, detail: "node was not found, so bin/cli.mjs cannot be checked." };
      if (located.explainer.cli.replace(/\\/g, "/").endsWith("render-video.mjs")) {
        return { ok: false, toolId: id, detail: "refusing render-video.mjs" };
      }
      return {
        ok: true,
        toolId: id,
        command: located.explainer.node,
        args: [located.explainer.cli, "list"],
        cwd: located.explainer.root,
        env: {},
        detail: "node bin/cli.mjs list",
        timeoutMs: 15000,
      };
    case "sculta":
      if (!located.sculta?.node) return { ok: false, toolId: id, detail: "node was not found, so Sculta cannot be checked." };
      return {
        ok: true,
        toolId: id,
        command: located.sculta.node,
        args: [located.sculta.bin, "--version"],
        cwd: located.sculta.prefix,
        env: {},
        detail: "node sculta.mjs --version",
        timeoutMs: 8000,
      };
    case "open-factory-spec":
      return planOpenFactory();
    default:
      return { ok: false, toolId: id, detail: "That tool is not registered." };
  }
}

function requestlessHealthFile(dataDir: string): string {
  return path.join(dataDir, "outputs", "copy", "sloptrim-health.txt");
}

export function reportTools(located: LocatedTools): LocalToolReport[] {
  return TOOL_CATALOG.map((entry) => reportOne(entry, located));
}

function reportOne(entry: ToolCatalogEntry, located: LocatedTools): LocalToolReport {
  const base = {
    id: entry.id,
    name: entry.name,
    license: entry.license,
    upstream: entry.upstream,
    distribution: entry.distribution,
    externalProcess: entry.distribution === "external-process",
    worker: entry.worker,
    envVar: entry.envVar,
    invocation: entry.invocation,
  };
  switch (entry.id) {
    case "blender-skills-headless": {
      const found = located.blenderSkills;
      if (!found) {
        return { ...base, available: false, runnable: false, detectedPath: null, detail: `${entry.name} is not installed. Set ${entry.envVar} or add a path in Studio tools. Headless scene renders stay off.` };
      }
      const runnable = Boolean(located.blender);
      return {
        ...base,
        available: true,
        runnable,
        detectedPath: found.root,
        detail: runnable
          ? `Detected ${found.skillCount} skill file${found.skillCount === 1 ? "" : "s"}. ${entry.invocation}. Cycles stays on CPU unless the GPU guard admits GPU.`
          : "Skill files were found, but blender was not found. Set the blender path in Workers, or set AIE_BLENDER_PATH, or install blender on PATH. find_blender.sh is not used.",
      };
    }
    case "blender-agent-skills": {
      const found = located.blenderAgentSkills;
      if (!found) {
        return { ...base, available: false, runnable: false, detectedPath: null, detail: `${entry.name} is not installed. Set ${entry.envVar}. Scene audit stays off. gallery/ is ignored.` };
      }
      const runnable = Boolean(found.sceneAudit && located.blender);
      const audit = found.sceneAudit ? "scene_audit.py is available." : "scene_audit.py was not found outside gallery/.";
      return {
        ...base,
        available: true,
        runnable,
        detectedPath: found.root,
        detail: `Detected ${found.skillCount} skill file${found.skillCount === 1 ? "" : "s"}. ${audit} Python child processes set PYTHONUTF8=1.`,
      };
    }
    case "sfx-skill": {
      const found = located.sfx;
      if (!found) {
        return { ...base, available: false, runnable: false, detectedPath: null, detail: `${entry.name} is not installed. Set ${entry.envVar}. Procedural sound effects stay off.` };
      }
      return {
        ...base,
        available: true,
        runnable: Boolean(found.python),
        detectedPath: found.root,
        detail: found.python ? `Detected. ${entry.invocation}. Health check: python sfx.py doctor.` : "sfx.py was found, but no Python interpreter was found. Set AIE_SFX_PYTHON.",
      };
    }
    case "sloptrim": {
      const found = located.sloptrim;
      if (!found) {
        return { ...base, available: false, runnable: false, detectedPath: null, detail: `${entry.name} is not installed. Set ${entry.envVar}. Copy scoring stays off.` };
      }
      return {
        ...base,
        available: true,
        runnable: Boolean(found.python),
        detectedPath: found.root,
        detail: found.python ? `Detected. ${entry.invocation}.` : "scripts/detect.py was found, but Python was not found. Set AIE_TOOL_PYTHON.",
      };
    }
    case "explainer-video": {
      const found = located.explainer;
      if (!found) {
        return { ...base, available: false, runnable: false, detectedPath: null, detail: `${entry.name} is not installed. Set ${entry.envVar}. Template renders stay off. render-video.mjs is not an entrypoint.` };
      }
      return {
        ...base,
        available: true,
        runnable: Boolean(found.node),
        detectedPath: found.root,
        detail: found.node
          ? `Detected. ${entry.invocation}. Needs ffmpeg and Chrome or playwright-core on this PC. --voice stays off unless enabled.`
          : "bin/cli.mjs was found, but node was not found. Set AIE_TOOL_NODE.",
      };
    }
    case "sculta": {
      const found = located.sculta;
      if (!found) {
        return { ...base, available: false, runnable: false, detectedPath: null, detail: "Sculta is not installed. Set AIE_SCULTA_PREFIX. It is GPL-3.0-or-later and runs only as an external process." };
      }
      return {
        ...base,
        available: true,
        runnable: Boolean(found.node),
        detectedPath: found.prefix,
        detail: found.node
          ? `Detected. ${entry.invocation}. AI-E does not copy Sculta source.`
          : "sculta.mjs was found, but node was not found. Set AIE_TOOL_NODE.",
      };
    }
    case "open-factory-spec": {
      const found = located.openFactory;
      if (!found) {
        return { ...base, available: false, runnable: false, detectedPath: null, detail: "open-factory-spec was not found. It is optional reference material and is never executed." };
      }
      return {
        ...base,
        available: true,
        runnable: false,
        detectedPath: found.root,
        detail: "Reference only. Compare Studio bots with workers/<name>/worker.md. Nothing is executed.",
      };
    }
    default:
      return { ...base, available: false, runnable: false, detectedPath: null, detail: "Unknown tool." };
  }
}

export function planStitch(located: LocatedTools, pattern: string, fps: number, outFile: string): ToolPlan {
  if (!located.ffmpeg) return { ok: false, toolId: "blender-skills-headless", detail: "ffmpeg was not found, so frames cannot be stitched. stitch.sh is not used." };
  return planFrameStitch(located.ffmpeg, pattern, fps, outFile);
}
