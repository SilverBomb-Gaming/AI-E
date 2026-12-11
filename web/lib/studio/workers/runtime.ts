import { execFile, spawn } from "node:child_process";
import fs from "node:fs/promises";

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

export async function resolveBinary(name: string, override?: string): Promise<string | null> {
  const custom = override?.trim();
  if (custom) {
    try {
      const stat = await fs.stat(custom);
      if (!stat.isFile()) return null;
      return custom;
    } catch {
      return null;
    }
  }
  return findOnPath(name);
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
