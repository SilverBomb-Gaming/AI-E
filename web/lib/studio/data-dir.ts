import { AsyncLocalStorage } from "node:async_hooks";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const DIR_NAME = ".aie-studio";

export type DataDirOptions = {
  env?: Record<string, string | undefined>;
  cwd?: string;
  home?: string;
  tmp?: string;
};

const dataDirStore = new AsyncLocalStorage<string>();
let dataDirOverride: string | null = null;

export function setStudioDataDirForTests(dir: string | null): void {
  dataDirOverride = dir;
}

export function withStudioDataDir<T>(dir: string, fn: () => Promise<T>): Promise<T> {
  return dataDirStore.run(dir, fn);
}

export function studioDataDir(): string {
  const stored = dataDirStore.getStore();
  if (stored) return stored;
  if (dataDirOverride) return dataDirOverride;
  return resolveStudioDataDir();
}

export function isStudioDemo(env: Record<string, string | undefined> = process.env): boolean {
  if (flagOn(env.AIE_STUDIO_FORCE_DEMO) || flagOn(env.AIE_FORCE_DEMO)) return true;
  return env.VERCEL === "1";
}

function flagOn(value: string | undefined): boolean {
  const raw = (value ?? "").trim().toLowerCase();
  return raw === "1" || raw === "true" || raw === "yes";
}

function canUse(dir: string): boolean {
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.accessSync(dir, fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

export function resolveStudioDataDir(options: DataDirOptions = {}): string {
  const env = options.env ?? process.env;
  const override = env.AIE_STUDIO_DATA_DIR?.trim();
  if (override) return path.resolve(override);

  const home = options.home ?? os.homedir();
  if (home) {
    const homeDir = path.join(home, DIR_NAME);
    if (canUse(homeDir)) return homeDir;
  }

  const cwd = options.cwd ?? process.cwd();
  const local = path.resolve(cwd, DIR_NAME);
  if (canUse(local)) return local;

  if (path.basename(cwd) === "web") {
    const parentLocal = path.resolve(cwd, "..", DIR_NAME);
    if (canUse(parentLocal)) return parentLocal;
  }

  const tmp = path.join(options.tmp ?? os.tmpdir(), "aie-studio");
  fs.mkdirSync(tmp, { recursive: true });
  return tmp;
}
