import fs from "node:fs/promises";
import path from "node:path";

import { assertInputInside, safeOutputPath } from "../paths";
import { dryResult, readImageSize, writeJsonOutput } from "./files";
import { resolveContextBinary, runCommand, statSignature } from "./runtime";
import type { StudioWorkerAdapter, WorkerContext, WorkerJob, WorkerResult } from "./types";

const MAX_COPY = 25 * 1024 * 1024;

export const imageWorker: StudioWorkerAdapter = {
  id: "image",
  module: "image",
  label: "Image Worker",
  async checkAvailability() {
    return {
      available: true,
      detail: "Image previews use Node file tools. Originals are copied, never modified. ffmpeg is optional for a smaller preview.",
    };
  },
  execute(job, context) {
    return runImage(job, context);
  },
};

async function runImage(job: WorkerJob, context: WorkerContext): Promise<WorkerResult> {
  const logs: string[] = [];
  if (!job.inputPath) {
    const summary = "Image worker test. No source file was attached, so nothing was modified.";
    logs.push(summary);
    const manifest = await writeJsonOutput(context.dataDir, "image", `${job.id}-dry-run.json`, {
      jobId: job.id,
      simulated: true,
      summary,
    });
    return dryResult(summary, logs, manifest);
  }

  if (job.watchFolderPath) assertInputInside(job.inputPath, job.watchFolderPath);
  const before = await fs.readFile(job.inputPath);
  const beforeStat = await statSignature(job.inputPath);
  const header = before.subarray(0, Math.min(before.length, 512 * 1024));
  const size = readImageSize(header);
  const resolution = size ? `${size.width}×${size.height}` : "unknown";
  logs.push(`Inspected ${path.basename(job.inputPath)} · ${before.length} bytes · ${resolution}`);

  const ext = path.extname(job.inputPath).toLowerCase().replace(/[^a-z0-9.]/g, "") || ".img";
  const preview = safeOutputPath(context.dataDir, "image", `${job.id}-preview${ext}`);
  await fs.mkdir(path.dirname(preview), { recursive: true });

  const ffmpeg = context.demo ? null : await resolveContextBinary(context, "ffmpeg");
  let simulated = false;
  if (ffmpeg && size && size.width > 1280) {
    const scaled = safeOutputPath(context.dataDir, "image", `${job.id}-preview.jpg`);
    const result = await runCommand(ffmpeg, ["-y", "-i", job.inputPath, "-vf", "scale=1280:-2", scaled], 20000);
    logs.push(`ffmpeg resize exit ${result.code}`);
    if (result.code !== 0) {
      await fs.copyFile(job.inputPath, preview);
      logs.push("Resize failed. Wrote a full preview copy instead.");
    }
  } else if (before.length > MAX_COPY) {
    simulated = true;
    logs.push("File is larger than the preview copy limit. Metadata was recorded and the original was left in place.");
    const manifest = await writeJsonOutput(context.dataDir, "image", `${job.id}-meta.json`, {
      jobId: job.id,
      bytes: before.length,
      resolution,
      copied: false,
    });
    const after = await fs.readFile(job.inputPath);
    if (!after.equals(before) || (await statSignature(job.inputPath)) !== beforeStat) {
      throw new Error("source image changed during inspection");
    }
    return dryResult(`Image metadata recorded (${resolution}). Original untouched.`, logs, manifest, { resolution, simulated: true });
  } else {
    await fs.copyFile(job.inputPath, preview);
    logs.push(`Preview copy written to ${path.basename(preview)}`);
  }

  const after = await fs.readFile(job.inputPath);
  if (!after.equals(before)) throw new Error("source image changed during the pass");

  const outputPath = (await exists(safeOutputPath(context.dataDir, "image", `${job.id}-preview.jpg`)))
    ? safeOutputPath(context.dataDir, "image", `${job.id}-preview.jpg`)
    : preview;
  const summary = `Image preview stored locally (${resolution}). Original untouched.`;
  context.log(summary);
  return {
    ok: true,
    summary,
    logs,
    outputs: [{ path: outputPath, kind: "preview", label: path.basename(outputPath) }],
    simulated,
    resolution,
    aspect: "source",
  };
}

async function exists(file: string): Promise<boolean> {
  try {
    await fs.stat(file);
    return true;
  } catch {
    return false;
  }
}
