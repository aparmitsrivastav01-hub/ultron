import { NextResponse } from "next/server";

import {
  acknowledgeVoiceSession,
  echoVoiceSession,
  getVoiceSession,
  MAX_AUDIO_CHUNK_BYTES,
  sendAudioToVoiceSession,
  stopVoiceSession,
} from "@/lib/voice/sessions";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const session = getVoiceSession(id);

  if (!session) {
    return NextResponse.json(
      {
        code: "VOICE_SESSION_MISSING",
        message: "This voice session has already ended.",
      },
      { status: 404 },
    );
  }

  const contentType = request.headers.get("content-type") ?? "";

  if (contentType.includes("application/json")) {
    let raw = "";
    try {
      raw = await request.text();
    } catch {
      raw = "";
    }

    let body: unknown = null;
    try {
      body = JSON.parse(raw) as unknown;
    } catch {
      body = raw;
    }

    const type = (body as { type?: unknown } | null)?.type;

    if (type === "stop") {
      await stopVoiceSession(id);
      return NextResponse.json({ ok: true });
    }

    // A JSON frame is a control message. Anything that is not "stop" is echoed
    // back on the event stream so the sender can confirm the session is live.
    echoVoiceSession(id, body);
    return NextResponse.json({ ok: true });
  }

  const audio = await request.arrayBuffer();

  if (audio.byteLength === 0) {
    acknowledgeVoiceSession(id);
    return NextResponse.json({ ok: true, accepted: 0 });
  }

  if (audio.byteLength > MAX_AUDIO_CHUNK_BYTES) {
    return NextResponse.json(
      {
        code: "AUDIO_CHUNK_TOO_LARGE",
        message: "That audio chunk was too large to forward.",
      },
      { status: 413 },
    );
  }

  const accepted = sendAudioToVoiceSession(id, Buffer.from(audio));

  if (!accepted) {
    return NextResponse.json(
      {
        code: "VOICE_STREAM_CLOSED",
        message: "The voice stream is no longer open.",
      },
      { status: 409 },
    );
  }

  return NextResponse.json({ ok: true, accepted: audio.byteLength });
}
