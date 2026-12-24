import { STANDIN_DEFAULT_SEED } from "./schema";

const MODEL = /^[A-Za-z0-9_.:-]{1,120}$/;

export type StandinRequest = {
  prompt: string;
  seed: number;
  model?: string;
};

export function readStandinRequest(body: unknown): { ok: true; request: StandinRequest } | { ok: false; error: string } {
  const source = body && typeof body === "object" ? (body as Record<string, unknown>) : null;
  if (!source) return { ok: false, error: "Send a prompt." };
  const prompt = typeof source.prompt === "string" ? source.prompt.trim() : "";
  if (!prompt) return { ok: false, error: "Enter a prompt." };
  if (prompt.length > 2000) return { ok: false, error: "The prompt must be 2000 characters or fewer." };
  const seedInput = source.seed;
  const seed = seedInput === undefined || seedInput === null || seedInput === "" ? STANDIN_DEFAULT_SEED : readSeed(seedInput);
  if (seed === null) return { ok: false, error: "Seed must be an integer from 0 to 2147483647." };
  const modelRaw = typeof source.model === "string" ? source.model.trim() : "";
  if (modelRaw && modelRaw !== "auto" && !MODEL.test(modelRaw)) {
    return { ok: false, error: "Model name must use letters, numbers, and . _ : - only." };
  }
  return { ok: true, request: { prompt, seed, model: modelRaw && modelRaw !== "auto" ? modelRaw : undefined } };
}

function readSeed(value: unknown): number | null {
  const number = typeof value === "number" ? value : typeof value === "string" && /^\d+$/.test(value.trim()) ? Number(value.trim()) : Number.NaN;
  if (!Number.isInteger(number) || number < 0 || number > 2147483647) return null;
  return number;
}
