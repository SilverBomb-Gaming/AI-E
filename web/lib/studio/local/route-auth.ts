import { NextResponse } from "next/server";

import { authorizeStudio } from "./auth";

export async function enforceStudioAuth(request: Request): Promise<NextResponse | null> {
  const decision = await authorizeStudio(request);
  if (decision.ok) return null;
  return NextResponse.json(
    { ok: false, error: "Unauthorized" },
    {
      status: 401,
      headers: { "WWW-Authenticate": 'Bearer realm="aie-studio"' },
    },
  );
}
