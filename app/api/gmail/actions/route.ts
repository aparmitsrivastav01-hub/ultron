import { NextResponse } from "next/server";

import {
  buildGmailApprovalPreview,
  classifyGmailToolRisk,
  executeGmailTool,
  isGmailTool,
} from "@/lib/gmail/tools";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Executes one allowlisted Gmail action from the UI panel.
 * Any action classified as `needs_confirmation` (send, reply, forward, delete
 * draft, bulk archive/label/read) refuses to run unless `approved: true`.
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as {
    tool?: unknown;
    args?: unknown;
    approved?: unknown;
  } | null;

  const tool = typeof body?.tool === "string" ? body.tool.trim() : "";
  const args =
    body?.args && typeof body.args === "object" && !Array.isArray(body.args)
      ? (body.args as Record<string, unknown>)
      : {};
  const approved = body?.approved === true;

  if (!isGmailTool(tool)) {
    return NextResponse.json(
      { code: "UNKNOWN_TOOL", message: "Unknown Gmail action." },
      { status: 400 },
    );
  }

  const assessment = classifyGmailToolRisk(tool, args);
  if (assessment.risk === "needs_confirmation" && !approved) {
    const preview = await buildGmailApprovalPreview(tool, args);
    return NextResponse.json(
      {
        code: "APPROVAL_REQUIRED",
        message: assessment.reason,
        preview,
      },
      { status: 409 },
    );
  }

  const outcome = await executeGmailTool(tool, args);
  return NextResponse.json(
    {
      ok: outcome.ok,
      detail: outcome.detail,
      result: JSON.parse(outcome.content),
    },
    { status: outcome.ok ? 200 : 400 },
  );
}
