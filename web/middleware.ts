import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

import { shouldRedirectRetiredPath } from "@/lib/demo/redirects";

export function middleware(request: NextRequest) {
  if (shouldRedirectRetiredPath(request.nextUrl.pathname)) {
    return NextResponse.redirect(new URL("/", request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/studio", "/studio/:path*", "/analyze", "/result", "/upgrade"],
};
