import type { StudioSettings } from "./bot-model";

type ChatTurn = { role: "user" | "assistant"; content: string };

export function ollamaBaseUrl(settings: Pick<StudioSettings, "ollamaBaseUrl">, env: Record<string, string | undefined> = process.env): string {
  const configured = settings.ollamaBaseUrl.trim();
  if (configured) return configured.replace(/\/$/, "");
  const fromEnv = env.OLLAMA_BASE_URL?.trim();
  if (fromEnv) return fromEnv.replace(/\/$/, "");
  return "http://127.0.0.1:11434";
}

/** A cold `/api/tags` on a running Ollama often takes longer than 2s, or resets the first socket. */
export const OLLAMA_PROBE_TIMEOUT_MS = 8000;

function ollamaUnavailable(): { available: boolean; detail: string; models: string[] } {
  return {
    available: false,
    detail: "Ollama not detected. Start Ollama locally to use per-bot models.",
    models: [],
  };
}

function coldSocketError(error: unknown): boolean {
  return Boolean(error && typeof error === "object" && "name" in error && (error as { name: unknown }).name === "TypeError");
}

async function readOllamaTags(
  baseUrl: string,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<{ available: boolean; detail: string; models: string[] }> {
  const response = await fetchImpl(`${baseUrl}/api/tags`, { signal: AbortSignal.timeout(timeoutMs) });
  if (!response.ok) return ollamaUnavailable();
  const data = (await response.json()) as { models?: { name?: string }[] };
  const models = (data.models ?? []).map((model) => model.name).filter((name): name is string => Boolean(name));
  return {
    available: true,
    detail: models[0] ? `Ollama · ${models[0]}` : "Ollama is running.",
    models,
  };
}

export async function probeOllama(
  baseUrl: string,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = OLLAMA_PROBE_TIMEOUT_MS,
): Promise<{ available: boolean; detail: string; models: string[] }> {
  try {
    return await readOllamaTags(baseUrl, fetchImpl, timeoutMs);
  } catch (error) {
    if (!coldSocketError(error)) return ollamaUnavailable();
    try {
      return await readOllamaTags(baseUrl, fetchImpl, timeoutMs);
    } catch {
      return ollamaUnavailable();
    }
  }
}

export async function resolveOllamaModel(baseUrl: string, botModel: string, settingsModel: string, fetchImpl: typeof fetch = fetch): Promise<string | null> {
  const explicit = botModel !== "auto" && botModel.trim() ? botModel.trim() : settingsModel !== "auto" && settingsModel.trim() ? settingsModel.trim() : "";
  if (explicit) return explicit;
  const probe = await probeOllama(baseUrl, fetchImpl);
  return probe.models[0] ?? null;
}

export async function ollamaReply(input: {
  baseUrl: string;
  model: string;
  systemPrompt: string;
  messages: ChatTurn[];
  fetchImpl?: typeof fetch;
}): Promise<string | null> {
  const fetchImpl = input.fetchImpl ?? fetch;
  try {
    const response = await fetchImpl(`${input.baseUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: input.model,
        stream: false,
        messages: [{ role: "system", content: input.systemPrompt }, ...input.messages],
      }),
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) return null;
    const data = (await response.json()) as { message?: { content?: string } };
    const text = data.message?.content?.trim();
    return text || null;
  } catch {
    return null;
  }
}
