export type LatencyMarkName =
  | "audio_received"
  | "first_partial_transcript"
  | "final_transcript"
  | "llm_first_token"
  | "first_complete_sentence"
  | "tts_request_started"
  | "first_audio_byte"
  | "first_audio_playback";

/** The order a real request moves through, used for display only. */
export const LATENCY_MARK_ORDER: LatencyMarkName[] = [
  "audio_received",
  "first_partial_transcript",
  "final_transcript",
  "llm_first_token",
  "first_complete_sentence",
  "tts_request_started",
  "first_audio_byte",
  "first_audio_playback",
];

export const LATENCY_LABELS: Record<LatencyMarkName, string> = {
  audio_received: "Audio received",
  first_partial_transcript: "First partial transcript",
  final_transcript: "Final transcript",
  llm_first_token: "Model first token",
  first_complete_sentence: "First complete sentence",
  tts_request_started: "Speech request started",
  first_audio_byte: "First audio byte",
  first_audio_playback: "First audio playing",
};

export interface LatencyEntry {
  name: LatencyMarkName;
  label: string;
  elapsedMs: number;
}

export interface LatencySnapshot {
  startedAt: number;
  entries: LatencyEntry[];
  /** Milliseconds from the start of the command to the first audible word. */
  timeToFirstAudioMs: number | null;
  /** Milliseconds from the start of the command to the last recorded mark. */
  totalMs: number | null;
}

/**
 * Records when each stage of one request actually happened, measured on the
 * device that ran it. Nothing is stored or sent anywhere: the trace lives in
 * memory for the length of one reply.
 */
export class LatencyTrace {
  readonly startedAt: number;
  private readonly marks = new Map<LatencyMarkName, number>();

  constructor(startedAt: number = Date.now()) {
    this.startedAt = startedAt;
  }

  /** Only the first occurrence of a mark counts, so a retry never skews it. */
  mark(name: LatencyMarkName, at: number = Date.now()): void {
    if (this.marks.has(name)) return;
    this.marks.set(name, at);
  }

  has(name: LatencyMarkName): boolean {
    return this.marks.has(name);
  }

  elapsed(name: LatencyMarkName): number | null {
    const at = this.marks.get(name);
    return at === undefined ? null : Math.max(0, at - this.startedAt);
  }

  /**
   * End-to-end time to the first audible response, measured from the moment
   * the user finished giving the command. Falls back to the first audio byte
   * when playback never started, so the number is never invented.
   */
  timeToFirstAudioMs(): number | null {
    const first = this.marks.get("first_audio_playback") ?? this.marks.get("first_audio_byte");
    if (first === undefined) return null;

    const anchor =
      this.marks.get("audio_received") ??
      this.marks.get("final_transcript") ??
      this.startedAt;

    return Math.max(0, first - anchor);
  }

  snapshot(): LatencySnapshot {
    const entries: LatencyEntry[] = [];
    let last = 0;

    for (const name of LATENCY_MARK_ORDER) {
      const elapsedMs = this.elapsed(name);
      if (elapsedMs === null) continue;
      entries.push({ name, label: LATENCY_LABELS[name], elapsedMs });
      if (elapsedMs > last) last = elapsedMs;
    }

    return {
      startedAt: this.startedAt,
      entries,
      timeToFirstAudioMs: this.timeToFirstAudioMs(),
      totalMs: entries.length > 0 ? last : null,
    };
  }
}

/** Short, readable duration: "820 ms" or "1.24 s". */
export function formatDuration(milliseconds: number): string {
  if (!Number.isFinite(milliseconds) || milliseconds < 0) return "—";
  if (milliseconds < 1000) return `${Math.round(milliseconds)} ms`;
  return `${(milliseconds / 1000).toFixed(2)} s`;
}
