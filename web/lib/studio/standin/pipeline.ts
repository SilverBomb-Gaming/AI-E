import { randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

import { probeGpuGuard, type GpuGuardStatus } from "../gpu-guard";
import { ollamaBaseUrl, probeOllama, resolveOllamaModel } from "../ollama";
import { admitCyclesDevice, guardBlocksStart } from "../tools/gpu";
import { runToolProcess, type ToolRunner } from "../tools/run";
import type { EnvMap } from "../tools/types";
import { resolveBinary } from "../workers/runtime";
import { STANDIN_LIB_SOURCE } from "./library";
import { buildStandinLaunch, standinJobDir } from "./launch";
import { STANDIN_MAX_ATTEMPTS, validateShotPlan, type ShotPlan } from "./schema";
import { callsFromPlan, callsMatch, emitScene, parseComposition, type StandinCall } from "./script";

type ChatTurn = { role: "user" | "assistant"; content: string };

export type StandinResult = {
  ok: boolean;
  degraded: boolean;
  simulated: boolean;
  summary: string;
  model: string | null;
  attempts: { plan: number; script: number };
  plan: ShotPlan | null;
  script: string | null;
  scriptSource: "model" | "compiled-from-plan" | null;
  jobId: string | null;
  videoUrl: string | null;
  cycles: { device: "CPU" | "GPU"; reason: string };
  logs: string[];
};

export type StandinRunInput = {
  dataDir: string;
  prompt: string;
  seed: number;
  model?: string;
  settings: { ollamaModel: string; ollamaBaseUrl: string };
  env?: EnvMap;
  demo?: boolean;
  gpuGuardUrl?: string;
  cyclesDevice?: "CPU" | "GPU";
  guard?: GpuGuardStatus;
  blenderPath?: string;
  fetchImpl?: typeof fetch;
  probe?: typeof probeOllama;
  runner?: ToolRunner;
  resolveBlender?: () => Promise<string | null>;
  jobId?: string;
};

const CYCLES_WAITING: StandinResult["cycles"] = {
  device: "CPU",
  reason: "Cycles stays on CPU until a plan asks for it and the GPU guard admits it.",
};

export function newStandinJobId(now = Date.now(), nonce = randomBytes(3).toString("hex")): string {
  return `s${now.toString(36)}${nonce}`.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 40);
}

export async function generateStandin(input: StandinRunInput): Promise<StandinResult> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const env = input.env ?? process.env;
  const baseUrl = ollamaBaseUrl(input.settings, env);
  const probe = await (input.probe ?? probeOllama)(baseUrl, fetchImpl);
  if (!probe.available) {
    return finish({
      degraded: true,
      summary: "Ollama is not running. Start Ollama locally, then try the stand-in preview again.",
      logs: [probe.detail],
    });
  }

  const model = await chooseModel(input, baseUrl, fetchImpl);
  if (!model) {
    return finish({
      degraded: true,
      summary: "Ollama is running and has no model selected. Set the Studio Ollama model, or AIE_STANDIN_MODEL, to a model you already pulled.",
      logs: [probe.detail],
    });
  }

  const planRun = await draftPlan(input, baseUrl, model, fetchImpl);
  if (!planRun.plan) {
    return finish({
      degraded: true,
      model,
      attempts: { plan: planRun.attempts, script: 0 },
      summary: `The shot plan was not valid after ${planRun.attempts} ${planRun.attempts === 1 ? "try" : "tries"}. ${planRun.errors.join(" ")}`.trim(),
      logs: planRun.errors,
    });
  }

  const scriptRun = await draftScript(input, baseUrl, model, fetchImpl, planRun.plan);
  const calls = scriptRun.calls;
  const script = emitScene(calls);
  const jobId = input.jobId?.trim() || newStandinJobId();
  const dir = standinJobDir(input.dataDir, jobId);
  const scriptPath = path.join(dir, "scene.py");
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, "prompt.txt"), `${input.prompt}\n`, "utf8");
  await fs.writeFile(path.join(dir, "plan.json"), `${JSON.stringify(planRun.plan, null, 2)}\n`, "utf8");
  await fs.writeFile(path.join(dir, "standin_lib.py"), STANDIN_LIB_SOURCE, "utf8");
  await fs.writeFile(scriptPath, script, "utf8");

  const probed = input.guard ?? (await probeGpuGuard(input.gpuGuardUrl ?? ""));
  const admission = admitCyclesDevice(input.cyclesDevice ?? "CPU", input.gpuGuardUrl ?? "", probed);
  const launchDevice: "CPU" | "GPU" = planRun.plan.engine === "cycles" && admission.device === "GPU" ? "GPU" : "CPU";
  const cycles = {
    device: launchDevice,
    reason: planRun.plan.engine === "cycles" ? admission.reason : "The preview engine is not Cycles, so the render stays on CPU.",
  };
  const shared = {
    model,
    attempts: { plan: planRun.attempts, script: scriptRun.attempts },
    plan: planRun.plan,
    script,
    scriptSource: scriptRun.source,
    jobId,
    cycles,
  };

  if (guardBlocksStart(probed)) {
    return finish({
      ...shared,
      degraded: true,
      summary: "GPU guard is busy. The preview was not started. The shot plan and script were saved.",
      logs: [cycles.reason],
    });
  }

  if (input.demo) {
    return finish({
      ...shared,
      ok: true,
      simulated: true,
      summary: scriptNote(scriptRun.source, "Demo mode saved the shot plan and script and did not launch Blender."),
      logs: ["Demo mode records the stand-in and does not launch Blender.", cycles.reason],
    });
  }

  const blender = input.resolveBlender ? await input.resolveBlender() : await resolveBinary("blender", input.blenderPath, env);
  if (!blender) {
    return finish({
      ...shared,
      degraded: true,
      summary: scriptNote(scriptRun.source, "Blender was not found, so no preview was rendered. Set the blender path in Workers, or set AIE_BLENDER_PATH, or install blender on PATH. The shot plan and script were saved."),
      logs: [cycles.reason],
    });
  }

  const launch = buildStandinLaunch({
    blender,
    scriptPath,
    outputDir: dir,
    cyclesDevice: launchDevice,
    baseEnv: env,
  });
  if ("error" in launch) {
    return finish({ ...shared, degraded: true, summary: launch.error, logs: [launch.error] });
  }

  const logs = [[launch.command, ...launch.args].join(" "), cycles.reason];
  try {
    const runner = input.runner ?? runToolProcess;
    const rendered = await runner(launch.command, launch.args, launch.timeoutMs, launch.env, launch.cwd);
    if (rendered.stdout.trim()) logs.push(rendered.stdout.trim().slice(-2000));
    if (rendered.stderr.trim()) logs.push(rendered.stderr.trim().slice(-2000));
    const preview = path.join(dir, "preview.mp4");
    const wrote = rendered.code === 0 && (await fileExists(preview));
    if (!wrote) {
      return finish({
        ...shared,
        summary: scriptNote(scriptRun.source, `Blender exited ${rendered.code} and did not write a preview.`),
        logs,
      });
    }
    return finish({
      ...shared,
      ok: true,
      summary: scriptNote(scriptRun.source, "Stand-in preview written. The mp4 can be handed to the video worker as a local source."),
      videoUrl: previewUrl(jobId),
      logs,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Blender could not be started.";
    return finish({ ...shared, degraded: true, summary: message, logs: [...logs, message] });
  }
}

async function chooseModel(input: StandinRunInput, baseUrl: string, fetchImpl: typeof fetch): Promise<string | null> {
  const requested = input.model?.trim();
  if (requested && requested !== "auto") return requested;
  const fromEnv = input.env?.AIE_STANDIN_MODEL?.trim();
  if (fromEnv && fromEnv !== "auto") return fromEnv;
  return resolveOllamaModel(baseUrl, "auto", input.settings.ollamaModel, fetchImpl);
}

async function draftPlan(input: StandinRunInput, baseUrl: string, model: string, fetchImpl: typeof fetch): Promise<{ plan: ShotPlan | null; attempts: number; errors: string[] }> {
  let prior = "";
  let errors = ["The model did not return a shot plan."];
  let attempts = 0;
  for (let attempt = 1; attempt <= STANDIN_MAX_ATTEMPTS; attempt += 1) {
    attempts = attempt;
    const reply = await ollamaTurn({
      baseUrl,
      model,
      system: planSystem(input.seed),
      messages: feedbackTurns(input.prompt, prior, errors, attempt > 1, "Plan rejected"),
      seed: input.seed,
      json: true,
      fetchImpl,
    });
    prior = reply.text ?? reply.error ?? "";
    if (!reply.text) {
      errors = [reply.error ?? "Ollama returned no plan."];
      continue;
    }
    let parsed: unknown;
    try {
      parsed = extractJson(reply.text);
    } catch {
      errors = ["The reply was not a JSON object."];
      continue;
    }
    const validated = validateShotPlan(parsed);
    if (!validated.ok) {
      errors = validated.errors;
      continue;
    }
    if (validated.plan.seed !== input.seed) {
      errors = [`seed must be ${input.seed}`];
      continue;
    }
    return { plan: validated.plan, attempts, errors: [] };
  }
  return { plan: null, attempts, errors };
}

async function draftScript(
  input: StandinRunInput,
  baseUrl: string,
  model: string,
  fetchImpl: typeof fetch,
  plan: ShotPlan,
): Promise<{ calls: StandinCall[]; attempts: number; source: "model" | "compiled-from-plan" }> {
  const expected = callsFromPlan(plan);
  const planJson = JSON.stringify(plan);
  let prior = "";
  let errors = ["The script did not match the shot plan."];
  let attempts = 0;
  for (let attempt = 1; attempt <= STANDIN_MAX_ATTEMPTS; attempt += 1) {
    attempts = attempt;
    const reply = await ollamaTurn({
      baseUrl,
      model,
      system: scriptSystem(input.seed),
      messages: feedbackTurns(planJson, prior, errors, attempt > 1, "Script rejected"),
      seed: input.seed,
      json: false,
      fetchImpl,
    });
    prior = reply.text ?? reply.error ?? "";
    if (!reply.text) {
      errors = [reply.error ?? "Ollama returned no script."];
      continue;
    }
    const parsed = parseComposition(reply.text);
    if (!parsed.ok) {
      errors = parsed.errors;
      continue;
    }
    const mismatch = callsMatch(parsed.calls, expected);
    if (mismatch) {
      errors = [mismatch];
      continue;
    }
    return { calls: parsed.calls, attempts, source: "model" };
  }
  return { calls: expected, attempts, source: "compiled-from-plan" };
}

function feedbackTurns(original: string, prior: string, errors: string[], includeError: boolean, label: string): ChatTurn[] {
  const turns: ChatTurn[] = [{ role: "user", content: original }];
  if (!includeError) return turns;
  turns.push({ role: "assistant", content: prior.slice(0, 2000) });
  turns.push({ role: "user", content: `${label}: ${errors.join(" ")}`.slice(0, 1500) });
  return turns;
}

async function ollamaTurn(input: {
  baseUrl: string;
  model: string;
  system: string;
  messages: ChatTurn[];
  seed: number;
  json: boolean;
  fetchImpl: typeof fetch;
}): Promise<{ text: string | null; error: string | null }> {
  try {
    const response = await input.fetchImpl(`${input.baseUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: input.model,
        stream: false,
        format: input.json ? "json" : undefined,
        options: { seed: input.seed, temperature: 0, num_predict: input.json ? 900 : 700 },
        messages: [{ role: "system", content: input.system }, ...input.messages],
      }),
      signal: AbortSignal.timeout(60000),
    });
    if (!response.ok) return { text: null, error: `Ollama returned ${response.status}.` };
    const data = (await response.json()) as { message?: { content?: string } };
    const text = data.message?.content?.trim() ?? "";
    return text ? { text, error: null } : { text: null, error: "Ollama returned an empty reply." };
  } catch {
    return { text: null, error: "Ollama did not answer." };
  }
}

function extractJson(text: string): unknown {
  const trimmed = text.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)```$/);
  const body = (fenced ? fenced[1] : trimmed).trim();
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("no JSON object");
  return JSON.parse(body.slice(start, end + 1)) as unknown;
}

function planSystem(seed: number): string {
  return [
    "You write a JSON shot plan for a rough 3D stand-in preview. Reply with one JSON object and nothing else.",
    "Use proxy shapes. seed must be " + String(seed) + ".",
    'Fields: title, seed, fps, frameStart, frameEnd, width, height, engine, ground {size, color}, actors [{id, kind, color, position, scale}], keys [{actor, frame, position}], camera {mode, target, radius, height, startFrame, endFrame, degrees}.',
    'engine is "workbench" unless the prompt asks for a lit render ("eevee") or names cycles ("cycles").',
    "fps is 24. width is 640. height is 360. frameStart is 1. frameEnd is at most 97.",
    "ids are lowercase letters, digits, and underscores. z is up and the ground is z 0.",
    'kind is "character", "ball", "box", "cylinder", or "cone".',
    'camera.mode "orbit" uses a negative degrees value to orbit left and a positive value to orbit right. mode "static" uses degrees 0.',
    "Two characters means two character actors. A ball, crate, or box uses that kind.",
  ].join(" ");
}

function scriptSystem(seed: number): string {
  return [
    "You turn a validated shot plan into calls to the stand-in helper. Reply with Python lines and nothing else.",
    "The first line is exactly: import standin_lib as s",
    "Every later line is one call: s.seed, s.stage, s.character, s.prop, s.move, s.camera, s.shot, or s.render.",
    "Props use s.prop(id, kind, color, position, scale). Characters use s.character(id, color, position, scale).",
    "Order: seed, stage, one character or prop per actor, one move per key, camera, shot, render.",
    's.render only accepts "preview.mp4". s.seed takes ' + String(seed) + ".",
    "Match the plan numbers. Do not import other modules. Do not call bpy, open files, or use the network.",
  ].join(" ");
}

function scriptNote(source: StandinResult["scriptSource"], summary: string): string {
  if (source === "compiled-from-plan") {
    return `${summary} The model script did not match the plan, so the plan was compiled into the helper calls.`;
  }
  return summary;
}

function previewUrl(jobId: string): string {
  return `/api/studio/stand-in/file?job=${encodeURIComponent(jobId)}&name=preview.mp4`;
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    const stat = await fs.stat(filePath);
    return stat.isFile() && stat.size > 0;
  } catch {
    return false;
  }
}

function finish(partial: Partial<StandinResult> & { summary: string }): StandinResult {
  return {
    ok: false,
    degraded: false,
    simulated: false,
    model: null,
    attempts: { plan: 0, script: 0 },
    plan: null,
    script: null,
    scriptSource: null,
    jobId: null,
    videoUrl: null,
    cycles: CYCLES_WAITING,
    logs: [],
    ...partial,
  };
}
