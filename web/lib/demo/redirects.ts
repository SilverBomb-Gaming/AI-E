export const RETIRED_PUBLIC_PREFIXES = ["/studio", "/analyze", "/result", "/upgrade"] as const;

export function isHostedPreview(env: NodeJS.ProcessEnv | Record<string, string | undefined> = process.env): boolean {
  return env.VERCEL === "1";
}

export function isRetiredPublicPath(pathname: string): boolean {
  return RETIRED_PUBLIC_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

export function shouldRedirectRetiredPath(
  pathname: string,
  env: NodeJS.ProcessEnv | Record<string, string | undefined> = process.env,
): boolean {
  return isHostedPreview(env) && isRetiredPublicPath(pathname);
}
