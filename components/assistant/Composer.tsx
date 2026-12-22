"use client";

import { useRef, type KeyboardEvent } from "react";
import { ArrowUp, Mic, MicOff, X } from "lucide-react";

interface ComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onClear: () => void;
  listening: boolean;
  micSupported: boolean;
  onToggleMic: () => void;
  canClear: boolean;
}

/**
 * Text and voice entry. The microphone only fills the field — nothing is sent
 * anywhere until the request is submitted and a transport is connected.
 */
export default function Composer({
  value,
  onChange,
  onSubmit,
  onClear,
  listening,
  micSupported,
  onToggleMic,
  canClear,
}: ComposerProps) {
  const fieldRef = useRef<HTMLTextAreaElement>(null);

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      onSubmit();
    }
  };

  return (
    <section aria-label="Request" className="rounded-xl border border-hair bg-paper p-5 sm:p-6">
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="text-[0.78rem] font-medium uppercase tracking-[0.22em] text-graphite">
          Ask ULTRON
        </h2>
        {canClear ? (
          <button
            type="button"
            onClick={onClear}
            className="text-[0.78rem] text-graphite transition-colors hover:text-ink"
          >
            Clear activity
          </button>
        ) : null}
      </div>

      <label htmlFor="ultron-request" className="sr-only">
        Your request
      </label>
      <textarea
        id="ultron-request"
        ref={fieldRef}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={handleKeyDown}
        rows={3}
        placeholder="Type a request, or use the microphone…"
        className="mt-4 w-full resize-none rounded-lg border border-hair bg-wash/60 px-4 py-3 text-[0.95rem] leading-relaxed text-ink placeholder:text-graphite/70 focus:border-ink/25 focus:bg-paper focus:outline-none"
      />

      <div className="mt-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleMic}
            disabled={!micSupported}
            aria-pressed={listening}
            className={[
              "inline-flex h-11 min-w-11 items-center gap-2 rounded-lg border px-3 text-[0.85rem] transition-colors",
              listening
                ? "border-ink bg-ink text-paper"
                : "border-hair bg-paper text-charcoal hover:border-ink/30 hover:text-ink",
              micSupported ? "" : "cursor-not-allowed opacity-40 hover:border-hair",
            ].join(" ")}
          >
            {listening ? (
              <MicOff className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Mic className="h-4 w-4" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">{listening ? "Stop" : "Speak"}</span>
          </button>

          {listening ? (
            <button
              type="button"
              onClick={() => fieldRef.current?.focus()}
              className="inline-flex h-11 items-center gap-1.5 text-[0.82rem] text-graphite transition-colors hover:text-ink"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              Cancel
            </button>
          ) : null}
        </div>

        <button
          type="button"
          onClick={onSubmit}
          className="inline-flex h-11 items-center gap-2 rounded-lg bg-ink px-5 text-[0.85rem] font-medium text-paper transition-colors hover:bg-charcoal"
        >
          Send
          <ArrowUp className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <p className="mt-4 text-[0.78rem] leading-relaxed text-graphite">
        {micSupported
          ? "Speech recognition runs in this browser. Requests are not stored."
          : "Speech recognition is not available in this browser, so text entry is the way in."}
      </p>
    </section>
  );
}
