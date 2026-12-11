import { accessSync, constants, mkdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";

function ensureWritable(dir: string): boolean {
  try {
    mkdirSync(dir, { recursive: true });
    accessSync(dir, constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

export function resolveStudioDataDir(): string {
  const override = process.env.AIE_STUDIO_DATA_DIR?.trim();
  if (override) {
    const resolved = path.resolve(override);
    ensureWritable(resolved);
    return resolved;
  }

  try {
    const home = os.homedir();
    if (home) {
      const preferred = path.join(home, ".aie-studio");
      if (ensureWritable(preferred)) return preferred;
    }
  } catch {
    // Fall through to a directory the process can actually write.
  }

  const repoLocal = path.resolve(process.cwd(), ".aie-studio");
  if (ensureWritable(repoLocal)) return repoLocal;
  const temporary = path.join(os.tmpdir(), "aie-studio");
  ensureWritable(temporary);
  return temporary;
}

export function settingsFilePath(): string {
  return path.join(resolveStudioDataDir(), "studio-settings.json");
}

export function stateFilePath(): string {
  return path.join(resolveStudioDataDir(), "studio-state.json");
}

export function tokenFilePath(): string {
  return path.join(resolveStudioDataDir(), "studio-api-token");
}
