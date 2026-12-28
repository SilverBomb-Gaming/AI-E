const TOKEN_PATTERN = /[a-z0-9]+(?:[._-][a-z0-9]+)*/g;

export function normalizeText(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

export function tokenize(value: string): string[] {
  return normalizeText(value).match(TOKEN_PATTERN) ?? [];
}

export function uniqueTokens(value: string): string[] {
  return [...new Set(tokenize(value))];
}

export function overlapScore(query: string, document: string): number {
  const queryTokens = uniqueTokens(query);
  if (queryTokens.length === 0) {
    return 0;
  }
  const documentTokens = new Set(tokenize(document));
  const hits = queryTokens.filter((token) => documentTokens.has(token)).length;
  return hits / queryTokens.length;
}

export function clampText(value: string, maxLength: number): string {
  const trimmed = value.trim();
  if (trimmed.length <= maxLength) {
    return trimmed;
  }
  return `${trimmed.slice(0, Math.max(0, maxLength - 1)).trimEnd()}…`;
}

export function makeId(prefix: string): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return `${prefix}_${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}
