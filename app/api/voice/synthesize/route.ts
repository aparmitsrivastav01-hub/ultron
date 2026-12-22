import { NextResponse } from "next/server";

import { toSpeakableText } from "@/lib/voice/speech-text";
import { readTtsStatus, synthesizeSpeech, TtsError } from "@/lib/voice/tts";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const STATUS_BY_CODE: Record<string, number> = {
  GNANI_TTS_NOT_CONFIGURED: 503,
  GNANI_TTS_EMPTY: 400,
  GNANI_TTS_INVALID_KEY: 502,
  GNANI_TTS_RATE_LIMITED: 429,
  GNANI_TTS_TIMEOUT: 504,
  GNANI_TTS_UPSTREAM: 502,
  GNANI_TTS_BAD_RESPONSE: 502,
};

/** Reports whether voice output is configured, without revealing any secret. */
export async function GET() {
  const status = readTtsStatus();

  return NextResponse.json(
    {
      configured: status.configured,
      reason: status.reason,
      model: status.model,
      format: status.format,
      voiceProfile: status.voiceProfile,
      embeddingShape: status.embeddingShape,
      embeddingDtype: status.embeddingDtype,
    },
    { status: 200 },
  );
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { code: "INVALID_BODY", message: "The request could not be read." },
      { status: 400 },
    );
  }

  const text =
    typeof (body as { text?: unknown } | null)?.text === "string"
      ? toSpeakableText((body as { text: string }).text ?? "")
      : "";

  if (!text) {
    return NextResponse.json(
      {
        code: "INVALID_REQUEST",
        message: "Send the reply text that should be spoken.",
      },
      { status: 400 },
    );
  }

  try {
    const result = await synthesizeSpeech(text);

    return new Response(result.audio, {
      status: 200,
      headers: {
        "Content-Type": result.contentType,
        "Content-Length": String(result.audio.byteLength),
        "Cache-Control": "no-store",
        "X-Voice-Format": result.format,
      },
    });
  } catch (error) {
    if (error instanceof TtsError) {
      return NextResponse.json(
        { code: error.code, message: error.message },
        { status: STATUS_BY_CODE[error.code] ?? 502 },
      );
    }

    return NextResponse.json(
      {
        code: "TTS_UNAVAILABLE",
        message: "ULTRON could not prepare its voice. Please try again.",
      },
      { status: 500 },
    );
  }
}
