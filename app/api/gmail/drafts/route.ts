import { NextResponse } from "next/server";

import { createDraft, deleteDraft, getDrafts, updateDraft } from "@/lib/gmail/client";
import { GmailError } from "@/lib/gmail/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function mapStatus(error: GmailError): number {
  if (error.code === "GMAIL_NOT_CONFIGURED" || error.code === "GMAIL_NOT_CONNECTED") return 503;
  if (error.code === "GMAIL_INVALID_REQUEST") return 400;
  if (error.code === "GMAIL_NOT_FOUND") return 404;
  return 502;
}

export async function GET() {
  try {
    const drafts = await getDrafts(20);
    return NextResponse.json({ drafts });
  } catch (error) {
    if (error instanceof GmailError) {
      return NextResponse.json({ code: error.code, message: error.message }, { status: mapStatus(error) });
    }
    return NextResponse.json({ code: "GMAIL_UPSTREAM", message: "Could not load drafts." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) {
    return NextResponse.json({ code: "INVALID_BODY", message: "Invalid JSON body." }, { status: 400 });
  }
  try {
    const draft = await createDraft({
      to: String(body.to ?? ""),
      cc: typeof body.cc === "string" ? body.cc : undefined,
      bcc: typeof body.bcc === "string" ? body.bcc : undefined,
      subject: String(body.subject ?? ""),
      body: String(body.body ?? ""),
      threadId: typeof body.threadId === "string" ? body.threadId : undefined,
    });
    return NextResponse.json({ draft }, { status: 201 });
  } catch (error) {
    if (error instanceof GmailError) {
      return NextResponse.json({ code: error.code, message: error.message }, { status: mapStatus(error) });
    }
    return NextResponse.json({ code: "GMAIL_UPSTREAM", message: "Could not create draft." }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) {
    return NextResponse.json({ code: "INVALID_BODY", message: "Invalid JSON body." }, { status: 400 });
  }
  try {
    const draft = await updateDraft({
      draftId: String(body.draftId ?? ""),
      to: String(body.to ?? ""),
      cc: typeof body.cc === "string" ? body.cc : undefined,
      bcc: typeof body.bcc === "string" ? body.bcc : undefined,
      subject: String(body.subject ?? ""),
      body: String(body.body ?? ""),
      threadId: typeof body.threadId === "string" ? body.threadId : undefined,
    });
    return NextResponse.json({ draft });
  } catch (error) {
    if (error instanceof GmailError) {
      return NextResponse.json({ code: error.code, message: error.message }, { status: mapStatus(error) });
    }
    return NextResponse.json({ code: "GMAIL_UPSTREAM", message: "Could not update draft." }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const url = new URL(request.url);
  const draftId = url.searchParams.get("draftId") ?? "";
  try {
    const res = await deleteDraft(draftId);
    return NextResponse.json(res);
  } catch (error) {
    if (error instanceof GmailError) {
      return NextResponse.json({ code: error.code, message: error.message }, { status: mapStatus(error) });
    }
    return NextResponse.json({ code: "GMAIL_UPSTREAM", message: "Could not delete draft." }, { status: 500 });
  }
}
