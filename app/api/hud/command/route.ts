import { NextResponse } from "next/server";

import { pushHudCommand } from "@/lib/hud/state";
import type { HudCommandAction } from "@/lib/hud/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const ALLOWED_COMMANDS = new Set<HudCommandAction>([
  "toggle_voice",
  "toggle_mute",
  "focus_main",
]);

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
  const action =
    typeof body === "object" && body !== null
      ? (body as Record<string, unknown>).action
      : null;

  if (typeof action !== "string" || !ALLOWED_COMMANDS.has(action as HudCommandAction)) {
    return NextResponse.json(
      { error: "INVALID_ACTION", message: "Unsupported HUD command." },
      { status: 400 },
    );
  }

  const state = pushHudCommand(action as HudCommandAction);
  return NextResponse.json(
    { ok: true, commandSeq: state.commandSeq, lastCommand: state.lastCommand },
    { status: 200 },
  );
}
