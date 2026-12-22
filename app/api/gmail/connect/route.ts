import { NextResponse } from "next/server";

import { startGmailOAuthFlow } from "@/lib/gmail/oauth";
import { GmailError } from "@/lib/gmail/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Starts the PKCE loopback OAuth flow and opens Google's consent page in the system browser. */
export async function POST() {
  try {
    const result = await startGmailOAuthFlow();
    return NextResponse.json(
      {
        status: "waiting",
        authUrl: result.authUrl,
        redirectUri: result.redirectUri,
        browserOpened: result.browserOpened,
      },
      { status: 200 },
    );
  } catch (error) {
    if (error instanceof GmailError) {
      const status = error.code === "GMAIL_NOT_CONFIGURED" ? 503 : 500;
      return NextResponse.json(
        { code: error.code, message: error.message },
        { status },
      );
    }
    return NextResponse.json(
      { code: "GMAIL_OAUTH_FAILED", message: "Could not start Gmail sign-in." },
      { status: 500 },
    );
  }
}
