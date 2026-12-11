type Entry = { at: number; value: unknown };

let entry: Entry | null = null;

export function clearRuntimeCache(): void {
  entry = null;
}

export function getRuntimeCache<T>(ttlMs: number): T | null {
  if (!entry) return null;
  if (Date.now() - entry.at > ttlMs) {
    entry = null;
    return null;
  }
  return entry.value as T;
}

export function setRuntimeCache(value: unknown): void {
  entry = { at: Date.now(), value };
}
