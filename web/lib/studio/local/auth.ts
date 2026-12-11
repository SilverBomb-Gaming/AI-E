import { randomBytes, timingSafeEqual } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";

import type { TokenSource } from "./settings";
import { readStudioSettings } from "./settings";
import { tokenFilePath } from "./paths";

export const STUDIO_AUTH_COOKIE = "aie_studio_auth";

export function tokenFromEnv(): string {
  return process.env.AIE_STUDIO_API_TOKEN?.trim() ?? "";
}

export function tokensMatch(expected: string, provided: string): boolean {
  if (!expected || !provided) return false;
  const left = Buffer.from(expected);
  const right = Buffer.from(provided);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function bearerToken(authorization: string | null): string {
  if (!authorization) return "";
  const match = authorization.match(/^Bearer\s+(\S+)\s*$/i);
  return match?.[1] ?? "";
}

export function cookieValue(header: string | null, name: string): string {
  if (!header) return "";
  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0) continue;
    const key = part.slice(0, separator).trim();
    if (key !== name) continue;
    const raw = part.slice(separator + 1).trim();
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
  return "";
}

export function isLoopbackHost(hostHeader: string | null): boolean {
  const host = (hostHeader ?? "").trim().toLowerCase();
  if (!host) return false;
  const hostname = host.startsWith("[") ? host.slice(1, host.indexOf("]")) : host.split(":")[0];
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1";
}

export function isLoopbackForwarded(forwardedFor: string | null): boolean {
  if (!forwardedFor) return true;
  const first = forwardedFor.split(",")[0]?.trim().toLowerCase() ?? "";
  if (!first) return true;
  return first === "localhost" || first === "127.0.0.1" || first === "::1" || first.startsWith("127.");
}

export async function readTokenFile(): Promise<string> {
  try {
    const raw = await readFile(tokenFilePath(), "utf8");
    return raw.trim();
  } catch {
    return "";
  }
}

export async function tokenSource(): Promise<TokenSource> {
  if (tokenFromEnv()) return "env";
  if (await readTokenFile()) return "file";
  return "none";
}

export async function expectedStudioToken(): Promise<string> {
  const fromEnv = tokenFromEnv();
  if (fromEnv) return fromEnv;
  return readTokenFile();
}

export async function ensureRemoteToken(enabled: boolean): Promise<void> {
  if (!enabled || tokenFromEnv()) return;
  const existing = await readTokenFile();
  if (existing) return;
  const token = randomBytes(32).toString("hex");
  await writeFile(tokenFilePath(), `${token}\n`, { encoding: "utf8", mode: 0o600 });
}

export type AuthHeaders = {
  host: string | null;
  authorization: string | null;
  forwardedFor: string | null;
  cookie: string | null;
};

export async function authorizeStudioFromHeaders(headers: AuthHeaders): Promise<{ ok: true } | { ok: false }> {
  const settings = await readStudioSettings();
  const required = settings.remoteAccess.enabled || Boolean(tokenFromEnv());
  if (!required) return { ok: true };
  const expected = await expectedStudioToken();
  const provided = bearerToken(headers.authorization) || cookieValue(headers.cookie, STUDIO_AUTH_COOKIE);
  if (expected && tokensMatch(expected, provided)) return { ok: true };
  if (isLoopbackHost(headers.host) && isLoopbackForwarded(headers.forwardedFor)) return { ok: true };
  return { ok: false };
}

export async function authorizeStudio(request: Request): Promise<{ ok: true } | { ok: false }> {
  let urlHost: string | null = null;
  try {
    urlHost = new URL(request.url).host;
  } catch {
    urlHost = null;
  }
  return authorizeStudioFromHeaders({
    host: request.headers.get("host") ?? urlHost,
    authorization: request.headers.get("authorization"),
    forwardedFor: request.headers.get("x-forwarded-for"),
    cookie: request.headers.get("cookie"),
  });
}

export function studioSessionCookie(token: string, secure: boolean): string {
  const parts = [
    `${STUDIO_AUTH_COOKIE}=${encodeURIComponent(token)}`,
    "HttpOnly",
    "SameSite=Strict",
    "Path=/",
    "Max-Age=2592000",
  ];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}
