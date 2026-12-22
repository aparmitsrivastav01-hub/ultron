"use client";

import { useEffect, useRef } from "react";
import {
  ArrowUp,
  LoaderCircle,
  Mic,
  Square,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";

import type { AssistantState } from "@/lib/assistant/types";
import Waveform from "./Waveform";

interface VoiceComposerProps {
  draft: string;
  onDraftChange: (value: string) => void;
  onSubmit: () => void;
  sending: boolean;
  micSupported: boolean;
  listening: boolean;
  connecting: boolean;
  finalizing: boolean;
  transcript: string;
  audioLevel: number;
  assistantState: AssistantState;
  voiceReplies: boolean;
  onToggleVoiceReplies: () => void;
  onStartVoice: () => void;
  onStopVoice: () => void;
  onClearTranscript: () => void;
}

/**
 * Raycast / Claude Desktop inspired unified voice + text command dock.
 * Displays the live recognized transcript strip only when voice input is
 * active or text has been captured.
 */
export default function VoiceInputPanel({
  draft,
  onDraftChange,
  onSubmit,
  sending,
  micSupported,
  listening,
  connecting,
  finalizing,
  transcript,
  audioLevel,
  assistantState,
  voiceReplies,
  onToggleVoiceReplies,
  onStartVoice,
  onStopVoice,
  onClearTranscript,
}: VoiceComposerProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const busyVoice = connecting || finalizing;
  const canSend = Boolean(draft.trim() || transcript.trim()) && !sending;
  const showTranscriptBar = listening || connecting || finalizing || Boolean(transcript.trim());

  // Auto-grow the textarea cleanly up to 180px.
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [draft]);

  const micTitle = connecting
    ? "Connecting to Gnani…"
    : finalizing
      ? "Finishing transcript…"
      : listening
        ? "Stop listening (Ctrl+Shift+M)"
        : micSupported
          ? "Start voice input (Ctrl+Shift+M)"
          : "Microphone and AudioWorklet required";

  return (
    <div className="w-full overflow-hidden rounded-2xl border border-[#E5E5E2] bg-[#FFFFFF] shadow-[0_16px_48px_rgba(11,11,12,0.06)] transition-[border-color,box-shadow] focus-within:border-[#0B0B0C]/35 focus-within:shadow-[0_16px_48px_rgba(11,11,12,0.09),0_0_0_1px_rgba(11,11,12,0.08)]">
      {/* Live voice transcript strip */}
      {showTranscriptBar ? (
        <div className="flex items-start justify-between gap-3 border-b border-[#E5E5E2] bg-[#F7F7F5] px-4 py-2.5">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            {listening ? (
              <Waveform
                state="listening"
                audioLevel={audioLevel}
                bars={7}
                size="sm"
              />
            ) : busyVoice ? (
              <LoaderCircle
                className="h-3.5 w-3.5 shrink-0 animate-spin text-[#0B0B0C]"
                aria-hidden="true"
              />
            ) : (
              <span
                aria-hidden="true"
                className="h-2 w-2 shrink-0 rounded-full bg-[#0B0B0C]"
              />
            )}

            <div aria-live="polite" className="min-w-0 flex-1 text-[0.82rem] leading-relaxed">
              {transcript ? (
                <span className="text-[#0B0B0C]">{transcript}</span>
              ) : connecting ? (
                <span className="text-[#6C6C72]">Opening voice stream…</span>
              ) : finalizing ? (
                <span className="text-[#6C6C72]">Finalizing transcript…</span>
              ) : (
                <span className="text-[#6C6C72]">
                  Listening in English, Hindi or Hinglish…
                </span>
              )}
            </div>
          </div>

          {transcript && !busyVoice ? (
            <button
              type="button"
              onClick={onClearTranscript}
              aria-label="Clear transcript"
              className="grid h-6 w-6 shrink-0 place-items-center rounded-md text-[#6C6C72] transition-colors hover:bg-black/[0.05] hover:text-[#0B0B0C]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Input area */}
      <div className="px-4 pt-3.5 pb-2">
        <label htmlFor="jarvis-composer" className="sr-only">
          Message ULTRON
        </label>
        <textarea
          ref={textareaRef}
          id="jarvis-composer"
          value={draft}
          onChange={(event) => onDraftChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              if (canSend) onSubmit();
            }
          }}
          rows={1}
          placeholder={
            transcript
              ? "Press Enter to send your transcript, or add more…"
              : "Ask anything, search the web, or press the mic to speak…"
          }
          className="assistant-scroll max-h-[180px] min-h-[28px] w-full resize-none bg-transparent text-[0.9375rem] leading-relaxed text-[#0B0B0C] placeholder:text-[#6C6C72]/70 focus:outline-none"
        />
      </div>

      {/* Bottom control bar */}
      <div className="flex items-center justify-between gap-2 px-3 pb-3 pt-1">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={listening ? onStopVoice : onStartVoice}
            disabled={!micSupported || busyVoice}
            aria-label={micTitle}
            aria-pressed={listening}
            title={micTitle}
            className={[
              "inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[0.76rem] font-medium transition-all",
              listening
                ? "border-[#0B0B0C] bg-[#0B0B0C] text-white shadow-[0_4px_14px_rgba(11,11,12,0.2)] hover:bg-[#2B2B2F]"
                : "border-[#E5E5E2] bg-[#F7F7F5] text-[#2B2B2F] hover:border-[#0B0B0C]/25 hover:text-[#0B0B0C]",
              !micSupported || busyVoice ? "cursor-not-allowed opacity-45" : "",
            ].join(" ")}
          >
            {busyVoice ? (
              <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : listening ? (
              <Square className="h-3 w-3 fill-current" aria-hidden="true" />
            ) : (
              <Mic className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>
              {connecting
                ? "Connecting"
                : finalizing
                  ? "Finishing"
                  : listening
                    ? "Stop"
                    : "Voice"}
            </span>
          </button>

          <button
            type="button"
            onClick={onToggleVoiceReplies}
            aria-pressed={voiceReplies}
            aria-label={voiceReplies ? "Disable voice replies" : "Enable voice replies"}
            title={voiceReplies ? "Spoken replies on" : "Spoken replies off"}
            className={[
              "inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[0.76rem] transition-colors",
              voiceReplies
                ? "border-[#E5E5E2] bg-[#F7F7F5] text-[#2B2B2F] hover:border-[#0B0B0C]/25 hover:text-[#0B0B0C]"
                : "border-transparent bg-transparent text-[#6C6C72] hover:bg-black/[0.04] hover:text-[#0B0B0C]",
            ].join(" ")}
          >
            {voiceReplies ? (
              <Volume2 className="h-3.5 w-3.5 text-[#0B0B0C]" aria-hidden="true" />
            ) : (
              <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">
              {voiceReplies ? "Audio on" : "Muted"}
            </span>
          </button>
        </div>

        <div className="flex items-center gap-2.5">
          <span className="hidden text-[0.68rem] text-[#6C6C72]/80 lg:inline">
            {assistantState === "searching"
              ? "TinyFish Search"
              : assistantState === "reading"
                ? "TinyFish Fetch"
                : "Enter to send · Shift+Enter newline"}
          </span>

          <button
            type="button"
            onClick={onSubmit}
            disabled={!canSend}
            aria-label="Send message"
            className={[
              "grid h-8 w-8 place-items-center rounded-lg transition-all",
              canSend
                ? "bg-[#0B0B0C] text-white shadow-[0_4px_12px_rgba(11,11,12,0.18)] hover:bg-[#2B2B2F] active:scale-95"
                : "cursor-not-allowed bg-[#EFEFED] text-[#6C6C72]/60",
            ].join(" ")}
          >
            {sending ? (
              <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <ArrowUp className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
