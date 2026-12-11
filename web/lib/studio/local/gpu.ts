import { execFile } from "node:child_process";

export const NVIDIA_SMI_TIMEOUT_MS = 1500;

export const NVIDIA_SMI_ARGS = [
  "--query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu",
  "--format=csv,noheader,nounits",
] as const;

export type GpuSource = "nvidia-smi" | "cpu" | "demo";

export type GpuReport = {
  available: boolean;
  name: string;
  util: number;
  memoryUsedMb: number | null;
  memoryTotalMb: number | null;
  temperatureC: number | null;
  source: GpuSource;
};

export type CommandResult = {
  ok: boolean;
  stdout: string;
  stderr: string;
  errorCode?: string;
};

export type CommandRunner = (command: string, args: readonly string[], timeoutMs: number) => Promise<CommandResult>;

export function formatGpuName(raw: string): string {
  const cleaned = raw.replace(/\s+/g, " ").trim();
  if (!cleaned) return "CPU Only";
  const index = cleaned.search(/\b(RTX|GTX|RX|Arc)\b/i);
  if (index >= 0) return cleaned.slice(index);
  return cleaned;
}

function parseMetric(value: string): number | null {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

function clampUtil(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function parseNvidiaSmiCsv(stdout: string): Omit<GpuReport, "available" | "source"> | null {
  const line = stdout
    .split(/\r?\n/)
    .map((entry) => entry.trim())
    .find((entry) => entry.length > 0 && !entry.startsWith("#"));
  if (!line) return null;
  const parts = line.split(",").map((part) => part.trim().replace(/^"|"$/g, ""));
  if (parts.length < 5) return null;
  const [rawName, rawUtil, rawUsed, rawTotal, rawTemp] = parts;
  const name = formatGpuName(rawName);
  if (!name || name === "CPU Only") return null;
  const util = parseMetric(rawUtil);
  return {
    name,
    util: util === null ? 0 : clampUtil(util),
    memoryUsedMb: parseMetric(rawUsed),
    memoryTotalMb: parseMetric(rawTotal),
    temperatureC: parseMetric(rawTemp),
  };
}

export function cpuGpuReport(): GpuReport {
  return {
    available: false,
    name: "CPU Only",
    util: 0,
    memoryUsedMb: null,
    memoryTotalMb: null,
    temperatureC: null,
    source: "cpu",
  };
}

export function demoGpuReport(): GpuReport {
  return {
    available: false,
    name: "Demo GPU",
    util: 67,
    memoryUsedMb: null,
    memoryTotalMb: null,
    temperatureC: null,
    source: "demo",
  };
}

export function defaultCommandRunner(command: string, args: readonly string[], timeoutMs: number): Promise<CommandResult> {
  return new Promise((resolve) => {
    execFile(
      command,
      [...args],
      { timeout: timeoutMs, windowsHide: true, maxBuffer: 1024 * 1024 },
      (error, stdout, stderr) => {
        const coded = error as NodeJS.ErrnoException | null;
        resolve({
          ok: !error,
          stdout: String(stdout ?? ""),
          stderr: String(stderr ?? ""),
          errorCode: coded?.code ? String(coded.code) : error ? "error" : undefined,
        });
      },
    );
  });
}

export async function probeGpu(runner: CommandRunner = defaultCommandRunner, timeoutMs = NVIDIA_SMI_TIMEOUT_MS): Promise<GpuReport> {
  try {
    const result = await runner("nvidia-smi", NVIDIA_SMI_ARGS, timeoutMs);
    if (!result.ok) return cpuGpuReport();
    const parsed = parseNvidiaSmiCsv(result.stdout);
    if (!parsed) return cpuGpuReport();
    return { available: true, source: "nvidia-smi", ...parsed };
  } catch {
    return cpuGpuReport();
  }
}
