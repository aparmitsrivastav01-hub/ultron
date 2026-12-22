"use client";

import type { AssistantState } from "@/lib/assistant/types";

const BAR_WEIGHTS = [0.38, 0.62, 0.88, 1, 0.78, 0.94, 0.66, 0.44, 0.72, 0.5, 0.34];

const BAR_COLOR: Record<AssistantState, string> = {
  idle: "bg-[#6C6C72]/35",
  listening: "bg-[#0B0B0C]",
  thinking: "bg-[#2B2B2F]",
  searching: "bg-[#2B2B2F]",
  reading: "bg-[#4A4A4F]",
  executing: "bg-[#0B0B0C]",
  speaking: "bg-[#0B0B0C]",
  error: "bg-[#6C6C72]",
};

interface WaveformProps {
  state: AssistantState;
  audioLevel?: number;
  bars?: number;
  size?: "sm" | "md";
}

/**
 * Minimal audio waveform that reacts to actual microphone amplitude while
 * listening and plays a restrained rhythmic pulse during active speech.
 */
export default function Waveform({
  state,
  audioLevel = 0,
  bars = 9,
  size = "md",
}: WaveformProps) {
  const active =
    state === "listening" ||
    state === "speaking" ||
    state === "thinking" ||
    state === "searching" ||
    state === "reading" ||
    state === "executing";

  const maxHeight = size === "sm" ? 16 : 26;
  const barWidth = size === "sm" ? "w-[2px]" : "w-[2.5px]";

  const items = Array.from({ length: bars }, (_, index) => {
    const weight = BAR_WEIGHTS[index % BAR_WEIGHTS.length];
    return { index, weight };
  });

  return (
    <div
      aria-hidden="true"
      className="flex items-center justify-center gap-[3px]"
      style={{ height: `${maxHeight}px` }}
    >
      {items.map(({ index, weight }) => {
        if (state === "listening") {
          // Real mic-level driven height with a subtle resting floor.
          const level = Math.max(0.18, audioLevel);
          const height = Math.max(4, Math.round(maxHeight * (0.18 + level * weight * 0.82)));
          return (
            <span
              key={index}
              className={`${barWidth} rounded-full transition-[height,background-color] duration-75 ${BAR_COLOR[state]}`}
              style={{ height: `${height}px` }}
            />
          );
        }

        if (active) {
          const height = Math.max(
            6,
            Math.round(
              maxHeight *
                (state === "speaking" ? 0.55 + weight * 0.45 : 0.36 + weight * 0.42),
            ),
          );
          return (
            <span
              key={index}
              className={`${barWidth} animate-jarvis-wave rounded-full transition-colors duration-300 ${BAR_COLOR[state]}`}
              style={{
                height: `${height}px`,
                animationDelay: `${(index * 95) % 680}ms`,
                animationDuration: state === "speaking" ? "0.78s" : "1.15s",
              }}
            />
          );
        }

        // Calm resting geometry when idle or in error state.
        const height = Math.max(3, Math.round(maxHeight * (0.14 + weight * 0.08)));
        return (
          <span
            key={index}
            className={`${barWidth} rounded-full transition-[height,background-color] duration-500 ${BAR_COLOR[state]}`}
            style={{ height: `${height}px` }}
          />
        );
      })}
    </div>
  );
}
