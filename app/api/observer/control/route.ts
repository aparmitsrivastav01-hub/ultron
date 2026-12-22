import { NextResponse } from "next/server";

import { getScreenObserver } from "@/lib/observer/service";
import type { ObserverControlAction } from "@/lib/observer/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const ALLOWED_ACTIONS = new Set<ObserverControlAction>([
  "start",
  "pause",
  "resume",
  "stop",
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

  const rawAction =
    typeof body === "object" && body !== null
      ? (body as Record<string, unknown>).action
      : null;
  if (
    typeof rawAction !== "string" ||
    !ALLOWED_ACTIONS.has(rawAction as ObserverControlAction)
  ) {
    return NextResponse.json(
      {
        error: "INVALID_ACTION",
        message: "action must be one of: start, pause, resume, stop.",
      },
      { status: 400 },
    );
  }

  const snapshot = getScreenObserver().control(rawAction as ObserverControlAction);
  return NextResponse.json(snapshot, { status: 200 });
}
