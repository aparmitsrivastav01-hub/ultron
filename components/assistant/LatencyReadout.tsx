"use client";

import { useState } from "react";
import { ChevronDown, Gauge } from "lucide-react";

import { formatDuration, type LatencySnapshot } from "@/lib/voice/latency";

/**
 * Restrained collapsible timing readout measured on this device.
 */
export default function LatencyReadout({
  snapshot,
}: {
  snapshot: LatencySnapshot | null;
}) {
  const [open, setOpen] = useState(false);

  if (!snapshot || snapshot.entries.length === 0) return null;

  const firstAudio = snapshot.timeToFirstAudioMs;

  return (
    <div className="mb-2 rounded-xl border border-[#E5E5E2] bg-[#F7F7F5]/90 px-3 py-1">
      <button
        type="button"
        onClick={() => setOpen((previous) => !previous)}
        aria-expanded={open}
        className="flex h-7 w-full items-center justify-between gap-3 text-left text-[0.72rem] text-[#6C6C72] transition-colors hover:text-[#0B0B0C]"
      >
        <span className="flex items-center gap-1.5">
          <Gauge className="h-3 w-3 text-[#0B0B0C]" aria-hidden="true" />
          {firstAudio !== null
            ? `First audio in ${formatDuration(firstAudio)}`
            : "Reply timing"}
        </span>
        <ChevronDown
          aria-hidden="true"
          className={[
            "h-3.5 w-3.5 shrink-0 opacity-70 transition-transform duration-200",
            open ? "rotate-180" : "",
          ].join(" ")}
        />
      </button>

      {open ? (
        <dl className="mb-2 mt-1 grid gap-1.5 border-t border-[#E5E5E2] pt-2.5">
          {snapshot.entries.map((entry) => (
            <div
              key={entry.name}
              className="flex items-baseline justify-between gap-4 text-[0.7rem]"
            >
              <dt className="text-[#6C6C72]">{entry.label}</dt>
              <dd className="font-mono tabular-nums text-[#2B2B2F]">
                {formatDuration(entry.elapsedMs)}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
    </div>
  );
}
