import { NextResponse } from "next/server";

import { RouterError } from "@/lib/assistant/router";
import { getUnreadCount, listEmails } from "@/lib/gmail/client";
import { generateEmailBriefing } from "@/lib/gmail/intelligence";
import { GmailError } from "@/lib/gmail/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Generates a real Mayson AI Router structured briefing of the connected inbox. */
export async function POST() {
  try {
    const [inbox, unreadCount] = await Promise.all([
      listEmails({ query: "in:inbox", maxResults: 20 }),
      getUnreadCount(),
    ]);
    const briefing = await generateEmailBriefing(inbox.messages, unreadCount);
    return NextResponse.json(briefing, { status: 200 });
  } catch (error) {
    if (error instanceof GmailError) {
      const status =
        error.code === "GMAIL_NOT_CONFIGURED" || error.code === "GMAIL_NOT_CONNECTED"
          ? 503
          : error.code === "GMAIL_AUTH_FAILED"
            ? 401
            : 502;
      return NextResponse.json({ code: error.code, message: error.message }, { status });
    }
    if (error instanceof RouterError) {
      return NextResponse.json({ code: error.code, message: error.message }, { status: 502 });
    }
    return NextResponse.json(
      { code: "BRIEFING_FAILED", message: "Could not generate inbox briefing." },
      { status: 500 },
    );
  }
}
