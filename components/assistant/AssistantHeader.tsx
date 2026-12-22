"use client";

import Link from "next/link";
import { ArrowUpRight, PanelLeft, Sparkles, Volume2, VolumeX } from "lucide-react";

interface AssistantHeaderProps {
  title: string;
  projectName: string | null;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  modelLabel: string | null;
  voiceReplies: boolean;
  onToggleVoiceReplies: () => void;
}

/** Slim top workspace bar matching macOS / Linear desktop density. */
export default function AssistantHeader({
  title,
  projectName,
  sidebarOpen,
  onToggleSidebar,
  modelLabel,
  voiceReplies,
  onToggleVoiceReplies,
}: AssistantHeaderProps) {
  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-[#E5E5E2] bg-[#FFFFFF]/90 px-3 backdrop-blur-md sm:px-4">
      <div className="flex min-w-0 items-center gap-2.5">
        <button
          type="button"
          onClick={onToggleSidebar}
          aria-label={sidebarOpen ? "Toggle sidebar" : "Open sidebar"}
          title="Toggle sidebar (Ctrl+B)"
          className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-[#6C6C72] transition-colors hover:bg-black/[0.05] hover:text-[#0B0B0C]"
        >
          <PanelLeft className="h-4 w-4" aria-hidden="true" />
        </button>

        <div className="flex min-w-0 items-center gap-2">
          <h1 className="truncate text-[0.86rem] font-medium text-[#0B0B0C]">
            {title}
          </h1>
          {projectName ? (
            <span className="hidden shrink-0 rounded-md border border-[#E5E5E2] bg-[#F7F7F5] px-2 py-0.5 text-[0.68rem] font-medium text-[#2B2B2F] sm:inline">
              {projectName}
            </span>
          ) : null}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        {modelLabel ? (
          <span className="hidden items-center gap-1.5 rounded-full border border-[#E5E5E2] bg-[#F7F7F5] px-2.5 py-1 font-mono text-[0.68rem] text-[#6C6C72] md:inline-flex">
            <Sparkles className="h-3 w-3 text-[#0B0B0C]" aria-hidden="true" />
            {modelLabel}
          </span>
        ) : null}

        <button
          type="button"
          onClick={onToggleVoiceReplies}
          aria-pressed={voiceReplies}
          aria-label={voiceReplies ? "Mute voice replies" : "Unmute voice replies"}
          className="grid h-8 w-8 place-items-center rounded-lg text-[#6C6C72] transition-colors hover:bg-black/[0.05] hover:text-[#0B0B0C]"
        >
          {voiceReplies ? (
            <Volume2 className="h-4 w-4 text-[#0B0B0C]" aria-hidden="true" />
          ) : (
            <VolumeX className="h-4 w-4" aria-hidden="true" />
          )}
        </button>

        <Link
          href="/"
          className="hidden h-8 items-center gap-1 rounded-lg px-2.5 text-[0.76rem] text-[#6C6C72] transition-colors hover:bg-black/[0.04] hover:text-[#0B0B0C] sm:inline-flex"
        >
          Home
          <ArrowUpRight className="h-3.5 w-3.5 opacity-70" aria-hidden="true" />
        </Link>
      </div>
    </header>
  );
}
