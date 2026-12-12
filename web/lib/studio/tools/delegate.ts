import path from "node:path";

import { dryResult, writeJsonOutput } from "../workers/files";
import type { WorkerContext, WorkerJob, WorkerResult } from "../workers/types";
import { loadToolConfig } from "./config";
import { locateTools } from "./detect";
import { executeToolAction } from "./run";
import type { ToolActionRequest } from "./types";

export function implicitThreeDRequest(job: WorkerJob): ToolActionRequest | null {
  if (!job.inputPath) return null;
  const ext = path.extname(job.inputPath).toLowerCase();
  if (ext === ".py") return { toolId: "blender-skills-headless", scriptPath: job.inputPath };
  if (ext === ".sculta") return { toolId: "sculta", scriptPath: job.inputPath };
  return null;
}

export async function delegateLocalTool(job: WorkerJob, context: WorkerContext, options: { optional?: boolean } = {}): Promise<WorkerResult | null> {
  const request = job.toolRequest;
  if (!request) return null;
  if (options.optional && context.demo) return null;
  const env = context.env ?? process.env;
  const config = await loadToolConfig(context.dataDir, env);
  const located = await locateTools({
    env,
    home: context.home,
    config,
    blenderPath: context.blenderPath,
    ffmpegPath: context.ffmpegPath,
  });
  const execution = await executeToolAction({
    dataDir: context.dataDir,
    request,
    config,
    located,
    locate: { env, home: context.home },
    demo: context.demo,
    gpuGuardUrl: context.gpuGuardUrl ?? "",
  });
  if (options.optional && (execution.simulated || !execution.plan.ok)) return null;
  const manifest = await writeJsonOutput(context.dataDir, job.module === "music" ? "music" : job.module === "video" ? "video" : "3d", `${job.id}-tool.json`, {
    jobId: job.id,
    toolId: request.toolId,
    simulated: execution.simulated,
    summary: execution.summary,
  });
  if (!execution.ok && execution.simulated) {
    return dryResult(execution.summary, execution.logs, manifest);
  }
  context.log(execution.summary);
  const outputs = [{ path: manifest, kind: "manifest", label: path.basename(manifest) }];
  if (execution.outputPath) outputs.push({ path: execution.outputPath, kind: request.toolId, label: path.basename(execution.outputPath) });
  return {
    ok: execution.ok,
    summary: execution.summary,
    logs: execution.logs,
    outputs,
    simulated: execution.simulated,
    aspect: request.toolId === "explainer-video" ? "16:9" : undefined,
    durationSec: request.durationSec,
  };
}
