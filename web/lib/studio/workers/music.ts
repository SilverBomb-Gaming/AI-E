import path from "node:path";

import { assertInputInside } from "../paths";
import { delegateLocalTool } from "../tools/delegate";
import { dryResult, writeJsonOutput } from "./files";
import { probeVersion, resolveBinary, runCommand, statSignature } from "./runtime";
import type { StudioWorkerAdapter, WorkerContext, WorkerJob, WorkerResult } from "./types";

const MISSING = "ffmpeg not detected. Install ffmpeg on PATH to probe audio metadata and waveforms. AI-E does not bundle ffmpeg. A simulated dry-run was recorded instead.";

export const musicWorker: StudioWorkerAdapter = {
  id: "music",
  module: "music",
  label: "Music Worker",
  async checkAvailability(context) {
    const bin = await resolveBinary("ffmpeg", context.ffmpegPath);
    if (!bin) return { available: false, detail: "ffmpeg not detected. Install ffmpeg on PATH for audio metadata. AI-E does not bundle ffmpeg." };
    const version = await probeVersion(bin, ["-version"]);
    if (!version || !/ffmpeg/i.test(version)) {
      return { available: false, detail: "ffmpeg not detected. Install ffmpeg on PATH for audio metadata. AI-E does not bundle ffmpeg." };
    }
    return { available: true, detail: version };
  },
  execute(job, context) {
    return runMusic(job, context);
  },
};

async function runMusic(job: WorkerJob, context: WorkerContext): Promise<WorkerResult> {
  if (job.toolRequest?.toolId === "sfx-skill") {
    const delegated = await delegateLocalTool(job, context);
    if (delegated) return delegated;
  }
  const logs: string[] = [];
  const bin = context.demo ? null : await resolveBinary("ffprobe", context.ffprobePath);
  const ffmpeg = context.demo ? null : await resolveBinary("ffmpeg", context.ffmpegPath);
  const probe = bin ?? ffmpeg;
  if (!probe || !job.inputPath || context.demo) {
    const reason = context.demo
      ? "Demo mode records a simulated music dry-run and does not launch ffmpeg."
      : !probe
        ? MISSING
        : "No audio file was attached. Nothing on disk was modified.";
    logs.push(reason);
    const manifest = await writeJsonOutput(context.dataDir, "music", `${job.id}-dry-run.json`, {
      jobId: job.id,
      simulated: true,
      reason,
      input: job.inputPath ? path.basename(job.inputPath) : null,
    });
    return dryResult(reason, logs, manifest);
  }

  if (job.watchFolderPath) assertInputInside(job.inputPath, job.watchFolderPath);
  const before = await statSignature(job.inputPath);
  const probed = await runCommand(
    probe,
    ["-v", "error", "-show_entries", "format=duration,format_name:stream=codec_type,codec_name,sample_rate,channels", "-of", "json", job.inputPath],
    15000,
  );
  logs.push(probed.stdout.trim() || probed.stderr.trim() || "probe returned no text");
  const after = await statSignature(job.inputPath);
  if (after !== before) throw new Error("source audio changed during the pass");

  let durationSec: number | undefined;
  let summary = "Audio metadata probed. Source left untouched.";
  try {
    const parsed = JSON.parse(probed.stdout) as { format?: { duration?: string; format_name?: string } };
    if (parsed.format?.duration) durationSec = Number(parsed.format.duration);
    if (parsed.format?.format_name) summary = `Audio ${parsed.format.format_name} probed. Source left untouched.`;
  } catch {
    logs.push("probe output was not json");
  }
  const manifest = await writeJsonOutput(context.dataDir, "music", `${job.id}-probe.json`, {
    jobId: job.id,
    simulated: false,
    summary,
    probe: probed.stdout.slice(0, 4000),
  });
  context.log(summary);
  return {
    ok: probed.code === 0,
    summary,
    logs,
    outputs: [{ path: manifest, kind: "probe", label: path.basename(manifest) }],
    simulated: false,
    durationSec,
    resolution: "48 kHz",
    aspect: "stereo",
  };
}
