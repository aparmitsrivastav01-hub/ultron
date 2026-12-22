export type VoiceEvent =
  | {
      type: "ready";
      provider: string;
      sampleRate: number;
      language: string;
    }
  | { type: "speech" }
  | { type: "ack"; received?: unknown }
  | { type: "processing" }
  | {
      type: "transcript";
      text: string;
      detectedLanguage: string | null;
      latencyMs: number | null;
      segmentIndex: number | null;
    }
  | { type: "error"; code: string; message: string }
  | { type: "stopped" };

export interface VoiceSessionInfo {
  id: string;
  provider: string;
  sampleRate: number;
  language: string;
  /** True when an existing provider connection was handed back instead of a new one. */
  reused?: boolean;
}

export interface VoiceFailure {
  code: string;
  message: string;
}
