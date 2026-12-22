import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";

/**
 * Gnani Timbre / Voice Cloning text-to-speech (REST).
 *
 * Official contract (docs.gnani.ai/api/VC/vc-inference):
 *   POST https://api.vachana.ai/api/v1/tts/inference
 *   header: X-API-Key-ID
 *   body:   { text, model, audio_config, speaker_embedding }
 *   reply:  binary audio in the requested container
 *
 * A cloned voice is addressed by its speaker embedding (the
 * `data.voice_clone_embedding` object returned by the Voice Clone Embeddings
 * endpoint), never by a profile display name. The key and the embedding stay
 * on the server.
 */

const GNANI_TTS_URL = "https://api.vachana.ai/api/v1/tts/inference";
const DEFAULT_MODEL = "vachana-vc-v1";
const DEFAULT_FORMAT: TtsFormat = "wav";
const DEFAULT_SAMPLE_RATE = 24_000;
/** Documented per-request limit for voice-cloned speech. */
export const MAX_TTS_TEXT_CHARS = 2048;
const REQUEST_TIMEOUT_MS = 30_000;

export type TtsFormat = "wav" | "mp3" | "ogg";

export interface SpeakerEmbedding {
  embedding: string;
  shape: number[];
  dtype: string;
}

export interface TtsConfig {
  apiKey: string;
  model: string;
  format: TtsFormat;
  sampleRate: number;
  speakerEmbedding: SpeakerEmbedding;
  /** Optional label for display only. It is never sent to the provider. */
  voiceProfile: string | null;
}

export type TtsErrorCode =
  | "GNANI_TTS_NOT_CONFIGURED"
  | "GNANI_TTS_EMPTY"
  | "GNANI_TTS_INVALID_KEY"
  | "GNANI_TTS_RATE_LIMITED"
  | "GNANI_TTS_TIMEOUT"
  | "GNANI_TTS_UPSTREAM"
  | "GNANI_TTS_BAD_RESPONSE";

export class TtsError extends Error {
  readonly code: TtsErrorCode;
  readonly status?: number;

  constructor(code: TtsErrorCode, message: string, status?: number) {
    super(message);
    this.name = "TtsError";
    this.code = code;
    this.status = status;
  }
}

export interface SynthesizedAudio {
  audio: ArrayBuffer;
  contentType: string;
  format: TtsFormat;
  /** When the provider started returning audio. */
  firstByteAt: number;
  /** When the complete audio was in hand. */
  completedAt: number;
  /** True when an identical sentence was already synthesised and reused. */
  fromCache: boolean;
}

/**
 * Sentence-level cache. Identical text never costs a second provider request,
 * which matters most for the short filler sentences a reply tends to repeat.
 */
const CACHE_LIMIT = 64;
const responseCache = new Map<string, SynthesizedAudio>();

function cacheKey(text: string, config: TtsConfig): string {
  return createHash("sha256")
    .update(
      [config.model, config.format, config.sampleRate, config.voiceProfile ?? "", text].join("\u0000"),
    )
    .digest("hex");
}

function remember(key: string, value: SynthesizedAudio): void {
  responseCache.set(key, value);
  while (responseCache.size > CACHE_LIMIT) {
    const oldest = responseCache.keys().next().value;
    if (oldest === undefined) break;
    responseCache.delete(oldest);
  }
}

/** Clears the sentence cache. Exported for tests. */
export function clearTtsCache(): void {
  responseCache.clear();
}

const CONTENT_TYPES: Record<TtsFormat, string> = {
  wav: "audio/wav",
  mp3: "audio/mpeg",
  ogg: "audio/ogg",
};

/**
 * A git-ignored file the helper script writes the speaker embedding into, so a
 * cloned voice can be connected without pasting a long JSON value anywhere.
 */
export const EMBEDDING_FILE = ".env.speaker.local";

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : null;
}

function toEmbedding(value: unknown): SpeakerEmbedding | null {
  const record = asRecord(value);
  if (!record) return null;

  const embedding = record.embedding;
  const shape = record.shape;
  const dtype = record.dtype;

  if (typeof embedding !== "string" || embedding.length === 0) return null;
  if (typeof dtype !== "string" || dtype.length === 0) return null;
  if (!Array.isArray(shape) || shape.length === 0) return null;
  if (!shape.every((entry) => typeof entry === "number")) return null;

  return { embedding, shape: shape as number[], dtype };
}

/**
 * Accepts the embedding as inline JSON, as a path to a JSON file, or as the
 * full Voice Clone Embeddings response, and pulls out the one object the
 * provider expects unchanged.
 */
function parseSpeakerEmbedding(raw: string): SpeakerEmbedding | null {
  const value = raw.trim();
  if (!value) return null;

  let text = value;
  if (!value.startsWith("{")) {
    try {
      const path = isAbsolute(value) ? value : resolve(process.cwd(), value);
      text = readFileSync(path, "utf8");
    } catch {
      return null;
    }
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    return null;
  }

  const direct = toEmbedding(parsed);
  if (direct) return direct;

  const data = asRecord(asRecord(parsed)?.data);
  return toEmbedding(data?.voice_clone_embedding);
}

function readFormat(): TtsFormat {
  const value = process.env.GNANI_TTS_FORMAT?.trim().toLowerCase();
  if (value === "mp3" || value === "ogg" || value === "wav") return value;
  return DEFAULT_FORMAT;
}

function readSampleRate(): number {
  const parsed = Number.parseInt(process.env.GNANI_TTS_SAMPLE_RATE ?? "", 10);
  if (!Number.isFinite(parsed)) return DEFAULT_SAMPLE_RATE;
  if (parsed < 8000 || parsed > 44100) return DEFAULT_SAMPLE_RATE;
  return parsed;
}

function readRawEmbedding(): string {
  const fromEnv =
    process.env.GNANI_TTS_SPEAKER_EMBEDDING?.trim() ||
    process.env.GNANI_TTS_SPEAKER_EMBEDDING_PATH?.trim() ||
    "";
  if (fromEnv) return fromEnv;

  try {
    return readFileSync(resolve(process.cwd(), EMBEDDING_FILE), "utf8").trim();
  } catch {
    return "";
  }
}

export type TtsConfigReason =
  | "ready"
  | "disabled"
  | "missing_api_key"
  | "missing_speaker_embedding";

export interface TtsStatus {
  configured: boolean;
  reason: TtsConfigReason;
  model: string | null;
  format: TtsFormat | null;
  voiceProfile: string | null;
  embeddingShape: number[] | null;
  embeddingDtype: string | null;
}

/** Non-secret diagnostics: what is set, what is missing, and how to fix it. */
export function readTtsStatus(): TtsStatus {
  const enabled = process.env.GNANI_TTS_ENABLED?.trim().toLowerCase();
  const disabled = enabled === "false" || enabled === "0" || enabled === "off";

  if (disabled) {
    return {
      configured: false,
      reason: "disabled",
      model: null,
      format: null,
      voiceProfile: process.env.GNANI_TTS_VOICE_PROFILE?.trim() || null,
      embeddingShape: null,
      embeddingDtype: null,
    };
  }

  const apiKey = process.env.GNANI_API_KEY?.trim();
  if (!apiKey) {
    return {
      configured: false,
      reason: "missing_api_key",
      model: null,
      format: null,
      voiceProfile: process.env.GNANI_TTS_VOICE_PROFILE?.trim() || null,
      embeddingShape: null,
      embeddingDtype: null,
    };
  }

  const speakerEmbedding = parseSpeakerEmbedding(readRawEmbedding());
  if (!speakerEmbedding) {
    return {
      configured: false,
      reason: "missing_speaker_embedding",
      model: null,
      format: null,
      voiceProfile: process.env.GNANI_TTS_VOICE_PROFILE?.trim() || null,
      embeddingShape: null,
      embeddingDtype: null,
    };
  }

  return {
    configured: true,
    reason: "ready",
    model: process.env.GNANI_TTS_MODEL?.trim() || DEFAULT_MODEL,
    format: readFormat(),
    voiceProfile: process.env.GNANI_TTS_VOICE_PROFILE?.trim() || null,
    embeddingShape: speakerEmbedding.shape,
    embeddingDtype: speakerEmbedding.dtype,
  };
}

/**
 * Reads the voice-output settings from the server environment. Returns null
 * when voice output is switched off or incomplete, so the caller can report
 * that plainly instead of pretending speech is available.
 */
export function readTtsConfig(): TtsConfig | null {
  const status = readTtsStatus();
  if (!status.configured) return null;

  const apiKey = process.env.GNANI_API_KEY?.trim();
  const speakerEmbedding = parseSpeakerEmbedding(readRawEmbedding());
  if (!apiKey || !speakerEmbedding) return null;

  return {
    apiKey,
    model: status.model ?? DEFAULT_MODEL,
    format: status.format ?? DEFAULT_FORMAT,
    sampleRate: readSampleRate(),
    speakerEmbedding,
    voiceProfile: status.voiceProfile,
  };
}

function buildAudioConfig(config: TtsConfig): Record<string, unknown> {
  if (config.format === "mp3") {
    return { container: "mp3", sample_rate: config.sampleRate, bitrate: "128k" };
  }

  if (config.format === "ogg") {
    return { container: "ogg", sample_rate: config.sampleRate };
  }

  return {
    sample_rate: config.sampleRate,
    num_channels: 1,
    sample_width: 2,
    encoding: "linear_pcm",
    container: "wav",
  };
}

function upstreamMessage(payload: unknown): string | null {
  const record = asRecord(payload);
  if (!record) return null;
  const message = record.message ?? record.detail ?? record.error;
  return typeof message === "string" && message.trim() ? message.trim() : null;
}

/**
 * Turns final assistant text into speech in the configured cloned voice.
 * Long replies are chunked by the caller; this function speaks one request.
 */
export async function synthesizeSpeech(text: string): Promise<SynthesizedAudio> {
  const config = readTtsConfig();
  if (!config) {
    const status = readTtsStatus();
    throw new TtsError(
      "GNANI_TTS_NOT_CONFIGURED",
      status.reason === "disabled"
        ? "Voice replies are switched off. Set GNANI_TTS_ENABLED=true to turn them on."
        : status.reason === "missing_api_key"
          ? "Voice replies need GNANI_API_KEY on the server."
          : "Voice replies are not configured on this server yet. Add the speaker embedding for your cloned voice: run `bun scripts/create-speaker-embedding.ts <clip.wav>` or set GNANI_TTS_SPEAKER_EMBEDDING.",
    );
  }

  const spoken = text.trim().slice(0, MAX_TTS_TEXT_CHARS);
  if (!spoken) {
    throw new TtsError("GNANI_TTS_EMPTY", "There was no text to speak.");
  }

  const key = cacheKey(spoken, config);
  const cached = responseCache.get(key);
  if (cached) {
    const now = Date.now();
    return { ...cached, firstByteAt: now, completedAt: now, fromCache: true };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(GNANI_TTS_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-API-Key-ID": config.apiKey,
      },
      body: JSON.stringify({
        text: spoken,
        model: config.model,
        audio_config: buildAudioConfig(config),
        speaker_embedding: config.speakerEmbedding,
      }),
      signal: controller.signal,
      cache: "no-store",
    });

    const firstByteAt = Date.now();
    const contentType = (response.headers.get("content-type") ?? "").toLowerCase();

    if (!response.ok) {
      const payload: unknown = contentType.includes("json")
        ? await response.json().catch(() => null)
        : null;
      const detail = upstreamMessage(payload);

      if (response.status === 401 || response.status === 403) {
        throw new TtsError(
          "GNANI_TTS_INVALID_KEY",
          "The Gnani API key was rejected for voice output. Check GNANI_API_KEY.",
          response.status,
        );
      }
      if (response.status === 429) {
        throw new TtsError(
          "GNANI_TTS_RATE_LIMITED",
          "The voice service is busy right now. Please try again in a moment.",
          response.status,
        );
      }

      throw new TtsError(
        "GNANI_TTS_UPSTREAM",
        detail
          ? `The voice service rejected the request: ${detail}`
          : "The voice service rejected the request.",
        response.status,
      );
    }

    if (contentType.includes("json")) {
      const payload: unknown = await response.json().catch(() => null);
      const detail = upstreamMessage(payload);
      throw new TtsError(
        "GNANI_TTS_BAD_RESPONSE",
        detail
          ? `The voice service did not return audio: ${detail}`
          : "The voice service did not return audio.",
      );
    }

    const audio = await response.arrayBuffer();
    if (audio.byteLength === 0) {
      throw new TtsError(
        "GNANI_TTS_BAD_RESPONSE",
        "The voice service returned no audio.",
      );
    }

    const result: SynthesizedAudio = {
      audio,
      contentType: contentType.startsWith("audio/")
        ? contentType.split(";")[0]
        : CONTENT_TYPES[config.format],
      format: config.format,
      firstByteAt,
      completedAt: Date.now(),
      fromCache: false,
    };

    remember(key, result);
    return result;
  } catch (error) {
    if (error instanceof TtsError) throw error;

    if (error instanceof Error && error.name === "AbortError") {
      throw new TtsError(
        "GNANI_TTS_TIMEOUT",
        "The voice service took too long to answer.",
      );
    }

    throw new TtsError(
      "GNANI_TTS_UPSTREAM",
      "The voice service could not be reached.",
    );
  } finally {
    clearTimeout(timer);
  }
}
