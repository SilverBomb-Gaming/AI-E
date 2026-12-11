import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { findOnPath } from "../workers/runtime";
import type { EnvMap, ToolConfig } from "./types";

const SKIP_DIRS = new Set(["gallery", "node_modules", ".git", "__pycache__", ".venv", "dist", ".next", "out"]);

export type FindOnPath = (name: string) => Promise<string | null>;

export type LocateOptions = {
  env?: EnvMap;
  home?: string;
  config: ToolConfig;
  blenderPath?: string;
  ffmpegPath?: string;
  findOnPath?: FindOnPath;
};

export type LocatedTools = {
  blender: string | null;
  ffmpeg: string | null;
  node: string | null;
  python: string | null;
  blenderSkills: { root: string; skillCount: number } | null;
  blenderAgentSkills: { root: string; skillCount: number; sceneAudit: string | null } | null;
  sfx: { root: string; script: string; python: string | null } | null;
  sloptrim: { root: string; script: string; python: string | null } | null;
  explainer: { root: string; cli: string; node: string | null } | null;
  sculta: { prefix: string; bin: string; node: string | null } | null;
  openFactory: { root: string } | null;
};

async function kindOf(target: string): Promise<"file" | "dir" | "missing"> {
  try {
    const stat = await fs.lstat(target);
    if (stat.isSymbolicLink()) return "missing";
    if (stat.isFile()) return "file";
    if (stat.isDirectory()) return "dir";
    return "missing";
  } catch {
    return "missing";
  }
}

export function toolSearchRoots(env: EnvMap, home: string): string[] {
  const roots: string[] = [];
  const configured = env.AIE_TOOLS_ROOT?.trim();
  if (configured) roots.push(configured);
  if (home.trim()) {
    roots.push(path.join(home, "AI-E-Tools"));
    roots.push(path.join(home, "tools"));
  }
  return roots;
}

function candidates(roots: string[], name: string, extra: string[] = []): string[] {
  const rels = [path.join("repos", name), name, ...extra];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const root of roots) {
    for (const rel of rels) {
      const full = path.resolve(root, rel);
      if (seen.has(full)) continue;
      seen.add(full);
      out.push(full);
    }
  }
  return out;
}

async function firstDir(paths: string[]): Promise<string | null> {
  for (const candidate of paths) {
    if ((await kindOf(candidate)) === "dir") return candidate;
  }
  return null;
}

type WalkHit = { abs: string; name: string; segments: string[] };

async function walkFiles(root: string, limit = 800): Promise<WalkHit[]> {
  const hits: WalkHit[] = [];
  const queue: { dir: string; segments: string[] }[] = [{ dir: root, segments: [] }];
  while (queue.length > 0 && hits.length < limit) {
    const current = queue.shift();
    if (!current || current.segments.length > 6) continue;
    let entries: import("node:fs").Dirent[] = [];
    try {
      entries = await fs.readdir(current.dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (hits.length >= limit) break;
      if (entry.isSymbolicLink()) continue;
      const name = entry.name;
      if (SKIP_DIRS.has(name.toLowerCase())) continue;
      const abs = path.join(current.dir, name);
      const segments = [...current.segments, name];
      if (entry.isDirectory()) {
        queue.push({ dir: abs, segments });
        continue;
      }
      if (entry.isFile()) hits.push({ abs, name, segments });
    }
  }
  return hits;
}

function underSkipped(segments: string[]): boolean {
  return segments.some((segment) => SKIP_DIRS.has(segment.toLowerCase()));
}

async function resolveOverride(override: string | undefined, names: string[], find: FindOnPath): Promise<string | null> {
  const custom = override?.trim();
  if (custom) return (await kindOf(custom)) === "file" ? custom : null;
  for (const name of names) {
    const found = await find(name);
    if (found) return found;
  }
  return null;
}

async function venvPython(root: string): Promise<string | null> {
  const win = path.join(root, ".venv", "Scripts", "python.exe");
  const unix = path.join(root, ".venv", "bin", "python");
  if ((await kindOf(win)) === "file") return win;
  if ((await kindOf(unix)) === "file") return unix;
  return null;
}

export async function locateTools(options: LocateOptions): Promise<LocatedTools> {
  const env = options.env ?? process.env;
  const home = options.home ?? os.homedir();
  const find = options.findOnPath ?? findOnPath;
  const roots = toolSearchRoots(env, home);
  const config = options.config;

  const blender = await resolveOverride(options.blenderPath || env.AIE_BLENDER_PATH, ["blender"], find);
  const ffmpeg = await resolveOverride(options.ffmpegPath || env.AIE_FFMPEG_PATH, ["ffmpeg"], find);
  const node = await resolveOverride(config.node, ["node"], find);
  const python = await resolveOverride(config.python, process.platform === "win32" ? ["python", "python3"] : ["python3", "python"], find);

  const skillsRoot =
    (config.blenderSkills && (await kindOf(config.blenderSkills)) === "dir" ? config.blenderSkills : null) ??
    (await firstDir(candidates(roots, "blender-skills-headless")));
  const skillsHits = skillsRoot ? await walkFiles(skillsRoot) : [];
  const skillCount = skillsHits.filter((hit) => hit.name === "SKILL.md" && !underSkipped(hit.segments)).length;
  const blenderSkills = skillsRoot && skillCount > 0 ? { root: skillsRoot, skillCount } : null;

  const agentConfigured = config.blenderAgentSkills && (await kindOf(config.blenderAgentSkills)) === "dir" ? config.blenderAgentSkills : null;
  const agentRoot =
    agentConfigured ??
    (await firstDir(
      candidates(roots, "blender-agent-skills", [
        path.join("repos", "blender-agent-skills", "installed-skills"),
        path.join("blender-agent-skills", "installed-skills"),
      ]),
    ));
  const agentHits = agentRoot ? await walkFiles(agentRoot) : [];
  const agentSkillCount = agentHits.filter((hit) => hit.name === "SKILL.md" && !underSkipped(hit.segments)).length;
  const sceneAudit = agentHits.find((hit) => hit.name === "scene_audit.py" && !underSkipped(hit.segments))?.abs ?? null;
  const blenderAgentSkills = agentRoot && agentSkillCount > 0 ? { root: agentRoot, skillCount: agentSkillCount, sceneAudit } : null;

  const sfxConfigured = config.sfxSkill && (await kindOf(config.sfxSkill)) === "dir" ? config.sfxSkill : null;
  const sfxRoot = sfxConfigured ?? (await firstDir(candidates(roots, "sfx-skill")));
  let sfxScript: string | null = null;
  if (sfxRoot) {
    const nested = path.join(sfxRoot, "skills", "sound-effects", "scripts", "sfx.py");
    const flat = path.join(sfxRoot, "scripts", "sfx.py");
    if ((await kindOf(nested)) === "file") sfxScript = nested;
    else if ((await kindOf(flat)) === "file") sfxScript = flat;
  }
  let sfxPython: string | null;
  if (config.sfxPython.trim()) {
    sfxPython = (await kindOf(config.sfxPython)) === "file" ? config.sfxPython : null;
  } else {
    sfxPython = (sfxRoot ? await venvPython(sfxRoot) : null) ?? python;
  }
  const sfx = sfxRoot && sfxScript ? { root: sfxRoot, script: sfxScript, python: sfxPython } : null;

  const slopConfigured = config.sloptrim && (await kindOf(config.sloptrim)) === "dir" ? config.sloptrim : null;
  const slopRoot = slopConfigured ?? (await firstDir(candidates(roots, "sloptrim")));
  const slopScript = slopRoot ? path.join(slopRoot, "scripts", "detect.py") : "";
  const sloptrim = slopRoot && (await kindOf(slopScript)) === "file" ? { root: slopRoot, script: slopScript, python } : null;

  const explainerConfigured = config.explainerVideo && (await kindOf(config.explainerVideo)) === "dir" ? config.explainerVideo : null;
  const explainerRoot = explainerConfigured ?? (await firstDir(candidates(roots, "explainer-video")));
  const explainerCli = explainerRoot ? path.join(explainerRoot, "bin", "cli.mjs") : "";
  const explainer = explainerRoot && (await kindOf(explainerCli)) === "file" ? { root: explainerRoot, cli: explainerCli, node } : null;

  const sculta = await locateSculta(config.scultaPrefix, roots, node);
  const factoryConfigured = config.openFactorySpec && (await kindOf(config.openFactorySpec)) === "dir" ? config.openFactorySpec : null;
  const factoryRoot = factoryConfigured ?? (await firstDir(candidates(roots, "open-factory-spec")));
  const openFactory = factoryRoot && (await looksLikeFactorySpec(factoryRoot)) ? { root: factoryRoot } : null;

  return { blender, ffmpeg, node, python, blenderSkills, blenderAgentSkills, sfx, sloptrim, explainer, sculta, openFactory };
}

async function looksLikeFactorySpec(root: string): Promise<boolean> {
  const markers = ["SPEC.md", "factory.yaml", path.join("docs", "workers.md")];
  for (const marker of markers) {
    if ((await kindOf(path.join(root, marker))) === "file") return true;
  }
  return false;
}

async function locateSculta(prefix: string, roots: string[], node: string | null): Promise<LocatedTools["sculta"]> {
  const explicit = prefix.trim();
  if (explicit) {
    if ((await kindOf(explicit)) === "file" && path.basename(explicit) === "sculta.mjs") {
      return { prefix: path.dirname(explicit), bin: explicit, node };
    }
    const fromPrefix = path.join(explicit, "node_modules", "sculta-3d", "bin", "sculta.mjs");
    if ((await kindOf(fromPrefix)) === "file") return { prefix: explicit, bin: fromPrefix, node };
  }
  for (const root of candidates(roots, "sculta")) {
    const bin = path.join(root, "node_modules", "sculta-3d", "bin", "sculta.mjs");
    if ((await kindOf(bin)) === "file") return { prefix: root, bin, node };
  }
  return null;
}
