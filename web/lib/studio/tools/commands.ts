import path from "node:path";

import { safeOutputPath } from "../paths";
import type { CyclesAdmission, LocalToolId, ToolCommandPlan, ToolConfig, ToolPlan } from "./types";

const PYTHON_UTF8 = { PYTHONUTF8: "1" };

export function cyclesWrapperSource(scriptPath: string, admission: CyclesAdmission, extraArgv: string[] = []): string {
  const device = admission.device === "GPU" ? "GPU" : "CPU";
  const script = JSON.stringify(scriptPath);
  const argv = JSON.stringify([scriptPath, ...extraArgv]);
  const source = [
    "import bpy",
    "import pathlib",
    "import sys",
    "",
    "def _pin_cycles(device):",
    "    scene = bpy.context.scene",
    "    scene.render.engine = 'CYCLES'",
    "    scene.cycles.device = device",
    "    try:",
    "        prefs = bpy.context.preferences.addons['cycles'].preferences",
    "    except Exception:",
    "        return",
    "    if device == 'CPU':",
    "        try:",
    "            prefs.compute_device_type = 'NONE'",
    "        except Exception:",
    "            pass",
    "        for item in list(getattr(prefs, 'devices', []) or []):",
    "            try:",
    "                if getattr(item, 'type', '') != 'CPU':",
    "                    item.use = False",
    "            except Exception:",
    "                pass",
    "        return",
    "    try:",
    "        prefs.get_devices()",
    "    except Exception:",
    "        pass",
    "",
    "def _main():",
    `    _pin_cycles(${JSON.stringify(device)})`,
    `    _script = pathlib.Path(${script})`,
    `    sys.argv = ${argv}`,
    "    code = compile(_script.read_text(encoding='utf-8'), str(_script), 'exec')",
    "    exec(code, {'__name__': '__main__', '__file__': str(_script)})",
    "",
    "try:",
    "    _main()",
    "finally:",
    `    _pin_cycles(${JSON.stringify(device)})`,
    "",
  ].join("\n");
  return source;
}

export function readSloptrimScore(stdout: string): { score: number; band: string } | null {
  const start = stdout.indexOf("{");
  const end = stdout.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(stdout.slice(start, end + 1)) as {
      _metrics?: { ai_tell_score?: unknown; ai_tell_band?: unknown };
    };
    const score = parsed._metrics?.ai_tell_score;
    const band = parsed._metrics?.ai_tell_band;
    if (typeof score !== "number" || !Number.isFinite(score)) return null;
    return { score, band: typeof band === "string" && band.trim() ? band.trim() : "unspecified" };
  } catch {
    return null;
  }
}

function fail(toolId: LocalToolId, detail: string): ToolPlan {
  return { ok: false, toolId, detail };
}

function command(plan: Omit<ToolCommandPlan, "ok">): ToolCommandPlan {
  return { ok: true, ...plan };
}

function rejectShellHelper(bin: string, helper: string): string | null {
  const base = path.basename(bin).toLowerCase();
  if (base === helper || bin.toLowerCase().endsWith(`${path.sep}${helper}`) || bin.toLowerCase().endsWith(`/${helper}`)) {
    return helper;
  }
  return null;
}

export function boundedInt(value: unknown, fallback: number, min: number, max: number): number | null {
  if (value === undefined || value === null || value === "") return fallback;
  const parsed = typeof value === "number" ? value : typeof value === "string" && /^\d+$/.test(value.trim()) ? Number(value.trim()) : Number.NaN;
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) return null;
  return parsed;
}

function outputFile(dataDir: string, module: string, name: string, fallback: string): string | null {
  const raw = (name.trim() || fallback).replace(/[^a-zA-Z0-9._-]/g, "_");
  try {
    return safeOutputPath(dataDir, module, raw);
  } catch {
    return null;
  }
}

export type PlanContext = {
  dataDir: string;
  blender: string | null;
  ffmpeg: string | null;
  node: string | null;
  python: string | null;
  config: ToolConfig;
  admission: CyclesAdmission;
  blenderSkillsRoot: string | null;
  sceneAudit: string | null;
  sfx: { script: string; python: string } | null;
  sloptrim: { script: string; python: string } | null;
  explainer: { root: string; cli: string; node: string } | null;
  sculta: { prefix: string; bin: string; node: string } | null;
};

export function planBlenderHeadless(ctx: PlanContext, scriptPath: string, outputName?: string): ToolPlan {
  if (!ctx.blenderSkillsRoot) {
    return fail("blender-skills-headless", "blender-skills-headless is not installed. Set AIE_BLENDER_SKILLS or studio-tools.json. Headless scene renders stay off.");
  }
  if (!ctx.blender) {
    return fail("blender-skills-headless", "Blender was not found on PATH. Set the blender path in Workers. AI-E does not run find_blender.sh.");
  }
  if (rejectShellHelper(ctx.blender, "find_blender.sh")) {
    return fail("blender-skills-headless", "AI-E launches the blender program directly and does not run find_blender.sh.");
  }
  if (!scriptPath.trim()) {
    return fail("blender-skills-headless", "Choose a bpy scene script to render.");
  }
  const wrapperPath = outputFile(ctx.dataDir, "3d", outputName?.trim() || "scene.py", "scene.py");
  if (!wrapperPath) return fail("blender-skills-headless", "The scene wrapper path is not inside the studio output folder.");
  if (path.resolve(scriptPath) === path.resolve(wrapperPath)) {
    return fail("blender-skills-headless", "The scene script must be a different file from the generated wrapper.");
  }
  const wrapperSource = cyclesWrapperSource(scriptPath, ctx.admission);
  return command({
    toolId: "blender-skills-headless",
    command: ctx.blender,
    args: ["-b", "-P", wrapperPath],
    cwd: ctx.blenderSkillsRoot,
    env: PYTHON_UTF8,
    wrapperPath,
    wrapperSource,
    detail: `blender -b -P scene.py. ${ctx.admission.reason}`,
    timeoutMs: 120000,
  });
}

export function planSceneAudit(ctx: PlanContext, blendPath: string): ToolPlan {
  if (!ctx.sceneAudit) {
    return fail("blender-agent-skills", "blender-agent-skills is not installed, or scene_audit.py was not found outside gallery/. Scene audit stays off.");
  }
  if (!ctx.blender) {
    return fail("blender-agent-skills", "Blender was not found, so scene_audit.py cannot run. AI-E does not bundle Blender.");
  }
  if (!blendPath.trim()) return fail("blender-agent-skills", "Choose a .blend file to audit.");
  const wrapperPath = outputFile(ctx.dataDir, "3d", `${path.basename(blendPath, path.extname(blendPath))}-audit.py`, "scene-audit.py");
  const outputPath = outputFile(ctx.dataDir, "3d", `${path.basename(blendPath, path.extname(blendPath))}-audit.json`, "scene-audit.json");
  if (!wrapperPath || !outputPath) return fail("blender-agent-skills", "The audit output path is not inside the studio output folder.");
  const wrapperSource = cyclesWrapperSource(ctx.sceneAudit, { device: "CPU", reason: "Scene audit pins Cycles to CPU." }, ["--output", outputPath]);
  return command({
    toolId: "blender-agent-skills",
    command: ctx.blender,
    args: ["-b", "--factory-startup", blendPath, "-P", wrapperPath],
    cwd: path.dirname(ctx.sceneAudit),
    env: PYTHON_UTF8,
    wrapperPath,
    wrapperSource,
    outputPath,
    detail: "blender -b --factory-startup scene.blend -P scene_audit.py. Cycles stays on CPU.",
    timeoutMs: 30000,
  });
}

export function planSfx(ctx: PlanContext, mode: "render" | "doctor", projectPath?: string, outputName?: string): ToolPlan {
  if (!ctx.sfx) {
    return fail("sfx-skill", "sfx-skill is not installed. Set AIE_SFX_SKILL or studio-tools.json. Procedural sound effects stay off.");
  }
  if (mode === "doctor") {
    return command({
      toolId: "sfx-skill",
      command: ctx.sfx.python,
      args: [ctx.sfx.script, "doctor"],
      cwd: path.dirname(ctx.sfx.script),
      env: PYTHON_UTF8,
      detail: "python sfx.py doctor",
      timeoutMs: 20000,
    });
  }
  if (!projectPath?.trim()) return fail("sfx-skill", "Choose a project.json file to render.");
  const outputDir = outputFile(ctx.dataDir, "music", outputName?.trim() || "sfx-render", "sfx-render");
  if (!outputDir) return fail("sfx-skill", "The sound-effect output folder is not inside the studio output folder.");
  return command({
    toolId: "sfx-skill",
    command: ctx.sfx.python,
    args: [ctx.sfx.script, "render", projectPath, "--output", outputDir],
    cwd: path.dirname(projectPath),
    env: PYTHON_UTF8,
    outputPath: outputDir,
    detail: "python sfx.py render project.json --output dir",
    timeoutMs: 60000,
  });
}

export function planSloptrim(ctx: PlanContext, filePath: string): ToolPlan {
  if (!ctx.sloptrim) {
    return fail("sloptrim", "sloptrim is not installed. Set AIE_SLOPTRIM or studio-tools.json. Copy scoring stays off.");
  }
  if (!filePath.trim()) return fail("sloptrim", "Choose a text file to score.");
  return command({
    toolId: "sloptrim",
    command: ctx.sloptrim.python,
    args: [ctx.sloptrim.script, filePath],
    cwd: path.dirname(ctx.sloptrim.script),
    env: PYTHON_UTF8,
    detail: "python scripts/detect.py file",
    timeoutMs: 15000,
  });
}

export function planExplainer(ctx: PlanContext, template: string, durationSec: number, fps: number, outputName?: string): ToolPlan {
  if (!ctx.explainer) {
    return fail("explainer-video", "explainer-video is not installed. Set AIE_EXPLAINER_VIDEO or studio-tools.json. Template renders stay off.");
  }
  if (ctx.explainer.cli.replace(/\\/g, "/").endsWith("render-video.mjs")) {
    return fail("explainer-video", "explainer-video must be started with node bin/cli.mjs. The render-video.mjs entrypoint is not used.");
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,64}$/.test(template) || template === "render-video") {
    return fail("explainer-video", "Choose a template id such as a name from explainer-video list.");
  }
  const out = outputFile(ctx.dataDir, "video", outputName?.trim() || `${template}.mp4`, `${template}.mp4`);
  if (!out || !out.toLowerCase().endsWith(".mp4")) return fail("explainer-video", "The explainer output must be an .mp4 inside the studio output folder.");
  const args = [ctx.explainer.cli, "render", template, "--duration", String(durationSec), "--fps", String(fps), "--out", out];
  if (ctx.config.explainerVoice) args.push("--voice");
  return command({
    toolId: "explainer-video",
    command: ctx.explainer.node,
    args,
    cwd: ctx.explainer.root,
    env: {},
    outputPath: out,
    detail: ctx.config.explainerVoice
      ? "node bin/cli.mjs render template --duration N --fps N --out file.mp4 --voice"
      : "node bin/cli.mjs render template --duration N --fps N --out file.mp4",
    timeoutMs: 120000,
  });
}

export function planSculta(ctx: PlanContext, scriptPath: string, outputName?: string): ToolPlan {
  if (!ctx.sculta) {
    return fail("sculta", "Sculta is not installed. Set AIE_SCULTA_PREFIX to the folder that contains node_modules/sculta-3d. Prop generation stays off.");
  }
  const normalized = scriptPath.replace(/\\/g, "/");
  if (!scriptPath.trim() || normalized.includes("/sculta-3d/") || normalized.endsWith("/sculta.mjs") || path.basename(scriptPath) === "sculta.mjs") {
    return fail("sculta", "Pass a scene script. Sculta itself stays an external program and is not the script.");
  }
  const out = outputFile(ctx.dataDir, "3d", outputName?.trim() || "prop.glb", "prop.glb");
  if (!out || !out.toLowerCase().endsWith(".glb")) return fail("sculta", "The Sculta export must be a .glb inside the studio output folder.");
  return command({
    toolId: "sculta",
    command: ctx.sculta.node,
    args: [ctx.sculta.bin, "eval", "--strict", "--out", out, scriptPath],
    cwd: ctx.sculta.prefix,
    env: {},
    outputPath: out,
    detail: "node sculta.mjs eval --strict --out file.glb script",
    timeoutMs: 60000,
  });
}

export function planFrameStitch(ffmpeg: string, pattern: string, fps: number, outFile: string): ToolPlan {
  if (rejectShellHelper(ffmpeg, "stitch.sh")) {
    return fail("blender-skills-headless", "AI-E stitches frames with ffmpeg and does not run stitch.sh.");
  }
  const rate = boundedInt(fps, 24, 1, 60);
  if (rate === null) return fail("blender-skills-headless", "Frame rate must be an integer from 1 to 60.");
  return command({
    toolId: "blender-skills-headless",
    command: ffmpeg,
    args: ["-y", "-framerate", String(rate), "-i", pattern, "-c:v", "libx264", "-pix_fmt", "yuv420p", outFile],
    cwd: null,
    env: {},
    outputPath: outFile,
    detail: "ffmpeg stitches the frame sequence. stitch.sh is not used.",
    timeoutMs: 60000,
  });
}

export function planOpenFactory(): ToolPlan {
  return fail("open-factory-spec", "open-factory-spec is a reference for bot and team shape. AI-E does not execute it.");
}
