import path from "node:path";

import { readJsonFile, writeJson } from "../json-file";
import { EMPTY_TOOL_CONFIG, type EnvMap, type ToolConfig } from "./types";

const FILE_NAME = "studio-tools.json";
const PATH_LIMIT = 500;

export function toolConfigPath(dataDir: string): string {
  return path.join(dataDir, FILE_NAME);
}

function asPath(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, PATH_LIMIT);
}

function asCycles(value: unknown): "CPU" | "GPU" {
  if (typeof value !== "string") return "CPU";
  return value.trim().toUpperCase() === "GPU" ? "GPU" : "CPU";
}

function asFlag(value: unknown): boolean {
  return value === true;
}

export function sanitizeToolConfig(value: unknown): ToolConfig {
  const source = value && typeof value === "object" ? (value as Partial<ToolConfig>) : {};
  return {
    blenderSkills: asPath(source.blenderSkills),
    blenderAgentSkills: asPath(source.blenderAgentSkills),
    sfxSkill: asPath(source.sfxSkill),
    sfxPython: asPath(source.sfxPython),
    sloptrim: asPath(source.sloptrim),
    explainerVideo: asPath(source.explainerVideo),
    scultaPrefix: asPath(source.scultaPrefix),
    openFactorySpec: asPath(source.openFactorySpec),
    python: asPath(source.python),
    node: asPath(source.node),
    cyclesDevice: asCycles(source.cyclesDevice),
    explainerVoice: asFlag(source.explainerVoice),
  };
}

function envPath(env: EnvMap, key: string): string | undefined {
  if (!(key in env)) return undefined;
  const value = env[key];
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, PATH_LIMIT);
}

function envFlag(env: EnvMap, key: string): boolean | undefined {
  if (!(key in env)) return undefined;
  const raw = (env[key] ?? "").trim().toLowerCase();
  if (!raw) return undefined;
  if (raw === "1" || raw === "true" || raw === "yes" || raw === "on") return true;
  if (raw === "0" || raw === "false" || raw === "no" || raw === "off") return false;
  return undefined;
}

/** Env vars win when they are non-empty. An empty env value leaves the file value in place. */
export function applyToolEnv(file: ToolConfig, env: EnvMap): ToolConfig {
  const cycles = envPath(env, "AIE_CYCLES_DEVICE");
  return {
    blenderSkills: envPath(env, "AIE_BLENDER_SKILLS") ?? file.blenderSkills,
    blenderAgentSkills: envPath(env, "AIE_BLENDER_AGENT_SKILLS") ?? file.blenderAgentSkills,
    sfxSkill: envPath(env, "AIE_SFX_SKILL") ?? file.sfxSkill,
    sfxPython: envPath(env, "AIE_SFX_PYTHON") ?? file.sfxPython,
    sloptrim: envPath(env, "AIE_SLOPTRIM") ?? file.sloptrim,
    explainerVideo: envPath(env, "AIE_EXPLAINER_VIDEO") ?? file.explainerVideo,
    scultaPrefix: envPath(env, "AIE_SCULTA_PREFIX") ?? file.scultaPrefix,
    openFactorySpec: envPath(env, "AIE_OPEN_FACTORY_SPEC") ?? file.openFactorySpec,
    python: envPath(env, "AIE_TOOL_PYTHON") ?? file.python,
    node: envPath(env, "AIE_TOOL_NODE") ?? file.node,
    cyclesDevice: cycles ? asCycles(cycles) : file.cyclesDevice,
    explainerVoice: envFlag(env, "AIE_EXPLAINER_VOICE") ?? file.explainerVoice,
  };
}

export async function readStoredToolConfig(dataDir: string): Promise<ToolConfig> {
  try {
    const raw = await readJsonFile<unknown>(toolConfigPath(dataDir));
    if (!raw) return EMPTY_TOOL_CONFIG;
    return sanitizeToolConfig(raw);
  } catch {
    return EMPTY_TOOL_CONFIG;
  }
}

export async function loadToolConfig(dataDir: string, env: EnvMap = process.env): Promise<ToolConfig> {
  let stored = EMPTY_TOOL_CONFIG;
  try {
    const raw = await readJsonFile<unknown>(toolConfigPath(dataDir));
    if (raw) stored = sanitizeToolConfig(raw);
  } catch {
    stored = EMPTY_TOOL_CONFIG;
  }
  return applyToolEnv(stored, env);
}

export async function saveToolConfig(dataDir: string, value: unknown): Promise<ToolConfig> {
  const stored = sanitizeToolConfig(value);
  await writeJson(toolConfigPath(dataDir), stored);
  return stored;
}
