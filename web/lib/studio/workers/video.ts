import fs from "node:fs/promises";
import path from "node:path";

import { assertInputInside, safeOutputPath } from "../paths";
import { delegateLocalTool } from "../tools/delegate";
import { dryResult, writeJsonOutput } from "./files";
import { probeVersion, resolveContextBinary, runCommand, statSignature } from "./runtime";
import type { StudioWorkerAdapter, WorkerContext, WorkerJob, WorkerResult } from "./types";

const MISSING = "ffmpeg not detected. Set the ffmpeg path in Workers, or set AIE_FFMPEG_PATH, or install ffmpeg on PATH. AI-E does not bundle ffmpeg. Simulated dry-run is available.";

async function ffmpegBin(context: WorkerContext): Promise<string | null> {
  return resolveContextBinary(context, "ffmpeg");
}

async function ffprobeBin(context: WorkerContext): Promise<string | null> {
  return resolveContextBinary(context, "ffprobe");
}

export const videoWorker: StudioWorkerAdapter = {
  id: "video",
  module: "video",
  label: "Video Worker",
  async checkAvailability(context) {
    const bin = await ffmpegBin(context);
    if (!bin) return { available: false, detail: MISSING };
    const version = await probeVersion(bin, ["-version"]);
    if (!version || !/ffmpeg/i.test(version)) return { available: false, detail: MISSING };
    const probe = await ffprobeBin(context);
    const probeNote = probe ? "ffprobe detected" : "ffprobe not detected";
    return { available: true, detail: `${version} · ${probeNote}` };
  },
  execute(job, context) {
    return runVideo(job, context);
  },
};

async function runVideo(job: WorkerJob, context: WorkerContext): Promise<WorkerResult> {
  if (job.toolRequest) {
    const delegated = await delegateLocalTool(job, context);
    if (delegated) return delegated;
  }
  const logs: string[] = [];
  const bin = await ffmpegBin(context);
  const probe = await ffprobeBin(context);
  if (context.demo || !bin || !job.inputPath) {
    const reason = context.demo
      ? "Demo mode uses a simulated video dry-run and does not launch ffmpeg."
      : !bin
        ? MISSING
        : "No source video was attached. Nothing on disk was modified.";
    logs.push(reason);
    context.log(reason);
    const manifest = await writeJsonOutput(context.dataDir, "video", `${job.id}-dry-run.json`, {
      jobId: job.id,
      simulated: true,
      reason,
      input: job.inputPath ? path.basename(job.inputPath) : null,
    });
    return dryResult(reason, logs, manifest);
  }

  if (job.watchFolderPath) assertInputInside(job.inputPath, job.watchFolderPath);
  const before = await statSignature(job.inputPath);
  const preview = safeOutputPath(context.dataDir, "video", `${job.id}-preview.mp4`);
  const thumb = safeOutputPath(context.dataDir, "video", `${job.id}-thumb.jpg`);
  await fs.mkdir(path.dirname(preview), { recursive: true });

  let resolution: string | undefined;
  let durationSec: number | undefined;
  if (probe) {
    const probed = await runCommand(
      probe,
      ["-v", "error", "-show_entries", "format=duration:stream=width,height,codec_type", "-of", "json", job.inputPath],
      15000,
    );
    logs.push(probed.stdout.trim() || probed.stderr.trim() || "ffprobe returned no text");
    try {
      const parsed = JSON.parse(probed.stdout) as {
        streams?: { codec_type?: string; width?: number; height?: number }[];
        format?: { duration?: string };
      };
      const video = parsed.streams?.find((stream) => stream.codec_type === "video") ?? parsed.streams?.[0];
      if (video?.width && video?.height) resolution = `${video.width}×${video.height}`;
      if (parsed.format?.duration) durationSec = Number(parsed.format.duration);
    } catch {
      logs.push("ffprobe output was not json");
    }
  } else {
    logs.push("ffprobe not detected; duration and resolution were not probed");
  }

  const transcode = await runCommand(
    bin,
    ["-y", "-i", job.inputPath, "-t", "8", "-vf", "scale=640:-2", "-c:v", "libx264", "-preset", "veryfast", "-crf", "28", "-an", preview],
    45000,
  );
  logs.push(`ffmpeg preview exit ${transcode.code}`);
  if (transcode.stderr) logs.push(transcode.stderr.split(/\r?\n/).slice(-4).join(" "));
  const thumbResult = await runCommand(bin, ["-y", "-ss", "0.5", "-i", job.inputPath, "-frames:v", "1", thumb], 20000);
  logs.push(`ffmpeg thumbnail exit ${thumbResult.code}`);

  const after = await statSignature(job.inputPath);
  if (after !== before) {
    throw new Error("source video changed during the pass");
  }

  const outputs = [];
  if (transcode.code === 0) outputs.push({ path: preview, kind: "preview", label: path.basename(preview) });
  if (thumbResult.code === 0) outputs.push({ path: thumb, kind: "thumbnail", label: path.basename(thumb) });
  if (outputs.length === 0) {
    return {
      ok: false,
      summary: "ffmpeg ran but did not write a preview. The source file was left untouched.",
      logs,
      outputs: [],
      simulated: false,
      resolution,
      durationSec,
    };
  }
  const summary = `Video preview written beside the studio data directory. Source left untouched.${resolution ? ` ${resolution}.` : ""}`;
  context.log(summary);
  return {
    ok: true,
    summary,
    logs,
    outputs,
    simulated: false,
    resolution,
    aspect: "16:9",
    durationSec,
  };
}
