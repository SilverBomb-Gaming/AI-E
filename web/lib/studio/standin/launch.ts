import path from "node:path";

import { isInsideDir } from "../paths";
import type { EnvMap } from "../tools/types";

export const STANDIN_PREVIEW_NAME = "preview.mp4";

export const STANDIN_OUTPUTS: Record<string, string> = {
  "preview.mp4": "video/mp4",
  "plan.json": "application/json; charset=utf-8",
  "scene.py": "text/plain; charset=utf-8",
  "standin_lib.py": "text/plain; charset=utf-8",
  "prompt.txt": "text/plain; charset=utf-8",
};

export type StandinLaunch = {
  command: string;
  args: string[];
  cwd: string;
  env: EnvMap;
  timeoutMs: number;
};

const JOB_ID = /^[a-z0-9][a-z0-9_-]{0,48}$/;

export function standinJobDir(dataDir: string, jobId: string): string {
  const id = jobId.trim().toLowerCase();
  if (!JOB_ID.test(id)) throw new Error("unsafe stand-in job id");
  const root = path.resolve(dataDir, "outputs", "standin");
  const full = path.resolve(root, id);
  if (!isInsideDir(root, full) || path.basename(full) !== id) throw new Error("unsafe stand-in job id");
  return full;
}

export function resolveStandinOutput(dataDir: string, jobId: string, name: string): string | null {
  if (!Object.prototype.hasOwnProperty.call(STANDIN_OUTPUTS, name)) return null;
  let dir: string;
  try {
    dir = standinJobDir(dataDir, jobId);
  } catch {
    return null;
  }
  const full = path.resolve(dir, name);
  if (!isInsideDir(dir, full) || path.basename(full) !== name) return null;
  return full;
}

export function buildStandinLaunch(input: {
  blender: string;
  scriptPath: string;
  outputDir: string;
  cyclesDevice: "CPU" | "GPU";
  baseEnv?: EnvMap;
}): StandinLaunch | { error: string } {
  const base = path.basename(input.blender).toLowerCase();
  if (base === "find_blender.sh" || base === "stitch.sh") {
    return { error: "AI-E launches the blender program directly and does not run find_blender.sh or stitch.sh." };
  }
  if (path.resolve(input.scriptPath) !== path.resolve(input.outputDir, "scene.py")) {
    return { error: "The stand-in script must be scene.py inside the job folder." };
  }
  const priorPath = input.baseEnv?.PYTHONPATH?.trim();
  const pythonPath = priorPath ? `${input.outputDir}${path.delimiter}${priorPath}` : input.outputDir;
  return {
    command: input.blender,
    args: ["-b", "--factory-startup", "-P", input.scriptPath],
    cwd: input.outputDir,
    env: {
      ...(input.baseEnv ?? {}),
      PYTHONUTF8: "1",
      PYTHONPATH: pythonPath,
      AIE_STANDIN_DIR: input.outputDir,
      AIE_STANDIN_CYCLES: input.cyclesDevice === "GPU" ? "GPU" : "CPU",
    },
    timeoutMs: 180000,
  };
}
