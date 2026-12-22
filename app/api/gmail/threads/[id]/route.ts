import { NextResponse } from "next/server";

import { getThread } from "@/lib/gmail/client";
import { GmailError } from "@/lib/gmail/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  try {
    const thread = await getThread(id);
    return NextResponse.json({ thread });
  } catch (error) {
    if (error instanceof GmailError) {
      const status =
        error.code === "GMAIL_NOT_CONFIGURED" || error.code === "GMAIL_NOT_CONNECTED"
          ? 503
          : error.code === "GMAIL_NOT_FOUND"
            ? 404
            : 502;
      return NextResponse.json({ code: error.code, message: error.message }, { status });
    }
    return NextResponse.json(
      { code: "GMAIL_UPSTREAM", message: "Could not load that thread." },
      { status: 500 },
    );
  }
}
