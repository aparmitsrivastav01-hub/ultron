import { NextResponse } from "next/server";

import { triggerEmergencyStop } from "@/lib/hud/state";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST() {
  const result = await triggerEmergencyStop();
  return NextResponse.json({ ok: true, ...result }, { status: 200 });
}
