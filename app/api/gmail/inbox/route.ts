import { NextResponse } from "next/server";

import { getUnreadCount, listEmails } from "@/lib/gmail/client";
import { GmailError } from "@/lib/gmail/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function errorStatus(code: string): number {
  if (code === "GMAIL_NOT_CONFIGURED" || code === "GMAIL_NOT_CONNECTED") return 503;
  if (code === "GMAIL_AUTH_FAILED") return 401;
  if (code === "GMAIL_RATE_LIMITED") return 429;
  if (code === "GMAIL_NOT_FOUND") return 404;
  return 502;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const unreadOnly = url.searchParams.get("unreadOnly") === "true";
  const query = url.searchParams.get("q")?.trim() || (unreadOnly ? "is:unread in:inbox" : "in:inbox");
  const maxResults = Number.parseInt(url.searchParams.get("limit") ?? "15", 10);
  const pageToken = url.searchParams.get("pageToken") || undefined;

  try {
    const [list, unreadCount] = await Promise.all([
      listEmails({ query, maxResults: Number.isFinite(maxResults) ? maxResults : 15, pageToken }),
      getUnreadCount(),
    ]);

    return NextResponse.json({
      unreadCount,
      messages: list.messages,
      nextPageToken: list.nextPageToken,
      resultSizeEstimate: list.resultSizeEstimate,
    });
  } catch (error) {
    if (error instanceof GmailError) {
      return NextResponse.json(
        { code: error.code, message: error.message },
        { status: errorStatus(error.code) },
      );
    }
    return NextResponse.json(
      { code: "GMAIL_UPSTREAM", message: "Could not load Gmail inbox." },
      { status: 500 },
    );
  }
}
