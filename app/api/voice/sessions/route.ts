import { NextResponse } from "next/server";

import { createVoiceSession, VoiceSessionError } from "@/lib/voice/sessions";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST() {
  try {
    const session = await createVoiceSession();
    return NextResponse.json(session, { status: 201 });
  } catch (error) {
    if (error instanceof VoiceSessionError) {
      const status = error.code === "GNANI_NOT_CONFIGURED" ? 503 : 502;
      return NextResponse.json(
        { code: error.code, message: error.message },
        { status },
      );
    }

    return NextResponse.json(
      {
        code: "VOICE_UNAVAILABLE",
        message: "The voice service could not start. Please try again.",
      },
      { status: 500 },
    );
  }
}
