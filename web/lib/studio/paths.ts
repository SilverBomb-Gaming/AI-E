import path from "node:path";

export function isInsideDir(root: string, target: string): boolean {
  const resolvedRoot = path.resolve(root);
  const resolvedTarget = path.resolve(target);
  const relative = path.relative(resolvedRoot, resolvedTarget);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

export function resolveWatchFolder(dataDir: string, folderPath: string): string {
  const trimmed = folderPath.trim();
  if (!trimmed) return path.resolve(dataDir);
  if (path.isAbsolute(trimmed)) return path.resolve(trimmed);
  return path.resolve(dataDir, trimmed);
}

export function displayRelative(dataDir: string, filePath: string): string {
  const relative = path.relative(path.resolve(dataDir), path.resolve(filePath));
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) return path.basename(filePath);
  return relative.split(path.sep).join("/");
}

export function safeOutputPath(dataDir: string, module: string, fileName: string): string {
  const folder = path.resolve(dataDir, "outputs", sanitizeSegment(module));
  const base = path.basename(fileName).replace(/[^a-zA-Z0-9._-]/g, "_");
  if (!base || base === "." || base === "..") {
    throw new Error("unsafe output path");
  }
  const full = path.resolve(folder, base);
  if (!isInsideDir(folder, full)) throw new Error("unsafe output path");
  return full;
}

export function sanitizeSegment(value: string): string {
  const cleaned = value.toLowerCase().replace(/[^a-z0-9_-]/g, "");
  return cleaned || "custom";
}

export function assertInputInside(inputPath: string, watchFolderPath: string): void {
  if (!isInsideDir(watchFolderPath, inputPath)) {
    throw new Error("input is outside the allowed watch folder");
  }
}
