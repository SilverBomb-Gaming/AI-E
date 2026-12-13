import type { StudioSettings } from "./settings";
import { normalizeHttpBase } from "./settings";

export type OllamaReport = {
  reachable: boolean;
  baseUrl: string;
  models: string[];
  selectedModel: string;
  effectiveModel: string | null;
  error?: string;
};

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/** A cold `/api/tags` on a running Ollama often takes longer than 2s, or resets the first socket. */
export const OLLAMA_TAG_TIMEOUT_MS = 8000;
const TAG_TIMEOUT_MS = OLLAMA_TAG_TIMEOUT_MS;
const CHAT_TIMEOUT_MS = 12000;

export function parseOllamaTags(payload: unknown): string[] {
  if (!payload || typeof payload !== "object") return [];
  const models = (payload as { models?: unknown }).models;
  if (!Array.isArray(models)) return [];
  const names: string[] = [];
  for (const entry of models) {
    if (!entry || typeof entry !== "object") continue;
    const name = (entry as { name?: unknown }).name;
    if (typeof name !== "string") continue;
    const trimmed = name.trim();
    if (trimmed) names.push(trimmed);
  }
  return names;
}

export function effectiveOllamaModel(selected: string, models: string[]): string | null {
  const trimmed = selected.trim();
  if (trimmed && models.includes(trimmed)) return trimmed;
  if (models.length > 0) return models[0] ?? null;
  return trimmed || null;
}

export function parseOllamaChat(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") return null;
  const message = (payload as { message?: { content?: unknown } }).message;
  const content = message?.content;
  if (typeof content !== "string") return null;
  const trimmed = content.trim();
  return trimmed || null;
}

export function studioSystemPrompt(botId: string, performanceMode: string): string {
  return [
    "You are a local AI-E Studio assistant on the operator's own machine.",
    `Active bot: ${botId}. Performance mode: ${performanceMode}.`,
    "Stay bounded. Do not claim you edited a game engine, deleted files, or changed operating-system processes.",
    "Watch-folder review and the job queue happen in the studio UI.",
    "If asked to approve or revise, point the operator to Watch List. Keep the reply short.",
  ].join(" ");
}

export async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number, fetchImpl: FetchLike = fetch): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function readJson(response: Response): Promise<unknown | null> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function coldSocketError(error: unknown): boolean {
  return Boolean(error && typeof error === "object" && "name" in error && (error as { name: unknown }).name === "TypeError");
}

function unreachableOllama(settings: Pick<StudioSettings, "ollamaBaseUrl" | "selectedModel">, baseUrl: string, error: string): OllamaReport {
  return {
    reachable: false,
    baseUrl,
    models: [],
    selectedModel: settings.selectedModel,
    effectiveModel: effectiveOllamaModel(settings.selectedModel, []),
    error,
  };
}

async function requestOllamaTags(
  settings: Pick<StudioSettings, "ollamaBaseUrl" | "selectedModel">,
  baseUrl: string,
  fetchImpl: FetchLike,
): Promise<OllamaReport | "retry"> {
  try {
    const response = await fetchWithTimeout(`${baseUrl}/api/tags`, { method: "GET", cache: "no-store" }, TAG_TIMEOUT_MS, fetchImpl);
    if (!response.ok) {
      return unreachableOllama(settings, baseUrl, `Ollama responded with status ${response.status}.`);
    }
    const models = parseOllamaTags(await readJson(response));
    return {
      reachable: true,
      baseUrl,
      models,
      selectedModel: settings.selectedModel,
      effectiveModel: effectiveOllamaModel(settings.selectedModel, models),
    };
  } catch (error) {
    if (coldSocketError(error)) return "retry";
    return unreachableOllama(settings, baseUrl, "Ollama did not respond before the timeout.");
  }
}

export async function probeOllama(settings: Pick<StudioSettings, "ollamaBaseUrl" | "selectedModel">, fetchImpl: FetchLike = fetch): Promise<OllamaReport> {
  const baseUrl = normalizeHttpBase(settings.ollamaBaseUrl);
  if (!baseUrl) {
    return {
      reachable: false,
      baseUrl: settings.ollamaBaseUrl,
      models: [],
      selectedModel: settings.selectedModel,
      effectiveModel: null,
      error: "Ollama base URL is not an http(s) URL.",
    };
  }
  const first = await requestOllamaTags(settings, baseUrl, fetchImpl);
  if (first !== "retry") return first;
  const second = await requestOllamaTags(settings, baseUrl, fetchImpl);
  if (second !== "retry") return second;
  return unreachableOllama(settings, baseUrl, "Ollama did not respond before the timeout.");
}

export function gpuGuardProbeUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const base = normalizeHttpBase(trimmed);
  if (!base) return null;
  try {
    const url = new URL(trimmed);
    if (url.pathname === "/" || url.pathname === "") {
      return `${base}/health`;
    }
    return trimmed;
  } catch {
    return null;
  }
}

export type GpuGuardReport = {
  configured: boolean;
  reachable: boolean;
  url?: string;
  status?: number;
};

export async function probeGpuGuard(rawUrl: string, fetchImpl: FetchLike = fetch): Promise<GpuGuardReport> {
  const url = gpuGuardProbeUrl(rawUrl);
  if (!url) return { configured: false, reachable: false };
  try {
    const response = await fetchWithTimeout(url, { method: "GET", cache: "no-store", redirect: "manual" }, TAG_TIMEOUT_MS, fetchImpl);
    await response.body?.cancel().catch(() => undefined);
    const reachable = response.status >= 200 && response.status < 300;
    return { configured: true, reachable, url, status: response.status };
  } catch {
    return { configured: true, reachable: false, url };
  }
}

type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

export async function completeOllamaChat(input: {
  baseUrl: string;
  model: string;
  messages: ChatMessage[];
  fetchImpl?: FetchLike;
  timeoutMs?: number;
}): Promise<string | null> {
  const baseUrl = normalizeHttpBase(input.baseUrl);
  if (!baseUrl || !input.model.trim()) return null;
  try {
    const response = await fetchWithTimeout(
      `${baseUrl}/api/chat`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({
          model: input.model,
          stream: false,
          messages: input.messages.slice(-8).map((message) => ({
            role: message.role,
            content: message.content.slice(0, 2000),
          })),
        }),
      },
      input.timeoutMs ?? CHAT_TIMEOUT_MS,
      input.fetchImpl ?? fetch,
    );
    if (!response.ok) return null;
    return parseOllamaChat(await readJson(response));
  } catch {
    return null;
  }
}
