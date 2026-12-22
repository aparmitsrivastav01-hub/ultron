import { NextResponse } from "next/server";

import { getScreenObserver } from "@/lib/observer/service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  const observer = getScreenObserver();
  return NextResponse.json(observer.getSnapshot(), { status: 200 });
}
