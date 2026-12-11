/** Read-only GPU guard probe shared by the production queue and local tool adapters. */

export type GpuGuardStatus = "ready" | "busy" | "unknown";

export async function probeGpuGuard(url: string): Promise<GpuGuardStatus> {
  const trimmed = url.trim();
  if (!trimmed) return "ready";
  try {
    const response = await fetch(trimmed, { signal: AbortSignal.timeout(2000) });
    const text = await response.text();
    if (/"busy"\s*:\s*true/i.test(text) || /"status"\s*:\s*"busy"/i.test(text)) return "busy";
    return "ready";
  } catch {
    return "unknown";
  }
}
