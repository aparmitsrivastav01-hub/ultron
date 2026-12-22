import { NextResponse } from "next/server";

import { getActiveOAuthStatus, readGmailStatus } from "@/lib/gmail/oauth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Non-secret Gmail OAuth connection status. Never returns tokens or secrets. */
export async function GET() {
  const status = await readGmailStatus();
  const pending = getActiveOAuthStatus();

  return NextResponse.json(
    {
      ...status,
      oauthPending: pending?.status === "waiting",
      oauthError: pending?.status === "error" ? pending.error ?? null : null,
    },
    { status: 200 },
  );
}
