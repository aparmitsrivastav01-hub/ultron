"use client";

import { useCallback, useEffect, useState } from "react";
import { Eye, LoaderCircle, Pause, Play, ShieldAlert, Square, X } from "lucide-react";

import type { ObserverControlAction, ObserverSnapshot } from "@/lib/observer/types";
import { appURL } from "@/lib/voice/url";

interface ScreenObserverPanelProps {
  onClose: () => void;
}

function formatTime(ms: number | null): string {
  if (!ms) return "—";
  return new Date(ms).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function formatCost(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  return `$${value.toFixed(5)}`;
}

/**
 * Minimal monochrome read-only Live Screen Observer slide-over (Phase 1).
 * Never executes mouse/keyboard actions, never launches apps, never saves
 * screenshots to disk, and stops immediately when paused/stopped/closed.
 */
export default function ScreenObserverPanel({ onClose }: ScreenObserverPanelProps) {
  const [snapshot, setSnapshot] = useState<ObserverSnapshot | null>(null);
  const [busyAction, setBusyAction] = useState<ObserverControlAction | null>(null);
  const [error, setError] = useState<string | null>(null);

  const sendControl = useCallback(async (action: ObserverControlAction) => {
    setBusyAction(action);
    setError(null);
    try {
      const res = await fetch(appURL("/api/observer/control"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = (await res.json()) as ObserverSnapshot & { message?: string };
      if (!res.ok) {
        setError(data.message ?? `HTTP ${res.status}`);
        return;
      }
      setSnapshot(data);
    } catch {
      setError("Failed to control screen observer.");
    } finally {
      setBusyAction(null);
    }
  }, []);

  // Poll lightweight local state while panel is open (1s interval matches 1 FPS capture).
  useEffect(() => {
    let active = true;
    const poll = async () => {
      try {
        const res = await fetch(appURL("/api/observer/state"), { cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as ObserverSnapshot;
        if (active) setSnapshot(data);
      } catch {
        if (active) setError("Could not reach the screen observer service.");
      }
    };

    const initial = window.setTimeout(() => {
      void poll();
    }, 0);
    const timer = window.setInterval(() => {
      void poll();
    }, 1000);
    return () => {
      active = false;
      window.clearTimeout(initial);
      window.clearInterval(timer);
    };
  }, []);

  // Stop observing immediately if user closes the panel.
  const handleClose = () => {
    if (snapshot?.status === "observing" || snapshot?.status === "blocked") {
      void sendControl("stop");
    }
    onClose();
  };

  const status = snapshot?.status ?? "idle";
  const isObserving = status === "observing";
  const isPaused = status === "paused";
  const isBlocked = status === "blocked";
  const obs = snapshot?.latestObservation ?? null;
  const shot = snapshot?.latestScreenshot ?? null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#0B0B0C]/20 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label="Live Screen Observer"
    >
      <div className="flex h-full w-full max-w-[480px] flex-col border-l border-[#E5E5E2] bg-[#FFFFFF] text-[#0B0B0C] shadow-2xl">
        {/* Header */}
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-[#E5E5E2] px-4">
          <div className="flex items-center gap-2">
            <Eye className="h-4 w-4 text-[#0B0B0C]" aria-hidden="true" />
            <h2 className="text-[0.88rem] font-semibold text-[#0B0B0C]">
              Live Screen Observer
            </h2>
            <span className="rounded-full border border-[#E5E5E2] bg-[#F7F7F5] px-2 py-0.5 text-[0.62rem] font-medium uppercase tracking-[0.08em] text-[#6C6C72]">
              Read-only
            </span>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close screen observer"
            className="grid h-8 w-8 place-items-center rounded-lg text-[#6C6C72] transition-colors hover:bg-black/[0.05] hover:text-[#0B0B0C]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Controls & Status Bar */}
        <div className="shrink-0 space-y-3 border-b border-[#E5E5E2] bg-[#F7F7F5] px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            {!isObserving && !isPaused && !isBlocked ? (
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void sendControl("start")}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#0B0B0C] px-3 text-[0.78rem] font-medium text-white transition-colors hover:bg-[#2B2B2F] disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                Start Observing
              </button>
            ) : null}

            {isObserving || isBlocked ? (
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void sendControl("pause")}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#E5E5E2] bg-[#FFFFFF] px-3 text-[0.78rem] font-medium text-[#0B0B0C] transition-colors hover:bg-[#EFEFED] disabled:opacity-50"
              >
                <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                Pause
              </button>
            ) : null}

            {isPaused ? (
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void sendControl("resume")}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#0B0B0C] px-3 text-[0.78rem] font-medium text-white transition-colors hover:bg-[#2B2B2F] disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                Resume
              </button>
            ) : null}

            {isObserving || isPaused || isBlocked ? (
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void sendControl("stop")}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#0B0B0C]/25 bg-[#FFFFFF] px-3 text-[0.78rem] font-medium text-[#0B0B0C] transition-colors hover:bg-[#EFEFED] disabled:opacity-50"
              >
                <Square className="h-3 w-3 fill-current" aria-hidden="true" />
                Stop
              </button>
            ) : null}

            <div className="ml-auto flex items-center gap-2 text-[0.7rem] text-[#6C6C72]">
              <span className="inline-flex items-center gap-1.5 font-medium capitalize text-[#0B0B0C]">
                <span
                  aria-hidden="true"
                  className={[
                    "h-2 w-2 rounded-full",
                    isObserving ? "bg-[#0B0B0C] animate-pulse" : "border border-[#6C6C72] bg-transparent",
                  ].join(" ")}
                />
                {status}
              </span>
              {snapshot?.inFlight ? (
                <span className="inline-flex items-center gap-1 text-[#2B2B2F]">
                  <LoaderCircle className="h-3 w-3 animate-spin" aria-hidden="true" />
                  Inferring
                </span>
              ) : null}
            </div>
          </div>

          {/* Metrics strip */}
          <div className="grid grid-cols-3 gap-2 text-[0.68rem]">
            <div className="rounded-lg border border-[#E5E5E2] bg-[#FFFFFF] px-2.5 py-1.5">
              <div className="text-[#6C6C72]">Captured</div>
              <div className="font-mono text-[#0B0B0C]">
                {formatTime(snapshot?.lastCaptureAt ?? null)}
              </div>
            </div>
            <div className="rounded-lg border border-[#E5E5E2] bg-[#FFFFFF] px-2.5 py-1.5">
              <div className="text-[#6C6C72]">Model latency</div>
              <div className="font-mono text-[#0B0B0C]">
                {snapshot?.lastLatencyMs != null ? `${snapshot.lastLatencyMs} ms` : "—"}
              </div>
            </div>
            <div className="rounded-lg border border-[#E5E5E2] bg-[#FFFFFF] px-2.5 py-1.5">
              <div className="text-[#6C6C72]">Cap / Run / Drop</div>
              <div className="font-mono text-[#0B0B0C]">
                {snapshot
                  ? `${snapshot.framesCaptured} / ${snapshot.framesProcessed} / ${snapshot.framesDropped}`
                  : "0 / 0 / 0"}
              </div>
            </div>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="assistant-scroll flex-1 space-y-4 overflow-y-auto p-4">
          {error || snapshot?.lastError ? (
            <div className="flex items-start gap-2 rounded-xl border border-[#0B0B0C]/25 bg-[#F7F7F5] px-3 py-2.5 text-[0.76rem] text-[#0B0B0C]">
              <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{error || snapshot?.lastError}</span>
            </div>
          ) : null}

          {/* Latest Screenshot */}
          <section className="space-y-1.5">
            <div className="flex items-center justify-between text-[0.7rem] font-medium uppercase tracking-[0.08em] text-[#6C6C72]">
              <span>Latest screenshot</span>
              <span className="font-mono normal-case tracking-normal">
                {shot
                  ? `${shot.width}×${shot.height} · ${Math.round(shot.bytes / 1024)} KB · in-memory`
                  : "Not saved to disk"}
              </span>
            </div>
            <div className="overflow-hidden rounded-xl border border-[#E5E5E2] bg-[#F7F7F5]">
              {shot ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={shot.dataUrl}
                  alt={`Captured desktop frame of ${shot.activeWindow || "active window"}`}
                  className="block max-h-[260px] w-full object-contain"
                />
              ) : (
                <div className="flex h-40 items-center justify-center px-4 text-center text-[0.78rem] text-[#6C6C72]">
                  {isBlocked
                    ? "Sensitive window detected. Screenshot cleared for privacy."
                    : "Click Start Observing to capture 1 FPS frames in memory."}
                </div>
              )}
            </div>
          </section>

          {/* Latest Observation */}
          <section className="space-y-2">
            <div className="flex items-center justify-between text-[0.7rem] font-medium uppercase tracking-[0.08em] text-[#6C6C72]">
              <span>Latest observation</span>
              <span className="font-mono normal-case tracking-normal">
                {snapshot?.model ?? "alibaba/qwen3.5-flash"}
              </span>
            </div>

            {obs ? (
              <dl className="space-y-2.5 rounded-xl border border-[#E5E5E2] bg-[#F7F7F5] p-3.5 text-[0.8rem]">
                <div>
                  <dt className="text-[0.68rem] font-semibold uppercase tracking-[0.06em] text-[#6C6C72]">
                    Active application / window
                  </dt>
                  <dd className="mt-0.5 text-[#0B0B0C]">{obs.activeApplication}</dd>
                </div>
                <div>
                  <dt className="text-[0.68rem] font-semibold uppercase tracking-[0.06em] text-[#6C6C72]">
                    What is visible
                  </dt>
                  <dd className="mt-0.5 leading-relaxed text-[#2B2B2F]">{obs.visible}</dd>
                </div>
                <div>
                  <dt className="text-[0.68rem] font-semibold uppercase tracking-[0.06em] text-[#6C6C72]">
                    Current UI state
                  </dt>
                  <dd className="mt-0.5 text-[#2B2B2F]">{obs.uiState}</dd>
                </div>
                <div>
                  <dt className="text-[0.68rem] font-semibold uppercase tracking-[0.06em] text-[#6C6C72]">
                    Changed since previous
                  </dt>
                  <dd className="mt-0.5 text-[#2B2B2F]">{obs.changedSincePrevious}</dd>
                </div>
                <div>
                  <dt className="text-[0.68rem] font-semibold uppercase tracking-[0.06em] text-[#6C6C72]">
                    Uncertainty
                  </dt>
                  <dd className="mt-0.5 text-[#6C6C72]">{obs.uncertainty}</dd>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E5E5E2] pt-2 font-mono text-[0.66rem] text-[#6C6C72]">
                  <span>{obs.totalTokens} tokens</span>
                  <span>obs cost: {formatCost(obs.estimatedCost)}</span>
                  <span>session: {formatCost(snapshot?.totalEstimatedCost ?? 0)}</span>
                </div>
              </dl>
            ) : (
              <div className="rounded-xl border border-[#E5E5E2] bg-[#F7F7F5] px-3.5 py-5 text-center text-[0.78rem] text-[#6C6C72]">
                {snapshot?.inFlight
                  ? "Sending latest screenshot to Qwen via Mayson Router…"
                  : "No observation yet."}
              </div>
            )}
          </section>

          <p className="text-[0.68rem] leading-relaxed text-[#6C6C72]">
            Captures at 1 FPS using a single latest-frame slot (no backlog) and sends one
            image request at a time to Mayson Router. Sensitive windows are blocked,
            screenshots stay in memory only, and zero keyboard/mouse actions can run here.
          </p>
        </div>
      </div>
    </div>
  );
}
