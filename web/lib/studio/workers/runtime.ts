import { execFile, spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";

import type { WorkerContext } from "./types";

export type BinaryName = "ffmpeg" | "ffprobe" | "blender";

const BINARY_ENV: Record<BinaryName, string> = {
  ffmpeg: "AIE_FFMPEG_PATH",
  ffprobe: "AIE_FFPROBE_PATH",
  blender: "AIE_BLENDER_PATH",
};

export type BinaryEnv = Record<string, string | undefined>;

export type FindOnPath = (name: string) => Promise<string | null>;

export type CommandResult = {
  code: number;
  stdout: string;
  stderr: string;
};

export function runCommand(bin: string, args: string[], timeoutMs: number): Promise<CommandResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { shell: false, windowsHide: true });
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

export async function findOnPath(name: string): Promise<string | null> {
  const locator = process.platform === "win32" ? "where" : "which";
  try {
    const { stdout } = await execFileAsync(locator, [name], 4000);
    const line = stdout
      .split(/\r?\n/)
      .map((entry) => entry.trim())
      .find(Boolean);
    return line || null;
  } catch {
    return null;
  }
}

function execFileAsync(file: string, args: string[], timeout: number): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(file, args, { timeout, windowsHide: true }, (error, stdout, stderr) => {
      if (error) {
        reject(error);
        return;
      }
      resolve({ stdout: String(stdout), stderr: String(stderr) });
    });
  });
}

async function existingFile(target: string): Promise<string | null> {
  try {
    const stat = await fs.stat(target);
    return stat.isFile() ? target : null;
  } catch {
    return null;
  }
}

/**
 * Resolve an external binary.
 * A non-empty Workers setting wins, then the matching AIE_*_PATH variable, then PATH.
 * A non-empty value that is not a file stops the search so a typo does not silently pick another binary.
 * ffprobe with neither a setting nor AIE_FFPROBE_PATH is also taken from the directory of the resolved ffmpeg.
 */
export async function resolveBinary(
  name: string,
  override?: string,
  env: BinaryEnv = process.env,
  find: FindOnPath = findOnPath,
): Promise<string | null> {
  const settings = override?.trim() ?? "";
  if (settings) return existingFile(settings);
  const envKey = name === "ffmpeg" || name === "ffprobe" || name === "blender" ? BINARY_ENV[name] : undefined;
  const fromEnv = envKey ? (env[envKey]?.trim() ?? "") : "";
  if (fromEnv) return existingFile(fromEnv);
  if (name === "ffprobe") {
    const beside = await ffprobeBesideFfmpeg(env, find);
    if (beside) return beside;
  }
  return find(name);
}

async function ffprobeBesideFfmpeg(env: BinaryEnv, find: FindOnPath): Promise<string | null> {
  const ffmpeg = await resolveBinary("ffmpeg", undefined, env, find);
  if (!ffmpeg) return null;
  const dir = path.dirname(ffmpeg);
  for (const candidate of ["ffprobe", "ffprobe.exe"]) {
    const found = await existingFile(path.join(dir, candidate));
    if (found) return found;
  }
  return null;
}

export function resolveContextBinary(
  context: Pick<WorkerContext, "env" | "ffmpegPath" | "ffprobePath" | "blenderPath">,
  name: BinaryName,
): Promise<string | null> {
  const override = name === "blender" ? context.blenderPath : name === "ffprobe" ? context.ffprobePath : context.ffmpegPath;
  return resolveBinary(name, override, context.env ?? process.env);
}

export async function probeVersion(bin: string, args: string[]): Promise<string | null> {
  try {
    const result = await runCommand(bin, args, 5000);
    if (result.code !== 0 && !result.stdout && !result.stderr) return null;
    const text = `${result.stdout}\n${result.stderr}`.trim();
    return text.split(/\r?\n/).map((line) => line.trim()).find(Boolean) ?? null;
  } catch {
    return null;
  }
}

export async function statSignature(filePath: string): Promise<string> {
  const stat = await fs.stat(filePath);
  return `${stat.size}:${Math.round(stat.mtimeMs)}`;
}

export async function detectGpuLabel(): Promise<string> {
  try {
    const result = await runCommand("nvidia-smi", ["--query-gpu=name", "--format=csv,noheader"], 3000);
    const name = result.stdout
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find(Boolean);
    if (result.code === 0 && name) return name;
  } catch {
    // A missing GPU tool is a normal PC setup. The label stays generic.
  }
  return "Local GPU";
}
