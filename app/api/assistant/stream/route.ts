import { NextResponse } from "next/server";

import {
  formatTaskContextNote,
  isRecordValue,
  parseMessages,
  parseTaskContext,
  SYSTEM_PROMPT,
} from "@/lib/assistant/prompt";
import { runAgent, type PendingApproval } from "@/lib/assistant/agent";
import { rememberApproval, takeApproval } from "@/lib/assistant/approvals";
import {
  chooseModel,
  readRouterConfig,
  RouterError,
} from "@/lib/assistant/router";
import { TOOL_INSTRUCTIONS } from "@/lib/assistant/tools";
import { tinyFishConfigured } from "@/lib/assistant/tinyfish";
import {
  computerBackendAvailable,
  COMPUTER_OFFLINE_INSTRUCTION,
  COMPUTER_TOOL_INSTRUCTIONS,
} from "@/lib/computer/tools";
import { gmailConnected } from "@/lib/gmail/oauth";
import { GMAIL_TOOL_INSTRUCTIONS } from "@/lib/gmail/tools";
import { SentenceBuffer } from "@/lib/assistant/sentence-buffer";
import { toSpeakableText } from "@/lib/voice/speech-text";
import { readTtsStatus, synthesizeSpeech, TtsError } from "@/lib/voice/tts";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * The voice service rejects a second request while one is still running
 * (it answers 429), so sentences are synthesised one at a time. Playback still
 * overlaps: sentence N+1 is being prepared while sentence N is being heard.
 */
const MAX_CONCURRENT_TTS = 1;
/** How many times a rate-limited sentence is retried before giving up. */
const TTS_RETRIES = 2;
/** A reply this long is already more than a voice should read out. */
const MAX_QUEUED_SENTENCES = 24;
/** Cap on a single spoken sentence, matching the provider's own limit. */
const MAX_SENTENCE_CHARS = 200;

interface PendingAudio {
  index: number;
  text: string;
  mime: string;
  base64: string;
  firstByteAt: number;
  completedAt: number;
  fromCache: boolean;
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

interface ApprovalDecision {
  id: string;
  decision: "approve" | "decline";
}

/** Reads the owner's answer to a pending action, if this request carries one. */
function parseApproval(body: unknown): ApprovalDecision | null {
  const root = isRecordValue(body) ? body : null;
  const raw = root?.approval;
  if (!raw || typeof raw !== "object") return null;

  const record = raw as Record<string, unknown>;
  const id = typeof record.id === "string" ? record.id.trim() : "";
  const decision =
    record.decision === "approve" || record.decision === "decline"
      ? record.decision
      : null;

  if (!id || !decision) return null;
  return { id, decision };
}

/** Waits before retrying a sentence the voice service was too busy to take. */
async function synthesizeWithRetry(text: string): Promise<Awaited<ReturnType<typeof synthesizeSpeech>>> {
  let lastError: unknown;

  for (let attempt = 0; attempt <= TTS_RETRIES; attempt += 1) {
    try {
      return await synthesizeSpeech(text);
    } catch (error) {
      lastError = error;
      const retryable = error instanceof TtsError && error.code === "GNANI_TTS_RATE_LIMITED";
      if (!retryable || attempt === TTS_RETRIES) break;
      await delay(400 * (attempt + 1));
    }
  }

  throw lastError;
}

function streamFrame(event: string, data: unknown): Uint8Array {
  const encoder = new TextEncoder();
  return encoder.encode(`${JSON.stringify({ event, data })}\n`);
}

/**
 * Streams one assistant reply as newline-delimited JSON, one object per line.
 *
 * This is a single request/response stream, not a broadcast channel: each
 * request carries its own messages and its own audio.
 *
 * `token`     — model text as it arrives, for the on-screen reply
 * `sentence`  — a finished sentence, ready to speak
 * `audio`     — synthesised audio for one sentence, base64 encoded
 * `mark`      — a server-side timing point
 * `done`      — the reply is complete
 * `error`     — something failed; `fatal` says whether the reply stopped
 *
 * Speech starts on the first finished sentence, while the model is still
 * writing the rest. Sentences are synthesised one at a time (the voice service
 * rejects concurrent requests) but always emitted in order, so playback can
 * never reorder or skip one.
 */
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

  const messages = parseMessages(body);
  const approval = parseApproval(body);
  const last = messages[messages.length - 1];

  if (!approval && (!last || last.role !== "user")) {
    return NextResponse.json(
      {
        code: "INVALID_REQUEST",
        message: "Send at least one message from you for ULTRON to answer.",
      },
      { status: 400 },
    );
  }

  const config = readRouterConfig();
  if (!config) {
    return NextResponse.json(
      {
        code: "ROUTER_NOT_CONFIGURED",
        message: "The model router is not configured on this server yet.",
      },
      { status: 503 },
    );
  }

  const wantsVoice =
    (body as { voice?: unknown } | null)?.voice !== false &&
    readTtsStatus().configured;

  const startedAt = Date.now();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;

      const send = (event: string, data: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(streamFrame(event, data));
        } catch {
          closed = true;
        }
      };

      const finish = () => {
        if (closed) return;
        closed = true;
        try {
          controller.close();
        } catch {
          // The stream was already closed by the client.
        }
      };

      request.signal.addEventListener("abort", () => {
        closed = true;
      });

      // A pending action the owner is answering, or a clear reason it is gone.
      const waiting = approval ? takeApproval(approval.id) : null;
      if (approval && !waiting) {
        send("error", {
          code: "APPROVAL_EXPIRED",
          message:
            "That approval has expired or was already used. Ask again and I will prepare it once more.",
          fatal: true,
        });
        finish();
        return;
      }

      let stopped = false;
      const pending = new Map<number, PendingAudio>();
      const failed = new Set<number>();
      const queue: Array<{ index: number; text: string }> = [];
      let nextToEmit = 0;
      let inFlight = 0;

      const flushOrdered = () => {
        for (;;) {
          if (failed.has(nextToEmit)) {
            failed.delete(nextToEmit);
            nextToEmit += 1;
            continue;
          }
          const item = pending.get(nextToEmit);
          if (!item) return;
          pending.delete(nextToEmit);
          send("audio", item);
          nextToEmit += 1;
        }
      };

      const pump = () => {
        if (!wantsVoice) return;

        while (!stopped && inFlight < MAX_CONCURRENT_TTS && queue.length > 0) {
          const job = queue.shift();
          if (!job) break;

          inFlight += 1;
          send("mark", {
            name: "tts_request_started",
            index: job.index,
            at: Date.now(),
          });

          synthesizeWithRetry(job.text)
            .then((result) => {
              if (stopped) return;
              pending.set(job.index, {
                index: job.index,
                text: job.text,
                mime: result.contentType,
                base64: Buffer.from(result.audio).toString("base64"),
                firstByteAt: result.firstByteAt,
                completedAt: result.completedAt,
                fromCache: result.fromCache,
              });
              flushOrdered();
            })
            .catch((error: unknown) => {
              if (stopped) return;
              failed.add(job.index);
              send("error", {
                code: error instanceof TtsError ? error.code : "TTS_UNAVAILABLE",
                message:
                  error instanceof TtsError
                    ? error.message
                    : "ULTRON could not prepare its voice.",
                fatal: false,
              });
              flushOrdered();
            })
            .finally(() => {
              inFlight -= 1;
              pump();
            });
        }
      };

      try {
        const routing =
          approval && waiting
            ? { model: waiting.model, effort: waiting.effort }
            : chooseModel(config, messages);
        send("mark", { name: "llm_request_started", at: startedAt });

        const buffer = new SentenceBuffer({ maxChars: MAX_SENTENCE_CHARS });
        let speechIndex = 0;
        let full = "";
        let markedFirstSentence = false;

        const speak = (raw: string) => {
          const speakable = toSpeakableText(raw).slice(0, MAX_SENTENCE_CHARS);
          if (!speakable) return;

          const index = speechIndex;
          speechIndex += 1;

          if (!markedFirstSentence) {
            markedFirstSentence = true;
            send("mark", {
              name: "first_complete_sentence",
              index,
              at: Date.now(),
            });
          }

          send("sentence", { index, text: speakable });

          if (wantsVoice && queue.length < MAX_QUEUED_SENTENCES) {
            queue.push({ index, text: speakable });
            pump();
          }
        };

        const taskContext = parseTaskContext(body);
        const contextNote = formatTaskContextNote(taskContext);
        const [hasGmail, hasComputer] = await Promise.all([
          gmailConnected(),
          computerBackendAvailable(),
        ]);
        const systemContent = [
          SYSTEM_PROMPT,
          ...(tinyFishConfigured() ? [TOOL_INSTRUCTIONS] : []),
          ...(hasGmail ? [GMAIL_TOOL_INSTRUCTIONS] : []),
          hasComputer ? COMPUTER_TOOL_INSTRUCTIONS : COMPUTER_OFFLINE_INSTRUCTION,
          ...(contextNote ? [contextNote] : []),
        ].join(" ");

        const result = await runAgent({
          messages: [
            {
              role: "system",
              content: systemContent,
            },
            ...messages,
          ],
          model: routing.model,
          effort: routing.effort,
          resume:
            approval && waiting
              ? {
                  history: waiting.history,
                  queue: waiting.queue,
                  model: waiting.model,
                  effort: waiting.effort,
                  decision: approval.decision,
                }
              : undefined,
          hooks: {
            onText(delta: string) {
              if (stopped) return;
              full += delta;
              send("token", { text: delta });

              for (const chunk of buffer.push(delta)) speak(chunk.raw);
            },
            onActivity(activity) {
              send("activity", activity);
            },
            onSources(found) {
              for (const source of found) send("source", source);
            },
            onApproval(pendingApproval: PendingApproval) {
              rememberApproval(pendingApproval);
              send("approval_required", pendingApproval.request);
            },
          },
        });

        if (!stopped) {
          for (const chunk of buffer.flush()) speak(chunk.raw);
        }

        // Never close the stream while a sentence is still being spoken.
        while (inFlight > 0 && !stopped) await delay(20);
        flushOrdered();

        if (!stopped) {
          const text = full.trim();

          if (result.pending) {
            // The stream ends here on purpose: the owner has to decide before
            // anything that could change a website is allowed to run.
            send("done", {
              text,
              model: result.model,
              voice: wantsVoice,
              firstTokenAt: result.firstTokenAt,
              serverMs: Date.now() - startedAt,
              awaitingApproval: true,
            });
          } else if (!text) {
            send("error", {
              code: "ROUTER_BAD_RESPONSE",
              message: "The model router returned an empty response.",
              fatal: true,
            });
          } else {
            send("done", {
              text,
              model: result.model,
              voice: wantsVoice,
              firstTokenAt: result.firstTokenAt,
              serverMs: Date.now() - startedAt,
            });
          }
        }
      } catch (error) {
        stopped = true;

        if (error instanceof RouterError) {
          send("error", {
            code: error.code,
            message: error.message,
            fatal: true,
          });
        } else {
          send("error", {
            code: "ASSISTANT_UNAVAILABLE",
            message: "ULTRON could not answer that request. Please try again.",
            fatal: true,
          });
        }
      } finally {
        stopped = true;
        finish();
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
