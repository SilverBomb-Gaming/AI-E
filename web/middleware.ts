import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

const HOSTED_ONLY_PREFIXES = ["/studio", "/analyze", "/result", "/upgrade"];

function isHostedPreview(): boolean {
  return process.env.VERCEL === "1";
}

function isRetiredPublicPath(pathname: string): boolean {
  return HOSTED_ONLY_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

export function middleware(request: NextRequest) {
  if (!isHostedPreview()) {
    return NextResponse.next();
  }

  if (isRetiredPublicPath(request.nextUrl.pathname)) {
    return NextResponse.redirect(new URL("/", request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/studio", "/studio/:path*", "/analyze", "/result", "/upgrade"],
};
