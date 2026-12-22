"use client";

import { useState } from "react";
import {
  AlertCircle,
  ArrowUpRight,
  Bot,
  Check,
  Copy,
  Globe,
  LoaderCircle,
  Search,
  Sparkles,
  Square,
  Volume2,
} from "lucide-react";

import type { ThreadTurn } from "@/lib/assistant/history";
import type { ToolActivity } from "@/lib/assistant/types";
import MarkdownContent from "./MarkdownContent";

export type { ThreadTurn };

function sourceLabel(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function ActivityRow({ item }: { item: ToolActivity }) {
  const isSearch = item.phase === "search";
  const isFetch = item.phase === "fetch";
  const isActive = item.status === "active";
  const isFailed = item.status === "failed";

  const Icon = isSearch ? Search : isFetch ? Globe : Sparkles;

  return (
    <div
      className={[
        "inline-flex max-w-full items-center gap-2 rounded-lg border px-2.5 py-1.5 text-[0.74rem]",
        isFailed
          ? "border-[#0B0B0C]/30 bg-[#F7F7F5] text-[#0B0B0C]"
          : isActive
            ? "border-[#0B0B0C]/25 bg-[#F7F7F5] text-[#0B0B0C]"
            : "border-[#E5E5E2] bg-[#FFFFFF] text-[#6C6C72]",
      ].join(" ")}
    >
      {isActive ? (
        <LoaderCircle className="h-3 w-3 shrink-0 animate-spin" aria-hidden="true" />
      ) : isFailed ? (
        <AlertCircle className="h-3 w-3 shrink-0" aria-hidden="true" />
      ) : (
        <Icon className="h-3 w-3 shrink-0 opacity-80" aria-hidden="true" />
      )}
      <span className="font-medium">{item.label}</span>
      {item.detail ? (
        <span className="truncate opacity-75">· {item.detail}</span>
      ) : null}
    </div>
  );
}

interface ConversationThreadProps {
  turns: ThreadTurn[];
  playbackTurnId?: string | null;
  playbackStatus?: "idle" | "preparing" | "speaking" | "blocked" | "error";
  onReplay?: (turn: ThreadTurn) => void;
  onResume?: () => void;
  onStop?: () => void;
}

function AssistantMessage({
  turn,
  isActive,
  playbackStatus,
  onReplay,
  onResume,
  onStop,
}: {
  turn: ThreadTurn;
  isActive: boolean;
  playbackStatus: ConversationThreadProps["playbackStatus"];
  onReplay?: (turn: ThreadTurn) => void;
  onResume?: () => void;
  onStop?: () => void;
}) {
  const [copied, setCopied] = useState(false);

  const canInteract = turn.status === "done" && turn.text.trim().length > 0;
  const sources = turn.sources ?? [];
  const activities = turn.activities ?? [];

  const handleCopy = () => {
    void navigator.clipboard?.writeText(turn.text).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    });
  };

  return (
    <article className="group flex gap-3.5 sm:gap-4">
      <div
        aria-hidden="true"
        className={[
          "mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-lg border",
          turn.status === "failed"
            ? "border-[#0B0B0C]/30 bg-[#F7F7F5] text-[#0B0B0C]"
            : "border-[#E5E5E2] bg-[#F7F7F5] text-[#0B0B0C]",
        ].join(" ")}
      >
        {turn.status === "failed" ? (
          <AlertCircle className="h-3.5 w-3.5" />
        ) : (
          <Sparkles className="h-3.5 w-3.5" />
        )}
      </div>

      <div className="min-w-0 flex-1 space-y-2.5">
        <div className="flex items-center gap-2">
          <span className="text-[0.76rem] font-semibold tracking-wide text-[#0B0B0C]">
            ULTRON
          </span>
          {turn.model && turn.status === "done" ? (
            <span className="truncate font-mono text-[0.66rem] text-[#6C6C72]">
              {turn.model}
            </span>
          ) : null}
          {isActive && playbackStatus === "speaking" ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-[#0B0B0C] bg-[#0B0B0C] px-2 py-0.5 text-[0.64rem] font-medium text-[#FFFFFF]">
              Speaking
            </span>
          ) : isActive && playbackStatus === "preparing" ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-[#E5E5E2] bg-[#F7F7F5] px-2 py-0.5 text-[0.64rem] text-[#6C6C72]">
              <LoaderCircle className="h-2.5 w-2.5 animate-spin" aria-hidden="true" />
              Preparing voice
            </span>
          ) : null}
        </div>

        {/* Real tool execution steps streamed from the server */}
        {activities.length > 0 ? (
          <div className="flex flex-wrap gap-1.5" aria-label="Tool activity">
            {activities.map((item, idx) => (
              <ActivityRow key={`${turn.id}-act-${idx}-${item.phase}`} item={item} />
            ))}
          </div>
        ) : null}

        {/* Response body or live status */}
        {turn.status === "pending" && turn.text.trim().length === 0 ? (
          <div className="flex items-center gap-2.5 py-1 text-[0.875rem] text-[#6C6C72]">
            <LoaderCircle className="h-3.5 w-3.5 animate-spin text-[#0B0B0C]" aria-hidden="true" />
            <span>{turn.awaitingApproval ? "Waiting for your approval…" : turn.activity ?? "Thinking…"}</span>
          </div>
        ) : turn.status === "failed" ? (
          <div className="rounded-xl border border-[#0B0B0C]/25 bg-[#F7F7F5] px-4 py-3 text-[0.875rem] leading-relaxed text-[#0B0B0C]">
            {turn.text}
          </div>
        ) : (
          <MarkdownContent
            content={turn.text}
            streaming={turn.status === "pending"}
          />
        )}

        {/* Active mid-reply activity note */}
        {turn.status === "pending" && turn.activity && turn.text.trim().length > 0 ? (
          <p className="inline-flex items-center gap-2 text-[0.76rem] text-[#6C6C72]">
            <LoaderCircle className="h-3 w-3 animate-spin text-[#0B0B0C]" aria-hidden="true" />
            {turn.activity}
          </p>
        ) : null}

        {/* Source citations */}
        {sources.length > 0 ? (
          <div className="pt-1">
            <p className="mb-1.5 text-[0.65rem] font-medium uppercase tracking-[0.14em] text-[#6C6C72]">
              Sources · {sources.length}
            </p>
            <ul className="flex flex-wrap gap-1.5">
              {sources.map((source) => {
                const domain = sourceLabel(source.url);
                return (
                  <li key={source.url}>
                    <a
                      href={source.url}
                      target="_blank"
                      rel="noreferrer noopener"
                      title={source.title}
                      className="inline-flex max-w-[260px] items-center gap-1.5 rounded-lg border border-[#E5E5E2] bg-[#F7F7F5] px-2.5 py-1.5 text-[0.74rem] text-[#2B2B2F] transition-all hover:border-[#0B0B0C]/30 hover:bg-[#EFEFED] hover:text-[#0B0B0C]"
                    >
                      <Globe className="h-3 w-3 shrink-0 text-[#6C6C72]" aria-hidden="true" />
                      <span className="truncate">{domain}</span>
                      <ArrowUpRight className="h-3 w-3 shrink-0 opacity-50" aria-hidden="true" />
                    </a>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}

        {/* Message action bar */}
        {canInteract ? (
          <div className="flex items-center gap-1 pt-0.5 opacity-80 transition-opacity group-hover:opacity-100">
            <button
              type="button"
              onClick={handleCopy}
              aria-label="Copy response"
              className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[0.72rem] text-[#6C6C72] transition-colors hover:bg-black/[0.05] hover:text-[#0B0B0C]"
            >
              {copied ? (
                <>
                  <Check className="h-3 w-3 text-[#0B0B0C]" aria-hidden="true" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" aria-hidden="true" />
                  Copy
                </>
              )}
            </button>

            {onReplay ? (
              isActive && playbackStatus === "speaking" && onStop ? (
                <button
                  type="button"
                  onClick={onStop}
                  className="inline-flex h-7 items-center gap-1.5 rounded-md bg-[#0B0B0C] px-2 text-[0.72rem] font-medium text-[#FFFFFF] transition-colors hover:bg-[#2B2B2F]"
                >
                  <Square className="h-2.5 w-2.5 fill-current" aria-hidden="true" />
                  Stop
                </button>
              ) : isActive && playbackStatus === "blocked" && onResume ? (
                <button
                  type="button"
                  onClick={onResume}
                  className="inline-flex h-7 items-center gap-1.5 rounded-md border border-[#0B0B0C]/25 bg-[#F7F7F5] px-2 text-[0.72rem] font-medium text-[#0B0B0C] transition-colors hover:bg-[#EFEFED]"
                >
                  <Volume2 className="h-3 w-3" aria-hidden="true" />
                  Play audio
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onReplay(turn)}
                  aria-label="Play this reply aloud"
                  className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[0.72rem] text-[#6C6C72] transition-colors hover:bg-black/[0.05] hover:text-[#0B0B0C]"
                >
                  <Volume2 className="h-3 w-3" aria-hidden="true" />
                  Listen
                </button>
              )
            ) : null}

            {isActive && playbackStatus === "error" ? (
              <span className="ml-1 text-[0.7rem] text-[#2B2B2F]">
                Voice failed
              </span>
            ) : null}
          </div>
        ) : null}
      </div>
    </article>
  );
}

/**
 * Clean, uncluttered conversation timeline with markdown, tool execution steps,
 * source citations, and playback controls.
 */
export default function ConversationThread({
  turns,
  playbackTurnId = null,
  playbackStatus = "idle",
  onReplay,
  onResume,
  onStop,
}: ConversationThreadProps) {
  if (turns.length === 0) return null;

  return (
    <ol className="space-y-7 pb-4" aria-live="polite">
      {turns.map((turn) => {
        if (turn.role === "user") {
          return (
            <li key={turn.id} className="flex justify-end">
              <div className="max-w-[82%] rounded-2xl border border-[#E5E5E2] bg-[#F7F7F5] px-4 py-2.5 text-[0.9375rem] leading-relaxed text-[#0B0B0C] shadow-sm sm:max-w-[74%]">
                <p className="whitespace-pre-wrap break-words">{turn.text}</p>
              </div>
            </li>
          );
        }

        return (
          <li key={turn.id}>
            <AssistantMessage
              turn={turn}
              isActive={turn.id === playbackTurnId}
              playbackStatus={playbackStatus}
              onReplay={onReplay}
              onResume={onResume}
              onStop={onStop}
            />
          </li>
        );
      })}
    </ol>
  );
}

export { Bot };
