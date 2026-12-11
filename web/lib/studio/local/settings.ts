import { clearRuntimeCache } from "./studio-cache";
import { readJsonFile, withStudioLock, writeJsonFile } from "./io";
import { resolveStudioDataDir, settingsFilePath } from "./paths";

export type WatchModule = "video" | "music" | "image" | "3d";

export type WatchFolder = {
  id: string;
  label: string;
  path: string;
  module: WatchModule;
};

export type EnabledModules = {
  video: boolean;
  music: boolean;
  image: boolean;
  threeD: boolean;
};

export type StudioSettings = {
  watchFolders: WatchFolder[];
  ollamaBaseUrl: string;
  selectedModel: string;
  gpuGuardUrl: string;
  enabledModules: EnabledModules;
  remoteAccess: {
    enabled: boolean;
  };
};

export type TokenSource = "env" | "file" | "none";

export type StudioSettingsView = StudioSettings & {
  remoteAccess: {
    enabled: boolean;
    apiTokenConfigured: boolean;
    tokenSource: TokenSource;
  };
  dataDir: string;
};

const MODULES = new Set<WatchModule>(["video", "music", "image", "3d"]);
const MAX_FOLDERS = 24;

export function normalizeHttpBase(value: string, fallback?: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return fallback ?? null;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.username || url.password) return null;
  url.hash = "";
  url.search = "";
  const pathname = url.pathname === "/" ? "" : url.pathname.replace(/\/$/, "");
  return `${url.origin}${pathname}`;
}

export function defaultOllamaBaseUrl(): string {
  const fromEnv = process.env.OLLAMA_BASE_URL?.trim() || process.env.AIE_STUDIO_OLLAMA_URL?.trim() || "";
  return normalizeHttpBase(fromEnv) ?? "http://127.0.0.1:11434";
}

export function defaultStudioSettings(): StudioSettings {
  return {
    watchFolders: [],
    ollamaBaseUrl: defaultOllamaBaseUrl(),
    selectedModel: "",
    gpuGuardUrl: "",
    enabledModules: {
      video: true,
      music: true,
      image: true,
      threeD: true,
    },
    remoteAccess: {
      enabled: false,
    },
  };
}

function cleanLabel(value: string, folderPath: string): string | null {
  const trimmed = value.trim();
  const label = trimmed || folderPath.split(/[/\\]/).filter(Boolean).at(-1) || "";
  if (!label || label.length > 80) return null;
  if (/[\r\n\0]/.test(label)) return null;
  return label;
}

function cleanFolderPath(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 4096) return null;
  if (/[\r\n\0]/.test(trimmed)) return null;
  return trimmed;
}

function cleanModel(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (trimmed.length > 128) return null;
  if (!/^[A-Za-z0-9._:@/-]+$/.test(trimmed)) return null;
  return trimmed;
}

export function validateStudioSettings(input: unknown): { ok: true; value: StudioSettings } | { ok: false; error: string } {
  if (!input || typeof input !== "object") {
    return { ok: false, error: "Settings must be a JSON object." };
  }
  const source = input as Record<string, unknown>;
  const defaults = defaultStudioSettings();
  const ollamaBaseUrl = normalizeHttpBase(
    typeof source.ollamaBaseUrl === "string" ? source.ollamaBaseUrl : defaults.ollamaBaseUrl,
  );
  if (!ollamaBaseUrl) {
    return { ok: false, error: "Ollama base URL must be an http(s) URL without embedded credentials." };
  }

  const gpuGuardRaw = typeof source.gpuGuardUrl === "string" ? source.gpuGuardUrl : "";
  const gpuGuardUrl = gpuGuardRaw.trim() ? normalizeHttpBase(gpuGuardRaw) : "";
  if (gpuGuardRaw.trim() && !gpuGuardUrl) {
    return { ok: false, error: "GPU guard URL must be empty or an http(s) URL." };
  }

  const selectedModel = cleanModel(typeof source.selectedModel === "string" ? source.selectedModel : "");
  if (selectedModel === null) {
    return { ok: false, error: "Selected model must be a short Ollama model name." };
  }

  if (!Array.isArray(source.watchFolders)) {
    return { ok: false, error: "watchFolders must be an array." };
  }
  if (source.watchFolders.length > MAX_FOLDERS) {
    return { ok: false, error: "Too many watch folders." };
  }

  const watchFolders: WatchFolder[] = [];
  const seenIds = new Set<string>();
  for (const entry of source.watchFolders) {
    if (!entry || typeof entry !== "object") {
      return { ok: false, error: "Each watch folder needs an id, label, path, and module." };
    }
    const folder = entry as Record<string, unknown>;
    const id = typeof folder.id === "string" ? folder.id.trim() : "";
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(id)) {
      return { ok: false, error: "Watch folder ids must be 1-40 letters, numbers, underscores, or hyphens." };
    }
    if (seenIds.has(id)) {
      return { ok: false, error: "Watch folder ids must be unique." };
    }
    seenIds.add(id);
    const moduleName = folder.module;
    if (typeof moduleName !== "string" || !MODULES.has(moduleName as WatchModule)) {
      return { ok: false, error: "Watch folder module must be video, music, image, or 3d." };
    }
    const folderPath = cleanFolderPath(typeof folder.path === "string" ? folder.path : "");
    if (!folderPath) {
      return { ok: false, error: "Watch folder path must be a non-empty path on this machine." };
    }
    const label = cleanLabel(typeof folder.label === "string" ? folder.label : "", folderPath);
    if (!label) {
      return { ok: false, error: "Watch folder label is too long." };
    }
    watchFolders.push({ id, label, path: folderPath, module: moduleName as WatchModule });
  }

  const modules = source.enabledModules;
  const enabledModules = { ...defaults.enabledModules };
  if (modules && typeof modules === "object") {
    const record = modules as Record<string, unknown>;
    for (const key of ["video", "music", "image", "threeD"] as const) {
      if (typeof record[key] === "boolean") enabledModules[key] = record[key];
    }
  }

  const remote = source.remoteAccess;
  let remoteEnabled = false;
  if (remote && typeof remote === "object" && typeof (remote as { enabled?: unknown }).enabled === "boolean") {
    remoteEnabled = (remote as { enabled: boolean }).enabled;
  }

  return {
    ok: true,
    value: {
      watchFolders,
      ollamaBaseUrl,
      selectedModel,
      gpuGuardUrl: gpuGuardUrl ?? "",
      enabledModules,
      remoteAccess: { enabled: remoteEnabled },
    },
  };
}

export async function readStudioSettings(): Promise<StudioSettings> {
  return withStudioLock(async () => {
    const parsed = await readJsonFile<unknown>(settingsFilePath());
    if (!parsed) {
      const defaults = defaultStudioSettings();
      await writeJsonFile(settingsFilePath(), defaults);
      return defaults;
    }
    const validated = validateStudioSettings(parsed);
    if (!validated.ok) return defaultStudioSettings();
    return validated.value;
  });
}

export async function writeStudioSettings(value: StudioSettings): Promise<void> {
  const validated = validateStudioSettings(value);
  if (!validated.ok) {
    throw new Error(validated.error);
  }
  await withStudioLock(async () => {
    await writeJsonFile(settingsFilePath(), validated.value);
  });
  clearRuntimeCache();
}

export function moduleEnabled(settings: StudioSettings, moduleName: WatchModule): boolean {
  if (moduleName === "3d") return settings.enabledModules.threeD;
  return settings.enabledModules[moduleName];
}

export function settingsView(settings: StudioSettings, tokenSource: TokenSource): StudioSettingsView {
  return {
    ...settings,
    remoteAccess: {
      enabled: settings.remoteAccess.enabled,
      apiTokenConfigured: tokenSource !== "none",
      tokenSource,
    },
    dataDir: resolveStudioDataDir(),
  };
}
