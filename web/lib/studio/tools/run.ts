import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";

import { probeGpuGuard, type GpuGuardStatus } from "../gpu-guard";
import { safeOutputPath } from "../paths";
import { loadToolConfig } from "./config";
import { locateTools, type LocatedTools, type LocateOptions } from "./detect";
import { admitCyclesDevice, guardBlocksStart } from "./gpu";
import { readSloptrimScore } from "./commands";
import { planHealth, planToolAction } from "./registry";
import type { EnvMap, LocalToolId, ToolActionRequest, ToolCommandPlan, ToolConfig, ToolPlan } from "./types";

export type ToolRunResult = {
  code: number;
  stdout: string;
  stderr: string;
};

export type ToolRunner = (command: string, args: string[], timeoutMs: number, env: EnvMap, cwd: string | null) => Promise<ToolRunResult>;

export type ToolExecution = {
  ok: boolean;
  simulated: boolean;
  summary: string;
  logs: string[];
  outputPath?: string;
  plan: ToolPlan;
};

export function runToolProcess(command: string, args: string[], timeoutMs: number, env: EnvMap, cwd: string | null): Promise<ToolRunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      shell: false,
      windowsHide: true,
      cwd: cwd ?? undefined,
      env: env as NodeJS.ProcessEnv,
    });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
    }, timeoutMs);
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      stdout = `${stdout}${chunk}`.slice(-20000);
    });
    child.stderr.on("data", (chunk: string) => {
      stderr = `${stderr}${chunk}`.slice(-20000);
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? 1, stdout, stderr });
    });
  });
}

function formatCommand(plan: ToolCommandPlan): string {
  return [plan.command, ...plan.args].join(" ");
}

async function materialize(plan: ToolCommandPlan): Promise<void> {
  if (plan.wrapperPath && plan.wrapperSource) {
    await fs.mkdir(path.dirname(plan.wrapperPath), { recursive: true });
    await fs.writeFile(plan.wrapperPath, plan.wrapperSource, "utf8");
  }
  if (plan.toolId === "sfx-skill" && plan.outputPath && plan.args.includes("render")) {
    await fs.mkdir(plan.outputPath, { recursive: true });
    return;
  }
  if (plan.outputPath) await fs.mkdir(path.dirname(plan.outputPath), { recursive: true });
}

function childEnv(overlay: Record<string, string>): EnvMap {
  return { ...process.env, ...overlay };
}

export async function prepareToolRequest(dataDir: string, request: ToolActionRequest): Promise<ToolActionRequest> {
  if (request.toolId !== "sloptrim") return request;
  if (request.filePath?.trim()) return request;
  const text = (request.text ?? "").slice(0, 8000);
  if (!text.trim()) return request;
  const filePath = safeOutputPath(dataDir, "copy", "copy-check.txt");
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, text, "utf8");
  return { ...request, filePath };
}

export async function executeToolAction(
  input: {
    dataDir: string;
    request: ToolActionRequest;
    config?: ToolConfig;
    located?: LocatedTools;
    locate?: Omit<LocateOptions, "config"> & { config?: ToolConfig };
    demo?: boolean;
    gpuGuardUrl?: string;
    guard?: GpuGuardStatus;
    runner?: ToolRunner;
  },
): Promise<ToolExecution> {
  try {
    const config = input.config ?? (await loadToolConfig(input.dataDir, input.locate?.env));
    const located = input.located ?? (await locateTools({ ...input.locate, config, env: input.locate?.env }));
    const request = await prepareToolRequest(input.dataDir, input.request);
    const guardUrl = input.gpuGuardUrl ?? "";
    const probed = input.guard ?? (await probeGpuGuard(guardUrl));
    const admission = admitCyclesDevice(config.cyclesDevice, guardUrl, probed);
    const plan = planToolAction(input.dataDir, config, located, admission, request);
    if (!plan.ok) {
      return { ok: false, simulated: true, summary: plan.detail, logs: [plan.detail], plan };
    }
    const logs = [formatCommand(plan), admission.reason];
    if (input.demo) {
      return { ok: true, simulated: true, summary: `Demo mode does not launch ${plan.toolId}. ${plan.detail}`, logs, outputPath: plan.outputPath, plan };
    }
    if (guardBlocksStart(probed)) {
      return { ok: false, simulated: false, summary: "GPU guard is busy. The tool was not started.", logs, plan };
    }
    const missing = await missingInput(request);
    if (missing) return { ok: false, simulated: true, summary: missing, logs: [...logs, missing], plan };
    await materialize(plan);
    const runner = input.runner ?? runToolProcess;
    const result = await runner(plan.command, plan.args, plan.timeoutMs, childEnv(plan.env), plan.cwd);
    logs.push(result.stdout.trim(), result.stderr.trim());
    if (plan.toolId === "sloptrim") {
      const score = readSloptrimScore(result.stdout);
      const summary = score
        ? `sloptrim score ${score.score} (${score.band}). This is a writing check, not an authorship verdict.`
        : "sloptrim ran, but the score could not be read.";
      return { ok: result.code === 0 && Boolean(score), simulated: false, summary, logs: logs.filter(Boolean), outputPath: plan.outputPath, plan };
    }
    const summary = result.code === 0 ? plan.detail : `${plan.toolId} exited ${result.code}.`;
    return { ok: result.code === 0, simulated: false, summary, logs: logs.filter(Boolean), outputPath: plan.outputPath, plan };
  } catch (error) {
    const message = error instanceof Error ? error.message : "The local tool could not be started.";
    return {
      ok: false,
      simulated: true,
      summary: message,
      logs: [message],
      plan: { ok: false, toolId: input.request.toolId, detail: message },
    };
  }
}

async function missingInput(request: ToolActionRequest): Promise<string | null> {
  const file = request.scriptPath || request.projectPath || request.blendPath || (request.toolId === "sloptrim" ? request.filePath : "");
  if (!file?.trim()) return null;
  try {
    const stat = await fs.stat(file);
    if (!stat.isFile()) return "That path is not a file.";
    return null;
  } catch {
    return "That file was not found, so nothing was started.";
  }
}

export async function executeToolHealth(
  input: {
    dataDir: string;
    toolId: LocalToolId;
    config?: ToolConfig;
    located?: LocatedTools;
    locate?: Omit<LocateOptions, "config"> & { config?: ToolConfig };
    runner?: ToolRunner;
  },
): Promise<ToolExecution> {
  try {
    const config = input.config ?? (await loadToolConfig(input.dataDir, input.locate?.env));
    const located = input.located ?? (await locateTools({ ...input.locate, config }));
    const plan = planHealth(input.dataDir, config, located, input.toolId);
    if (!plan.ok) return { ok: false, simulated: true, summary: plan.detail, logs: [plan.detail], plan };
    if (input.toolId === "sloptrim") {
      const sample = plan.args[plan.args.length - 1];
      if (sample) {
        await fs.mkdir(path.dirname(sample), { recursive: true });
        await fs.writeFile(sample, "A short local health sentence.\n", "utf8");
      }
    }
    const runner = input.runner ?? runToolProcess;
    const result = await runner(plan.command, plan.args, plan.timeoutMs, childEnv(plan.env), plan.cwd);
    const summary = result.code === 0 ? plan.detail : `${input.toolId} health check exited ${result.code}.`;
    return { ok: result.code === 0, simulated: false, summary, logs: [result.stdout.trim(), result.stderr.trim()].filter(Boolean), plan };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Health check failed.";
    return { ok: false, simulated: true, summary: message, logs: [message], plan: { ok: false, toolId: input.toolId, detail: message } };
  }
}
