"use client";

import { useEffect } from "react";
import { RefreshCw, Trash2, X } from "lucide-react";

import type {
  AssistantSettings,
  SystemStatusSnapshot,
} from "@/lib/assistant/history";

function ModalFrame({
  title,
  subtitle,
  onClose,
  children,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-black/30 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div
        className="w-full max-w-md overflow-hidden rounded-2xl border border-[#E5E5E2] bg-[#FFFFFF] shadow-[0_24px_80px_rgba(11,11,12,0.16)]"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-[#E5E5E2] px-5 py-4">
          <div>
            <h2 className="text-[0.95rem] font-semibold text-[#0B0B0C]">
              {title}
            </h2>
            {subtitle ? (
              <p className="mt-0.5 text-[0.76rem] text-[#6C6C72]">{subtitle}</p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-[#6C6C72] transition-colors hover:bg-black/[0.05] hover:text-[#0B0B0C]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

function ToggleRow({
  label,
  description,
  checked,
  onToggle,
}: {
  label: string;
  description: string;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4 py-3">
      <div className="min-w-0">
        <p className="text-[0.84rem] font-medium text-[#0B0B0C]">{label}</p>
        <p className="mt-0.5 text-[0.74rem] leading-relaxed text-[#6C6C72]">
          {description}
        </p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={onToggle}
        className={[
          "relative h-6 w-10 shrink-0 rounded-full border transition-colors",
          checked
            ? "border-[#0B0B0C] bg-[#0B0B0C]"
            : "border-[#E5E5E2] bg-[#F7F7F5]",
        ].join(" ")}
      >
        <span
          className={[
            "absolute top-[2px] h-[18px] w-[18px] rounded-full shadow-sm transition-transform",
            checked ? "translate-x-[18px] bg-white" : "translate-x-[2px] bg-[#6C6C72]",
          ].join(" ")}
        />
      </button>
    </div>
  );
}

export function SettingsModal({
  settings,
  onChange,
  conversationCount,
  onClearHistory,
  onClose,
}: {
  settings: AssistantSettings;
  onChange: (next: AssistantSettings) => void;
  conversationCount: number;
  onClearHistory: () => void;
  onClose: () => void;
}) {
  return (
    <ModalFrame
      title="Settings"
      subtitle="Preferences are stored locally in your browser."
      onClose={onClose}
    >
      <div className="divide-y divide-[#E5E5E2]">
        <ToggleRow
          label="Voice replies"
          description="Synthesize spoken responses automatically via Gnani Timbre TTS."
          checked={settings.voiceReplies}
          onToggle={() =>
            onChange({ ...settings, voiceReplies: !settings.voiceReplies })
          }
        />
        <ToggleRow
          label="Smart auto-scroll"
          description="Keep the latest reply in view while streaming unless you scroll up."
          checked={settings.autoScroll}
          onToggle={() =>
            onChange({ ...settings, autoScroll: !settings.autoScroll })
          }
        />
        <ToggleRow
          label="Reduced motion"
          description="Calm the 3D core and disable ambient movement."
          checked={settings.reducedMotionOverride}
          onToggle={() =>
            onChange({
              ...settings,
              reducedMotionOverride: !settings.reducedMotionOverride,
            })
          }
        />
      </div>

      <div className="mt-4 rounded-xl border border-[#E5E5E2] bg-[#F7F7F5] p-3.5">
        <p className="text-[0.68rem] font-medium uppercase tracking-[0.14em] text-[#6C6C72]">
          Keyboard shortcuts
        </p>
        <dl className="mt-2.5 grid grid-cols-2 gap-y-2 text-[0.76rem]">
          <dt className="text-[#6C6C72]">New conversation</dt>
          <dd className="text-right font-mono text-[#0B0B0C]">Ctrl / ⌘ + K</dd>
          <dt className="text-[#6C6C72]">Toggle sidebar</dt>
          <dd className="text-right font-mono text-[#0B0B0C]">Ctrl / ⌘ + B</dd>
          <dt className="text-[#6C6C72]">Toggle voice input</dt>
          <dd className="text-right font-mono text-[#0B0B0C]">Ctrl / ⌘ + Shift + M</dd>
          <dt className="text-[#6C6C72]">Send message</dt>
          <dd className="text-right font-mono text-[#0B0B0C]">Enter</dd>
        </dl>
      </div>

      <div className="mt-4 flex items-center justify-between gap-3 border-t border-[#E5E5E2] pt-4">
        <span className="text-[0.76rem] text-[#6C6C72]">
          {conversationCount} saved conversation{conversationCount === 1 ? "" : "s"}
        </span>
        <button
          type="button"
          disabled={conversationCount === 0}
          onClick={onClearHistory}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#E5E5E2] bg-[#F7F7F5] px-3 text-[0.76rem] text-[#0B0B0C] transition-colors hover:border-[#0B0B0C]/30 hover:bg-[#EFEFED] disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          Clear history
        </button>
      </div>
    </ModalFrame>
  );
}

function StatusRow({
  name,
  ok,
  detail,
}: {
  name: string;
  ok: boolean | null;
  detail: string;
}) {
  return (
    <div className="flex items-start justify-between gap-4 py-3">
      <div className="min-w-0">
        <p className="text-[0.84rem] font-medium text-[#0B0B0C]">{name}</p>
        <p className="mt-0.5 truncate text-[0.74rem] text-[#6C6C72]">{detail}</p>
      </div>
      <span
        className={[
          "mt-0.5 inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-[0.68rem] font-medium",
          ok === true
            ? "border-[#0B0B0C]/20 bg-[#0B0B0C] text-[#FFFFFF]"
            : ok === false
              ? "border-[#0B0B0C]/25 bg-[#F7F7F5] text-[#2B2B2F]"
              : "border-[#E5E5E2] bg-[#F7F7F5] text-[#6C6C72]",
        ].join(" ")}
      >
        <span
          aria-hidden="true"
          className={[
            "h-1.5 w-1.5 rounded-full",
            ok === true
              ? "bg-[#FFFFFF]"
              : ok === false
                ? "border border-[#2B2B2F] bg-transparent"
                : "bg-[#6C6C72]",
          ].join(" ")}
        />
        {ok === true ? "Connected" : ok === false ? "Not ready" : "Checking"}
      </span>
    </div>
  );
}

export function SystemStatusModal({
  snapshot,
  micSupported,
  onRefresh,
  onClose,
}: {
  snapshot: SystemStatusSnapshot;
  micSupported: boolean;
  onRefresh: () => void;
  onClose: () => void;
}) {
  const checkedLabel = snapshot.checkedAt
    ? new Date(snapshot.checkedAt).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
    : "—";

  return (
    <ModalFrame
      title="System status"
      subtitle="Live diagnostics from the server endpoints."
      onClose={onClose}
    >
      <div className="divide-y divide-[#E5E5E2]">
        <StatusRow
          name="Mayson AI Router"
          ok={snapshot.router ? snapshot.router.configured : null}
          detail={
            snapshot.router?.configured
              ? snapshot.router.model ?? "Configured"
              : "Add MAYSON_ROUTER_API_KEY in .env.local"
          }
        />
        <StatusRow
          name="TinyFish Web Tools"
          ok={snapshot.tools ? snapshot.tools.connected : null}
          detail={
            snapshot.tools?.connected
              ? `${snapshot.tools.list.length} tools active (search, fetch, automation)`
              : "Add TINYFISH_API_KEY in .env.local"
          }
        />
        <StatusRow
          name="Gnani Timbre TTS"
          ok={snapshot.tts ? snapshot.tts.configured : null}
          detail={
            snapshot.tts?.configured
              ? `${snapshot.tts.model ?? "vachana-vc-v1"} · ${snapshot.tts.voiceProfile ?? "cloned voice"} (${snapshot.tts.format ?? "wav"})`
              : snapshot.tts?.reason === "missing_speaker_embedding"
                ? "Speaker embedding missing (.env.speaker.local)"
                : snapshot.tts?.reason === "disabled"
                  ? "Disabled via GNANI_TTS_ENABLED=false"
                  : "Add GNANI_API_KEY in .env.local"
          }
        />
        <StatusRow
          name="Browser Voice Input"
          ok={micSupported}
          detail={
            micSupported
              ? "AudioWorklet + microphone API available"
              : "Requires a modern browser on localhost or HTTPS"
          }
        />
      </div>

      {snapshot.error ? (
        <p className="mt-3 rounded-lg border border-[#0B0B0C]/25 bg-[#F7F7F5] px-3 py-2 text-[0.76rem] text-[#0B0B0C]">
          {snapshot.error}
        </p>
      ) : null}

      <div className="mt-4 flex items-center justify-between border-t border-[#E5E5E2] pt-4">
        <span className="text-[0.72rem] text-[#6C6C72]">
          Last checked {checkedLabel}
        </span>
        <button
          type="button"
          onClick={onRefresh}
          disabled={snapshot.loading}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#E5E5E2] bg-[#F7F7F5] px-3 text-[0.76rem] text-[#0B0B0C] transition-colors hover:border-[#0B0B0C]/25 hover:bg-[#EFEFED] disabled:opacity-50"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${snapshot.loading ? "animate-spin" : ""}`}
            aria-hidden="true"
          />
          Refresh
        </button>
      </div>
    </ModalFrame>
  );
}
