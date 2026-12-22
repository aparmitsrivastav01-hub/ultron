"use client";

import type { ActivityItem, ActivityKind, ActivityStatus } from "@/lib/assistant/types";

interface ActivityPanelProps {
  items: ActivityItem[];
  simulated: boolean;
}

const STATUS_COPY: Record<ActivityStatus, string> = {
  pending: "Waiting",
  active: "Running",
  done: "Done",
  failed: "Failed",
};

const STATUS_DOT: Record<ActivityStatus, string> = {
  pending: "bg-graphite/40",
  active: "bg-ink",
  done: "bg-ink/70",
  failed: "bg-charcoal",
};

const KIND_COPY: Record<ActivityKind, string> = {
  listening: "Input",
  processing: "Interpret",
  memory: "Memory",
  model: "Model",
  tool: "Tool",
  composing: "Compose",
  speaking: "Speech",
  notice: "Notice",
};

function formatDuration(item: ActivityItem): string {
  if (item.endedAt === undefined) return "";
  const ms = Math.max(0, item.endedAt - item.startedAt);
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${ms}ms`;
}

/** Live view of each stage the assistant claims to be doing. */
export default function ActivityPanel({ items, simulated }: ActivityPanelProps) {
  return (
    <section aria-label="Activity" className="rounded-xl border border-hair bg-paper">
      <div className="flex items-baseline justify-between gap-4 border-b border-hair px-5 py-4 sm:px-6">
        <h2 className="text-[0.78rem] font-medium uppercase tracking-[0.22em] text-graphite">
          Activity
        </h2>
        {simulated ? (
          <span className="rounded-full border border-hair px-2.5 py-1 text-[0.7rem] uppercase tracking-[0.16em] text-graphite">
            Simulated
          </span>
        ) : null}
      </div>

      {items.length === 0 ? (
        <div className="px-5 py-10 sm:px-6">
          <p className="text-[0.9rem] leading-relaxed text-graphite">
            Nothing has run yet. This panel stays empty until a model provider and the tool
            layer are connected.
          </p>
        </div>
      ) : (
        <ol className="divide-y divide-hair">
          {items.map((item) => (
            <li key={item.id} className="flex items-start gap-3 px-5 py-4 sm:px-6">
              <span
                aria-hidden="true"
                className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${STATUS_DOT[item.status]}`}
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="text-[0.9rem] font-medium text-ink">{item.label}</p>
                  <span className="shrink-0 text-[0.72rem] tabular-nums text-graphite">
                    {formatDuration(item)}
                  </span>
                </div>
                {item.detail ? (
                  <p className="mt-1 break-words text-[0.8rem] leading-relaxed text-graphite">
                    {item.detail}
                  </p>
                ) : null}
                <p className="mt-1.5 text-[0.7rem] uppercase tracking-[0.16em] text-graphite/80">
                  {KIND_COPY[item.kind]} · {STATUS_COPY[item.status]}
                </p>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
