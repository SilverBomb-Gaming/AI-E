export type EnvMap = Record<string, string | undefined>;

export const LOCAL_TOOL_IDS = [
  "blender-skills-headless",
  "blender-agent-skills",
  "sfx-skill",
  "sloptrim",
  "explainer-video",
  "sculta",
  "open-factory-spec",
] as const;

export type LocalToolId = (typeof LOCAL_TOOL_IDS)[number];

export type ToolDistribution = "external-process" | "reference-only";

export type ToolWorker = "video" | "music" | "3d" | "copy" | "none";

export type ToolConfig = {
  blenderSkills: string;
  blenderAgentSkills: string;
  sfxSkill: string;
  sfxPython: string;
  sloptrim: string;
  explainerVideo: string;
  scultaPrefix: string;
  openFactorySpec: string;
  python: string;
  node: string;
  cyclesDevice: "CPU" | "GPU";
  explainerVoice: boolean;
};

export const EMPTY_TOOL_CONFIG: ToolConfig = {
  blenderSkills: "",
  blenderAgentSkills: "",
  sfxSkill: "",
  sfxPython: "",
  sloptrim: "",
  explainerVideo: "",
  scultaPrefix: "",
  openFactorySpec: "",
  python: "",
  node: "",
  cyclesDevice: "CPU",
  explainerVoice: false,
};

export type ToolActionRequest = {
  toolId: LocalToolId;
  template?: string;
  durationSec?: number;
  fps?: number;
  scriptPath?: string;
  projectPath?: string;
  blendPath?: string;
  text?: string;
  filePath?: string;
  outputName?: string;
  mode?: "render" | "doctor";
};

export type ToolCommandPlan = {
  ok: true;
  toolId: LocalToolId;
  command: string;
  args: string[];
  cwd: string | null;
  env: Record<string, string>;
  wrapperPath?: string;
  wrapperSource?: string;
  outputPath?: string;
  detail: string;
  timeoutMs: number;
};

export type ToolPlan = ToolCommandPlan | { ok: false; toolId: LocalToolId; detail: string };

export type LocalToolReport = {
  id: LocalToolId;
  name: string;
  license: string;
  upstream: string;
  distribution: ToolDistribution;
  externalProcess: boolean;
  worker: ToolWorker;
  envVar: string;
  available: boolean;
  runnable: boolean;
  detail: string;
  invocation: string;
  detectedPath: string | null;
};

export type CyclesAdmission = {
  device: "CPU" | "GPU";
  reason: string;
};
