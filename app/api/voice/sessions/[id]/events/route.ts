import {
  acknowledgeVoiceSession,
  getVoiceSession,
  subscribeToVoiceSession,
} from "@/lib/voice/sessions";
import type { VoiceEvent } from "@/lib/voice/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const HEARTBEAT_MS = 15_000;

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const session = getVoiceSession(id);

  if (!session) {
    return Response.json(
      {
        code: "VOICE_SESSION_MISSING",
        message: "This voice session has already ended.",
      },
      { status: 404 },
    );
  }

  const encoder = new TextEncoder();
  let unsubscribe: (() => void) | null = null;
  let heartbeat: ReturnType<typeof setInterval> | null = null;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let finished = false;

      const finish = () => {
        if (finished) return;
        finished = true;
        if (heartbeat) clearInterval(heartbeat);
        unsubscribe?.();
        try {
          controller.close();
        } catch {
          // The stream was already closed by the runtime.
        }
      };

      const send = (event: VoiceEvent) => {
        if (finished) return;
        try {
          controller.enqueue(
            encoder.encode(
              `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n` +
                `data: ${JSON.stringify(event)}\n\n`,
            ),
          );
        } catch {
          finish();
          return;
        }
        if (event.type === "stopped") finish();
      };

      heartbeat = setInterval(() => {
        if (finished) return;
        try {
          controller.enqueue(encoder.encode(": ping\n\n"));
        } catch {
          finish();
        }
      }, HEARTBEAT_MS);

      unsubscribe = subscribeToVoiceSession(id, send);
      if (!unsubscribe) {
        send({
          type: "error",
          code: "VOICE_SESSION_MISSING",
          message: "This voice session has already ended.",
        });
        finish();
        return;
      }

      if (finished) {
        unsubscribe();
        unsubscribe = null;
      }
    },
    cancel() {
      if (heartbeat) clearInterval(heartbeat);
      unsubscribe?.();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}

/**
 * A control write on the event route: it only confirms that the session is
 * still open, so every attached listener sees a live event.
 */
export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  if (!getVoiceSession(id)) {
    return Response.json(
      {
        code: "VOICE_SESSION_MISSING",
        message: "This voice session has already ended.",
      },
      { status: 404 },
    );
  }

  acknowledgeVoiceSession(id);
  return Response.json({ ok: true });
}
