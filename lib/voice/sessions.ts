import { randomUUID } from "node:crypto";
import WebSocket from "ws";

import { readGnaniConfig } from "./config";
import type { VoiceEvent, VoiceSessionInfo } from "./types";

/** Gnani Prisma expects raw 16-bit mono PCM in 1,024-byte frames. */
export const FRAME_BYTES = 1024;
export const MAX_AUDIO_CHUNK_BYTES = FRAME_BYTES * 64;

const GNANI_STREAM_URL = "wss://api.vachana.ai/stt/v3/stream";
const SILENCE_FRAME_COUNT = 16;
const CONNECT_TIMEOUT_MS = 10_000;
/**
 * How long the final transcript is given after the stream is committed. Both
 * were several times larger, which added seconds of silence after every
 * command for a transcript that usually arrives in a few hundred milliseconds.
 */
const FINAL_TRANSCRIPT_TIMEOUT_MS = 2_000;
const FINAL_TRANSCRIPT_GRACE_MS = 500;
/** A stopped session stays parked this long, ready for an immediate follow-up. */
const SESSION_IDLE_MS = 12_000;
const SESSION_MAX_AGE_MS = 14 * 60 * 1000;
const SESSION_LINGER_MS = 5_000;
const BACKLOG_LIMIT = 64;

type Listener = (event: VoiceEvent) => void;

interface VoiceSession {
  id: string;
  socket: WebSocket;
  listeners: Set<Listener>;
  backlog: VoiceEvent[];
  transcriptCount: number;
  processingCount: number;
  stopping: boolean;
  stopped: boolean;
  createdAt: number;
  /** True while the session is parked and safe to hand to the next request. */
  reusable: boolean;
  lastActivityAt: number;
}

const sessions = new Map<string, VoiceSession>();

export class VoiceSessionError extends Error {
  code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "VoiceSessionError";
    this.code = code;
  }
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function toText(raw: WebSocket.RawData): string {
  if (Buffer.isBuffer(raw)) return raw.toString("utf8");
  if (Array.isArray(raw)) return Buffer.concat(raw).toString("utf8");
  return Buffer.from(raw).toString("utf8");
}

function parsePayload(raw: WebSocket.RawData): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(toText(raw));
    if (!parsed || typeof parsed !== "object") return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/**
 * Events that arrive before the browser opens its event stream are held here
 * so a fast provider response is never lost.
 */
function emit(session: VoiceSession, event: VoiceEvent): void {
  // The ready frame is sticky: every listener that attaches later replays it,
  // so a second tab or a reconnected stream still learns the session is live.
  if (event.type === "ready" || event.type === "ack") {
    session.backlog.push(event);
    if (session.backlog.length > BACKLOG_LIMIT) session.backlog.shift();
  } else if (session.listeners.size === 0) {
    session.backlog.push(event);
    if (session.backlog.length > BACKLOG_LIMIT) session.backlog.shift();
    return;
  }

  for (const listener of session.listeners) listener(event);
}

function closeSocket(session: VoiceSession): void {
  try {
    session.socket.removeAllListeners();
    session.socket.close();
  } catch {
    // The socket is already gone; nothing further to release.
  }
}

function releaseSession(session: VoiceSession): void {
  closeSocket(session);
  const timer = setTimeout(() => sessions.delete(session.id), SESSION_LINGER_MS);
  timer.unref?.();
}

/** Whether a provider connection may be handed to the next utterance. */
function sessionReuseEnabled(): boolean {
  const raw = process.env.GNANI_SESSION_REUSE?.trim().toLowerCase();
  return raw !== "false" && raw !== "0" && raw !== "off";
}

/**
 * Keeps a stopped connection open for a short while instead of closing it, so
 * an immediate follow-up question skips the TLS handshake and the provider's
 * own connection handshake entirely.
 */
function parkSession(session: VoiceSession): void {
  if (!sessionReuseEnabled()) {
    releaseSession(session);
    return;
  }

  session.reusable = true;
  session.lastActivityAt = Date.now();

  const timer = setTimeout(() => {
    if (!session.reusable) return;
    session.reusable = false;
    closeSocket(session);
    sessions.delete(session.id);
  }, SESSION_IDLE_MS);
  timer.unref?.();
}

/**
 * Hands back a parked, still-open connection if one is available. The caller
 * gets a session that is indistinguishable from a fresh one.
 */
function claimReusableSession(): VoiceSessionInfo | null {
  if (!sessionReuseEnabled()) return null;

  const now = Date.now();

  for (const session of sessions.values()) {
    if (!session.reusable || session.stopping || !session.stopped) continue;
    if (now - session.lastActivityAt > SESSION_IDLE_MS) continue;
    if (session.socket.readyState !== WebSocket.OPEN) continue;
    // Another browser stream is still attached: never share a live session.
    if (session.listeners.size > 0) continue;

    session.reusable = false;
    session.stopping = false;
    session.stopped = false;
    session.transcriptCount = 0;
    session.processingCount = 0;
    session.lastActivityAt = now;
    // Keep the sticky ready frame so the next event stream learns it is live.
    session.backlog = session.backlog.filter((event) => event.type === "ready");

    const config = readGnaniConfig();

    return {
      id: session.id,
      provider: "Gnani Prisma v3.0",
      sampleRate: config?.sampleRate ?? 16000,
      language: config?.languageCode ?? "[REDACTED]",
      reused: true,
    };
  }

  return null;
}

function pruneExpiredSessions(): void {
  const cutoff = Date.now() - SESSION_MAX_AGE_MS;
  for (const session of sessions.values()) {
    if (session.createdAt > cutoff) continue;
    session.stopped = true;
    emit(session, {
      type: "error",
      code: "VOICE_SESSION_EXPIRED",
      message: "This voice session ran for too long and was closed.",
    });
    releaseSession(session);
  }
}

export function getVoiceSession(id: string): { id: string; stopped: boolean } | null {
  const session = sessions.get(id);
  if (!session) return null;
  return { id: session.id, stopped: session.stopped };
}

export function subscribeToVoiceSession(id: string, listener: Listener): (() => void) | null {
  const session = sessions.get(id);
  if (!session) return null;

  session.listeners.add(listener);

  const readyEvents = session.backlog.filter(
    (event) => event.type === "ready" || event.type === "ack",
  );
  const pending = session.backlog.filter(
    (event) => event.type !== "ready" && event.type !== "ack",
  );
  session.backlog = readyEvents;

  for (const event of readyEvents) listener(event);
  for (const event of pending) listener(event);

  return () => {
    session.listeners.delete(listener);
  };
}

/**
 * Streams raw PCM bytes to the provider. The browser batches audio, so a chunk
 * may hold several frames; each is re-aligned to the 1,024-byte frame size the
 * provider expects before it is forwarded.
 */
const lastAckAt = new WeakMap<VoiceSession, number>();
const ACK_INTERVAL_MS = 1000;

/** Confirms receipt on the event stream, at most once a second. */
function acknowledge(session: VoiceSession): void {
  const now = Date.now();
  if (now - (lastAckAt.get(session) ?? 0) < ACK_INTERVAL_MS) return;
  lastAckAt.set(session, now);
  emit(session, { type: "ack" });
}

export function acknowledgeVoiceSession(id: string): boolean {
  const session = sessions.get(id);
  if (!session) return false;
  acknowledge(session);
  return true;
}

/**
 * Replays a control frame back on the event stream so the sender can see that
 * the session is still open and that its frame arrived intact.
 */
export function echoVoiceSession(id: string, payload: unknown): boolean {
  const session = sessions.get(id);
  if (!session) return false;
  emit(session, { type: "ack", received: payload });
  return true;
}

export function sendAudioToVoiceSession(id: string, chunk: Buffer): boolean {
  const session = sessions.get(id);
  if (!session || session.stopping || session.stopped) return false;
  if (session.socket.readyState !== WebSocket.OPEN) return false;

  for (let offset = 0; offset < chunk.length; offset += FRAME_BYTES) {
    const slice = chunk.subarray(offset, offset + FRAME_BYTES);
    const frame = Buffer.alloc(FRAME_BYTES);
    slice.copy(frame);
    session.socket.send(frame);
  }

  acknowledge(session);
  return true;
}

function handleProviderMessage(
  session: VoiceSession,
  payload: Record<string, unknown>,
  onConnected: () => void,
): void {
  const type = asString(payload.type);

  switch (type) {
    case "connected": {
      const config = readGnaniConfig();
      emit(session, {
        type: "ready",
        provider: "Gnani Prisma v3.0",
        sampleRate: config?.sampleRate ?? 16000,
        language: config?.languageCode ?? "indic-auto",
      });
      onConnected();
      return;
    }
    case "speech_start": {
      emit(session, { type: "speech" });
      return;
    }
    case "processing": {
      session.processingCount += 1;
      emit(session, { type: "processing" });
      return;
    }
    case "transcript": {
      const text = asString(payload.text)?.trim() ?? "";
      session.transcriptCount += 1;
      if (!text) return;
      emit(session, {
        type: "transcript",
        text,
        detectedLanguage: asString(payload.detected_language_code),
        latencyMs: asNumber(payload.latency),
        segmentIndex: asNumber(payload.segment_index),
      });
      return;
    }
    case "error": {
      emit(session, {
        type: "error",
        code: asString(payload.code) ?? "GNANI_STREAM_ERROR",
        message: asString(payload.message) ?? "Gnani reported a streaming error.",
      });
      return;
    }
    default:
      return;
  }
}

/**
 * Opens one provider stream per browser session. The API key stays on the
 * server and the browser only ever sees an opaque session id.
 */
export async function createVoiceSession(): Promise<VoiceSessionInfo> {
  const config = readGnaniConfig();
  if (!config) {
    throw new VoiceSessionError(
      "GNANI_NOT_CONFIGURED",
      "Voice is not configured on the server yet. Add the Gnani API key to the environment and restart.",
    );
  }

  pruneExpiredSessions();

  const reused = claimReusableSession();
  if (reused) return reused;

  const socket = new WebSocket(GNANI_STREAM_URL, {
    headers: {
      "x-api-key-id": config.apiKey,
      model: config.model,
      language_code: config.languageCode,
      format: config.format,
      "x-sample-rate": String(config.sampleRate),
    },
    handshakeTimeout: CONNECT_TIMEOUT_MS,
  });

  const session: VoiceSession = {
    id: randomUUID(),
    socket,
    listeners: new Set(),
    backlog: [],
    transcriptCount: 0,
    processingCount: 0,
    stopping: false,
    stopped: false,
    createdAt: Date.now(),
    reusable: false,
    lastActivityAt: Date.now(),
  };

  sessions.set(session.id, session);

  await new Promise<void>((resolve, reject) => {
    let settled = false;

    const finish = (error?: VoiceSessionError) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve();
    };

    const timer = setTimeout(() => {
      finish(
        new VoiceSessionError(
          "GNANI_TIMEOUT",
          "Gnani did not respond in time. Please try again.",
        ),
      );
      sessions.delete(session.id);
      closeSocket(session);
    }, CONNECT_TIMEOUT_MS);

    socket.on("message", (raw, isBinary) => {
      if (isBinary) return;
      const payload = parsePayload(raw);
      if (!payload) return;
      handleProviderMessage(session, payload, () => finish());
    });

    socket.on("error", () => {
      finish(
        new VoiceSessionError(
          "GNANI_UNREACHABLE",
          "Could not reach Gnani. Check the network connection and the API key.",
        ),
      );
    });

    socket.on("close", () => {
      finish(
        new VoiceSessionError(
          "GNANI_CLOSED",
          "The Gnani connection closed before it was ready.",
        ),
      );
      if (session.stopped) return;
      session.stopped = true;
      emit(session, {
        type: "error",
        code: "GNANI_CLOSED",
        message: "The voice connection closed unexpectedly.",
      });
      releaseSession(session);
    });
  });

  return {
    id: session.id,
    provider: "Gnani Prisma v3.0",
    sampleRate: config.sampleRate,
    language: config.languageCode,
  };
}

/**
 * Ends the session honestly: a short silence tail closes the last spoken
 * segment, then the final transcript is awaited before the browser is told the
 * stream stopped.
 */
export async function stopVoiceSession(id: string): Promise<void> {
  const session = sessions.get(id);
  if (!session || session.stopping || session.stopped) return;
  session.stopping = true;

  const socket = session.socket;
  if (socket.readyState === WebSocket.OPEN) {
    // The provider consumes frames in order, so the closing silence tail is
    // written immediately instead of being paced in real time. That removes
    // roughly half a second of pure waiting from every utterance.
    const silence = Buffer.alloc(FRAME_BYTES);
    for (let index = 0; index < SILENCE_FRAME_COUNT; index += 1) {
      if (socket.readyState !== WebSocket.OPEN) break;
      socket.send(silence);
    }

    if (socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({ type: "commit" }));
    }
  }

  const transcriptsBefore = session.transcriptCount;
  const processingBefore = session.processingCount;
  const graceDeadline = Date.now() + FINAL_TRANSCRIPT_GRACE_MS;
  const hardDeadline = Date.now() + FINAL_TRANSCRIPT_TIMEOUT_MS;

  while (Date.now() < hardDeadline) {
    if (session.transcriptCount > transcriptsBefore) break;
    const awaitingTranscript = session.processingCount > processingBefore;
    if (!awaitingTranscript && Date.now() >= graceDeadline) break;
    await delay(80);
  }

  session.stopped = true;
  session.stopping = false;
  emit(session, { type: "stopped" });
  parkSession(session);
}
