import { NextResponse } from "next/server";

import { disconnectGmail } from "@/lib/gmail/oauth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Revokes the Google refresh token and clears Windows Credential Manager. */
export async function POST() {
  const result = await disconnectGmail();
  return NextResponse.json({ disconnected: true, revoked: result.revoked }, { status: 200 });
}
