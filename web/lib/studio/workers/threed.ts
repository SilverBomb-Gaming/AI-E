import path from "node:path";

import { assertInputInside } from "../paths";
import { delegateLocalTool, implicitThreeDRequest } from "../tools/delegate";
import { dryResult, writeJsonOutput } from "./files";
import { probeVersion, resolveBinary, runCommand, statSignature } from "./runtime";
import type { StudioWorkerAdapter, WorkerContext, WorkerJob, WorkerResult } from "./types";

const MISSING = "blender not detected. Install Blender and ensure blender is on PATH, or set a binary path in Workers. AI-E does not bundle Blender. A simulated dry-run was recorded instead.";

export const threeDWorker: StudioWorkerAdapter = {
  id: "3d",
  module: "3d",
  label: "3D Worker",
  async checkAvailability(context) {
    const bin = await resolveBinary("blender", context.blenderPath);
    if (!bin) return { available: false, detail: "blender not detected. Install Blender and ensure blender is on PATH. AI-E does not bundle Blender." };
    const version = await probeVersion(bin, ["--version"]);
    if (!version || !/blender/i.test(version)) {
      return { available: false, detail: "blender not detected. Install Blender and ensure blender is on PATH. AI-E does not bundle Blender." };
    }
    return { available: true, detail: version };
  },
  execute(job, context) {
    return runThreeD(job, context);
  },
};

async function runThreeD(job: WorkerJob, context: WorkerContext): Promise<WorkerResult> {
  const implicit = job.toolRequest ? null : implicitThreeDRequest(job);
  if (job.toolRequest || implicit) {
    const delegated = await delegateLocalTool({ ...job, toolRequest: job.toolRequest ?? implicit ?? undefined }, context, { optional: !job.toolRequest });
    if (delegated) return delegated;
  }
  const logs: string[] = [];
  const bin = context.demo ? null : await resolveBinary("blender", context.blenderPath);
  if (!bin || context.demo) {
    const reason = context.demo ? "Demo mode records a simulated 3D dry-run and does not launch Blender." : MISSING;
    logs.push(reason);
    const manifest = await writeJsonOutput(context.dataDir, "3d", `${job.id}-dry-run.json`, {
      jobId: job.id,
      simulated: true,
      reason,
      input: job.inputPath ? path.basename(job.inputPath) : null,
    });
    return dryResult(reason, logs, manifest);
  }

  let summary = "Blender is available. No scene file was attached, so nothing was opened.";
  if (job.inputPath) {
    if (job.watchFolderPath) assertInputInside(job.inputPath, job.watchFolderPath);
    const before = await statSignature(job.inputPath);
    if (path.extname(job.inputPath).toLowerCase() === ".blend") {
      const inspected = await runCommand(
        bin,
        ["-b", job.inputPath, "--factory-startup", "--python-expr", "import bpy; print('AIE_OBJECTS', len(bpy.data.objects))"],
        20000,
      );
      logs.push(inspected.stdout.trim() || inspected.stderr.trim() || "blender returned no text");
      const match = inspected.stdout.match(/AIE_OBJECTS\s+(\d+)/);
      summary = match
        ? `Blender inspected the scene (${match[1]} objects). The source file was not saved.`
        : "Blender ran a bounded inspect. The source file was not saved.";
    } else {
      const version = await probeVersion(bin, ["--version"]);
      logs.push(version ?? "blender --version returned no text");
      summary = `Blender is available. ${path.basename(job.inputPath)} was not a .blend file, so it was left untouched.`;
    }
    const after = await statSignature(job.inputPath);
    if (after !== before) throw new Error("source scene changed during the pass");
  } else {
    const version = await probeVersion(bin, ["--version"]);
    logs.push(version ?? "blender --version returned no text");
    summary = version ? `${version}. No scene was opened.` : summary;
  }

  const extraOutputs: { path: string; kind: string; label: string }[] = [];
  if (job.inputPath && path.extname(job.inputPath).toLowerCase() === ".blend") {
    const beforeAudit = await statSignature(job.inputPath);
    try {
      const audit = await delegateLocalTool(
        { ...job, toolRequest: { toolId: "blender-agent-skills", blendPath: job.inputPath } },
        context,
        { optional: true },
      );
      if (audit) {
        logs.push(...audit.logs);
        summary = `${summary} ${audit.summary}`.trim();
        extraOutputs.push(...audit.outputs);
      }
    } catch {
      logs.push("Scene audit was skipped because the optional tool check failed.");
    }
    const afterAudit = await statSignature(job.inputPath);
    if (afterAudit !== beforeAudit) throw new Error("source scene changed during the pass");
  }

  const manifest = await writeJsonOutput(context.dataDir, "3d", `${job.id}-inspect.json`, {
    jobId: job.id,
    simulated: false,
    summary,
  });
  context.log(summary);
  return {
    ok: true,
    summary,
    logs,
    outputs: [{ path: manifest, kind: "inspect", label: path.basename(manifest) }, ...extraOutputs],
    simulated: false,
    resolution: "scene",
    aspect: "3d",
  };
}
