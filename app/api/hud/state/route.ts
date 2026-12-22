import { NextResponse } from "next/server";

import { getHudSnapshot, updateHudAssistantState } from "@/lib/hud/state";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  const snapshot = await getHudSnapshot();
  return NextResponse.json(snapshot, { status: 200 });
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "INVALID_BODY", message: "Expected JSON body." },
      { status: 400 },
    );
  }
  if (typeof body !== "object" || body === null) {
    return NextResponse.json(
      { error: "INVALID_BODY", message: "Expected JSON object." },
      { status: 400 },
    );
  }
  updateHudAssistantState(body as Record<string, unknown>);
  return NextResponse.json({ ok: true }, { status: 200 });
}
