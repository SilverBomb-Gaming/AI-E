import { readdir, realpath, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { INITIAL_CAPTURES } from "../catalog";
import type { Capture, CaptureKind, CaptureStatus } from "../types";
import { formatBytes } from "../format";
import { moduleEnabled, type StudioSettings, type WatchFolder, type WatchModule } from "./settings";

export const MEDIA_EXTENSIONS = new Set([
  ".mp4",
  ".webm",
  ".mov",
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".wav",
  ".mp3",
  ".glb",
]);

const MAX_DEPTH = 2;
const MAX_FILES = 200;

export type ReviewDecision = {
  status: "pending" | "approved" | "revise";
  note?: string;
  updatedAt: string;
};

export type WatchHit = {
  id: string;
  name: string;
  ext: string;
  module: WatchModule;
  bytes: number;
  modifiedMs: number;
};

const CONTENT_TYPES: Record<string, string> = {
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".wav": "audio/wav",
  ".mp3": "audio/mpeg",
  ".glb": "model/gltf-binary",
};

export function contentTypeFor(ext: string): string {
  return CONTENT_TYPES[ext.toLowerCase()] ?? "application/octet-stream";
}

export function expandUserPath(input: string): string {
  const trimmed = input.trim();
  if (trimmed === "~") return os.homedir();
  if (trimmed.startsWith("~/") || trimmed.startsWith("~\\")) {
    return path.join(os.homedir(), trimmed.slice(2));
  }
  return path.resolve(trimmed);
}

export function encodeMediaId(folderId: string, relativePosix: string): string {
  return Buffer.from(JSON.stringify({ f: folderId, r: relativePosix }), "utf8").toString("base64url");
}

export function decodeMediaId(id: string): { folderId: string; relativePosix: string } | null {
  if (!id || id.length > 2048) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(id, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const folderId = (parsed as { f?: unknown }).f;
  const relativePosix = (parsed as { r?: unknown }).r;
  if (typeof folderId !== "string" || typeof relativePosix !== "string") return null;
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(folderId)) return null;
  if (!relativePosix || relativePosix.length > 2048 || relativePosix.includes("\0")) return null;
  if (path.isAbsolute(relativePosix)) return null;
  const segments = relativePosix.split("/");
  if (segments.some((segment) => !segment || segment === "." || segment === "..")) return null;
  return { folderId, relativePosix };
}

function moduleKind(moduleName: WatchModule): CaptureKind {
  if (moduleName === "music") return "audio";
  if (moduleName === "image") return "image";
  if (moduleName === "3d") return "3d";
  return "video";
}

function kindForFile(ext: string, moduleName: WatchModule): CaptureKind {
  if (ext === ".png" || ext === ".jpg" || ext === ".jpeg" || ext === ".webp") return "image";
  if (ext === ".wav" || ext === ".mp3") return "audio";
  if (ext === ".glb") return "3d";
  if (ext === ".mp4" || ext === ".webm" || ext === ".mov") return "video";
  return moduleKind(moduleName);
}

function moduleBadge(moduleName: WatchModule): string {
  if (moduleName === "music") return "AUDIO";
  if (moduleName === "image") return "STILL";
  if (moduleName === "3d") return "SCENE";
  return "VIDEO";
}

async function contained(rootReal: string, candidate: string): Promise<string | null> {
  try {
    const real = await realpath(candidate);
    const relative = path.relative(rootReal, real);
    if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) return null;
    return real;
  } catch {
    return null;
  }
}

async function walkFolder(folder: WatchFolder, rootReal: string, directory: string, depth: number, hits: WatchHit[]): Promise<void> {
  if (hits.length >= MAX_FILES || depth > MAX_DEPTH) return;
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (hits.length >= MAX_FILES) return;
    if (entry.name.startsWith(".")) continue;
    if (entry.isSymbolicLink()) continue;
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (depth < MAX_DEPTH) await walkFolder(folder, rootReal, absolute, depth + 1, hits);
      continue;
    }
    if (!entry.isFile()) continue;
    const ext = path.extname(entry.name).toLowerCase();
    if (!MEDIA_EXTENSIONS.has(ext)) continue;
    const real = await contained(rootReal, absolute);
    if (!real) continue;
    let info;
    try {
      info = await stat(real);
    } catch {
      continue;
    }
    if (!info.isFile()) continue;
    const relativePosix = path.relative(rootReal, real).split(path.sep).join("/");
    hits.push({
      id: encodeMediaId(folder.id, relativePosix),
      name: entry.name,
      ext,
      module: folder.module,
      bytes: info.size,
      modifiedMs: info.mtimeMs,
    });
  }
}

export async function scanWatchFolders(settings: StudioSettings): Promise<WatchHit[]> {
  const hits: WatchHit[] = [];
  for (const folder of settings.watchFolders) {
    if (!moduleEnabled(settings, folder.module)) continue;
    const expanded = expandUserPath(folder.path);
    let rootReal: string;
    try {
      rootReal = await realpath(expanded);
      const info = await stat(rootReal);
      if (!info.isDirectory()) continue;
    } catch {
      continue;
    }
    await walkFolder(folder, rootReal, rootReal, 0, hits);
  }
  hits.sort((left, right) => right.modifiedMs - left.modifiedMs || left.name.localeCompare(right.name));
  return hits.slice(0, MAX_FILES);
}

export async function resolveWatchMedia(id: string, folders: WatchFolder[]): Promise<{ filePath: string; ext: string } | null> {
  const decoded = decodeMediaId(id);
  if (!decoded) return null;
  const folder = folders.find((entry) => entry.id === decoded.folderId);
  if (!folder) return null;
  let rootReal: string;
  try {
    rootReal = await realpath(expandUserPath(folder.path));
  } catch {
    return null;
  }
  const absolute = path.resolve(rootReal, ...decoded.relativePosix.split("/"));
  const real = await contained(rootReal, absolute);
  if (!real) return null;
  const ext = path.extname(real).toLowerCase();
  if (!MEDIA_EXTENSIONS.has(ext)) return null;
  try {
    const info = await stat(real);
    if (!info.isFile()) return null;
  } catch {
    return null;
  }
  return { filePath: real, ext };
}

function decisionStatus(decision: ReviewDecision | undefined): { status: CaptureStatus; note?: string } {
  if (!decision || decision.status === "pending") return { status: "pending" };
  if (decision.status === "approved") return { status: "approved" };
  return { status: "revision", note: decision.note };
}

export function hitToCapture(hit: WatchHit, decision?: ReviewDecision): Capture {
  const review = decisionStatus(decision);
  const kind = kindForFile(hit.ext, hit.module);
  return {
    id: hit.id,
    code: hit.name,
    title: hit.name,
    kind,
    badge: moduleBadge(hit.module),
    resolution: formatBytes(hit.bytes),
    aspect: hit.ext.replace(".", "").toUpperCase(),
    fps: "—",
    playheadSec: 0,
    durationSec: kind === "image" ? 8 : kind === "audio" ? 0 : 0,
    status: review.status,
    frame: "50% 50%",
    visual: kind === "audio" ? "waveform" : "still",
    note: review.note,
    mediaUrl: `/api/studio/media?id=${encodeURIComponent(hit.id)}`,
    source: "local",
  };
}

export function demoCaptures(decisions: Record<string, ReviewDecision>): Capture[] {
  return INITIAL_CAPTURES.map((capture) => {
    const review = decisionStatus(decisions[capture.id]);
    return {
      ...capture,
      status: review.status,
      note: review.note ?? capture.note,
      source: "demo" as const,
    };
  });
}

export function isHostedDemoEnvironment(): boolean {
  const force = (process.env.AIE_STUDIO_FORCE_DEMO ?? "").trim().toLowerCase();
  if (force === "1" || force === "true" || force === "yes") return true;
  return Boolean(process.env.VERCEL);
}

export async function loadWatchlist(settings: StudioSettings, decisions: Record<string, ReviewDecision>): Promise<{
  source: "local" | "demo";
  captures: Capture[];
  guidance: string | null;
}> {
  if (isHostedDemoEnvironment()) {
    return {
      source: "demo",
      captures: demoCaptures(decisions),
      guidance: "This hosted preview has no local folders. Run AI-E Studio on your PC and add watch folders in Settings.",
    };
  }
  if (settings.watchFolders.length === 0) {
    return {
      source: "demo",
      captures: demoCaptures(decisions),
      guidance: "Add a watch folder in Settings to review media on this machine. Demo captures stay on screen until then.",
    };
  }
  const hits = await scanWatchFolders(settings);
  if (hits.length === 0) {
    return {
      source: "demo",
      captures: demoCaptures(decisions),
      guidance: "No supported media was found in the configured watch folders. Check the paths, or add mp4, png, wav, mp3, or glb files.",
    };
  }
  return {
    source: "local",
    captures: hits.map((hit) => hitToCapture(hit, decisions[hit.id])),
    guidance: null,
  };
}
