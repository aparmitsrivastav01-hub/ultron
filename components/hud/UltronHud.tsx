"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Battery,
  BatteryCharging,
  Cpu,
  ExternalLink,
  Eye,
  Gauge,
  MemoryStick,
  Mic,
  MicOff,
  Minimize2,
  OctagonX,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
} from "lucide-react";

import type {
  HudAssistantState,
  HudCommandAction,
  HudStateSnapshot,
} from "@/lib/hud/types";
import { appURL } from "@/lib/voice/url";

const PREFS_KEY = "ultron.hud.prefs.v1";
const COMPACT_SIZE = { width: 96, height: 96 };
const EXPANDED_SIZE = { width: 372, height: 536 };

interface HudPrefs {
  expanded: boolean;
  x?: number;
  y?: number;
  visible: boolean;
}

interface TauriInternals {
  invoke: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
}

function getTauri(): TauriInternals | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { __TAURI_INTERNALS__?: TauriInternals };
  return w.__TAURI_INTERNALS__ ?? null;
}

function loadPrefs(): HudPrefs {
  if (typeof window === "undefined") return { expanded: false, visible: true };
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return { expanded: false, visible: true };
    const parsed = JSON.parse(raw) as Partial<HudPrefs>;
    return {
      expanded: parsed.expanded === true,
      x: typeof parsed.x === "number" ? parsed.x : undefined,
      y: typeof parsed.y === "number" ? parsed.y : undefined,
      visible: parsed.visible !== false,
    };
  } catch {
    return { expanded: false, visible: true };
  }
}

function savePrefs(prefs: HudPrefs): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore quota errors
  }
}

const STATE_META: Record<
  HudAssistantState,
  {
    label: string;
    subtitle: string;
    ringStroke: string;
    coreFill: string;
    dotClass: string;
    badgeClass: string;
  }
> = {
  idle: {
    label: "Idle",
    subtitle: "Standing by for input",
    ringStroke: "#727982",
    coreFill: "#515862",
    dotClass: "bg-[#A0A6AE]",
    badgeClass: "border-[#DDE1E5] bg-[#EFF1F3] text-[#515862]",
  },
  listening: {
    label: "Listening",
    subtitle: "Capturing live speech",
    ringStroke: "#20242A",
    coreFill: "#20242A",
    dotClass: "bg-[#4B7F62] animate-pulse",
    badgeClass: "border-[#C8DACF] bg-[#EFF5F1] text-[#3F6B52]",
  },
  thinking: {
    label: "Thinking",
    subtitle: "Reasoning through request",
    ringStroke: "#515862",
    coreFill: "#20242A",
    dotClass: "bg-[#515862] animate-pulse",
    badgeClass: "border-[#DDE1E5] bg-[#EFF1F3] text-[#20242A]",
  },
  observing: {
    label: "Observing",
    subtitle: "Reading active screen frame",
    ringStroke: "#515862",
    coreFill: "#515862",
    dotClass: "bg-[#515862] animate-pulse",
    badgeClass: "border-[#DDE1E5] bg-[#EFF1F3] text-[#20242A]",
  },
  acting: {
    label: "Acting",
    subtitle: "Executing approved action",
    ringStroke: "#20242A",
    coreFill: "#20242A",
    dotClass: "bg-[#4B7F62] animate-pulse",
    badgeClass: "border-[#C8DACF] bg-[#EFF5F1] text-[#3F6B52]",
  },
  approval_required: {
    label: "Approval Required",
    subtitle: "Waiting for your confirmation",
    ringStroke: "#9A6B26",
    coreFill: "#9A6B26",
    dotClass: "bg-[#9A6B26] animate-pulse",
    badgeClass: "border-[#E6D3B1] bg-[#FBF6EC] text-[#855B1E]",
  },
  error: {
    label: "Error",
    subtitle: "Action interrupted or failed",
    ringStroke: "#9E4747",
    coreFill: "#9E4747",
    dotClass: "bg-[#9E4747]",
    badgeClass: "border-[#E2C2C2] bg-[#F9EFEF] text-[#873B3B]",
  },
};

function formatTime(ms: number | null): string {
  if (!ms) return "—";
  return new Date(ms).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function OrbVisualizer({
  state,
  size = 64,
}: {
  state: HudAssistantState;
  size?: number;
}) {
  const meta = STATE_META[state];
  const active =
    state === "listening" ||
    state === "thinking" ||
    state === "observing" ||
    state === "acting" ||
    state === "approval_required";

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 80 80"
      aria-hidden="true"
      className="select-none transition-opacity duration-300"
    >
      {/* Outer hairline metallic bezel */}
      <circle
        cx="40"
        cy="40"
        r="35"
        fill="none"
        stroke="#DDE1E5"
        strokeWidth="1"
      />
      {/* Precision dial ticks */}
      <circle
        cx="40"
        cy="40"
        r="31"
        fill="none"
        stroke="#B8BFC7"
        strokeWidth="1"
        strokeDasharray="1.2 6.8"
        className={active ? "hud-spin-slow" : ""}
      />
      {/* Primary subtle orbital arc */}
      <circle
        cx="40"
        cy="40"
        r="26"
        fill="none"
        stroke={meta.ringStroke}
        strokeOpacity={active ? "0.75" : "0.35"}
        strokeWidth={active ? "1.6" : "1.2"}
        strokeDasharray={
          state === "observing"
            ? "24 140"
            : state === "idle"
              ? "52 30 16 66"
              : "40 24 14 22"
        }
        strokeLinecap="round"
        className={
          state === "observing"
            ? "hud-radar"
            : active
              ? "hud-spin-reverse"
              : "hud-spin-slow"
        }
      />
      {/* Secondary counter ring */}
      <circle
        cx="40"
        cy="40"
        r="20.5"
        fill="none"
        stroke="#DDE1E5"
        strokeWidth="0.9"
        strokeDasharray="18 10"
        className={active ? "hud-spin-fast" : ""}
      />
      {/* Recessed porcelain inner disc */}
      <circle
        cx="40"
        cy="40"
        r="15.5"
        fill="#F7F8FA"
        stroke="#E9EBEE"
        strokeWidth="1"
      />
      {/* Subtle breathing inner halo */}
      <circle
        cx="40"
        cy="40"
        r={active ? "10.5" : "9"}
        fill="none"
        stroke={meta.ringStroke}
        strokeOpacity={active ? "0.36" : "0.18"}
        strokeWidth="1"
        className={active ? "hud-pulse" : ""}
      />
      {/* Center metallic core */}
      <circle cx="40" cy="40" r="4.6" fill={meta.coreFill} />
      <circle cx="38.7" cy="38.7" r="1.2" fill="#FFFFFF" fillOpacity="0.65" />
    </svg>
  );
}

export default function UltronHud() {
  const [expanded, setExpanded] = useState(false);
  const [snapshot, setSnapshot] = useState<HudStateSnapshot | null>(null);
  const [stopping, setStopping] = useState(false);
  const [notifyFlash, setNotifyFlash] = useState<string | null>(null);
  const lastNotifIdRef = useRef<string | null>(null);
  const prefsRef = useRef<HudPrefs>({ expanded: false, visible: true });

  // Keep the Tauri window surface strictly transparent around the floating orb/panel.
  useEffect(() => {
    document.documentElement.style.background = "transparent";
    document.body.style.background = "transparent";
    document.body.style.overflow = "hidden";
    return () => {
      document.documentElement.style.background = "";
      document.body.style.background = "";
      document.body.style.overflow = "";
    };
  }, []);

  // Restore saved prefs (position first, then resize so Rust clamps into monitor bounds).
  useEffect(() => {
    const prefs = loadPrefs();
    prefsRef.current = prefs;
    const initTimer = window.setTimeout(() => {
      setExpanded(prefs.expanded);
    }, 0);

    const tauri = getTauri();
    if (tauri) {
      const target = prefs.expanded ? EXPANDED_SIZE : COMPACT_SIZE;
      void (async () => {
        if (typeof prefs.x === "number" && typeof prefs.y === "number") {
          await tauri
            .invoke("hud_set_position", { x: prefs.x, y: prefs.y })
            .catch(() => undefined);
        }
        await tauri.invoke("hud_resize", target).catch(() => undefined);
      })();
    }
    return () => window.clearTimeout(initTimer);
  }, []);

  // Lightweight polling (1.5s expanded, 2.5s compact) reusing the single server state bus.
  useEffect(() => {
    let active = true;
    const poll = async () => {
      try {
        const res = await fetch(appURL("/api/hud/state"), { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as HudStateSnapshot;
        if (!active) return;
        setSnapshot(data);

        const notif = data.notification;
        if (notif && notif.id !== lastNotifIdRef.current) {
          lastNotifIdRef.current = notif.id;
          setNotifyFlash(notif.id);
          window.setTimeout(() => {
            setNotifyFlash((prev) => (prev === notif.id ? null : prev));
          }, 4200);
        }
      } catch {
        // Keep last snapshot gracefully when backend restarts.
      }
    };

    const first = window.setTimeout(() => void poll(), 100);
    const interval = window.setInterval(
      () => void poll(),
      expanded ? 1500 : 2500,
    );
    return () => {
      active = false;
      window.clearTimeout(first);
      window.clearInterval(interval);
    };
  }, [expanded]);

  const persistCurrentPosition = useCallback(async () => {
    const tauri = getTauri();
    if (!tauri) return;
    try {
      const [x, y] = await tauri.invoke<[number, number]>("hud_get_position");
      const next: HudPrefs = { ...prefsRef.current, x, y };
      prefsRef.current = next;
      savePrefs(next);
    } catch {
      // ignore
    }
  }, []);

  const toggleExpand = useCallback(
    async (nextExpanded: boolean) => {
      setExpanded(nextExpanded);
      const nextPrefs: HudPrefs = { ...prefsRef.current, expanded: nextExpanded };
      prefsRef.current = nextPrefs;
      savePrefs(nextPrefs);

      const tauri = getTauri();
      if (tauri) {
        const target = nextExpanded ? EXPANDED_SIZE : COMPACT_SIZE;
        await tauri.invoke("hud_resize", target).catch(() => undefined);
        await persistCurrentPosition();
      }
    },
    [persistCurrentPosition],
  );

  const sendCommand = useCallback(async (action: HudCommandAction) => {
    try {
      await fetch(appURL("/api/hud/command"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
    } catch {
      // ignore
    }
  }, []);

  const handleEmergencyStop = useCallback(async () => {
    setStopping(true);
    try {
      await fetch(appURL("/api/hud/stop"), { method: "POST" });
    } finally {
      window.setTimeout(() => setStopping(false), 600);
    }
  }, []);

  const handleFocusMain = useCallback(async () => {
    const tauri = getTauri();
    if (tauri) {
      await tauri.invoke("hud_focus_main").catch(() => undefined);
    }
    await sendCommand("focus_main");
  }, [sendCommand]);

  const state: HudAssistantState = snapshot?.state ?? "idle";
  const meta = STATE_META[state];
  const metrics = snapshot?.metrics ?? null;
  const obs = snapshot?.observer;
  const isApproval = state === "approval_required";
  const isFlashing = Boolean(notifyFlash) || isApproval;

  // ── Compact floating circular orb (96×96, white/grey industrial design) ──
  if (!expanded) {
    return (
      <div
        className="ultron-hud-root flex h-screen w-screen items-center justify-center bg-transparent"
        onMouseUp={() => void persistCurrentPosition()}
      >
        <button
          type="button"
          data-tauri-drag-region
          onClick={() => void toggleExpand(true)}
          aria-label={`Expand ULTRON HUD — ${meta.label}`}
          title={`ULTRON · ${meta.label} (click to expand, drag to move)`}
          className={[
            "group relative grid h-[76px] w-[76px] cursor-pointer place-items-center rounded-full border bg-[#FFFFFF]/92 backdrop-blur-xl transition-all duration-200 hover:scale-[1.04] active:scale-[0.98]",
            "shadow-[0_10px_28px_rgba(32,36,42,0.14),inset_0_1px_0_rgba(255,255,255,0.95),inset_0_-2px_6px_rgba(114,121,130,0.10)]",
            isApproval
              ? "border-[#E6D3B1] hud-notify-ring"
              : isFlashing
                ? "border-[#B8BFC7] hud-notify-ring"
                : "border-[#DDE1E5] hover:border-[#A0A6AE]",
          ].join(" ")}
        >
          <OrbVisualizer state={state} size={64} />
          <span
            aria-hidden="true"
            className={`absolute bottom-1.5 right-1.5 h-2.5 w-2.5 rounded-full border-2 border-[#FFFFFF] shadow-sm ${meta.dotClass}`}
          />
        </button>
      </div>
    );
  }

  // ── Expanded monochrome white/grey glass HUD panel (372×536) ──
  return (
    <div
      className="ultron-hud-root flex h-screen w-screen items-center justify-center bg-transparent p-1.5"
      onMouseUp={() => void persistCurrentPosition()}
    >
      <div
        className={[
          "hud-expand-in flex h-full w-full flex-col overflow-hidden rounded-[20px] border bg-[#F7F8FA]/92 text-[#20242A] backdrop-blur-2xl",
          "shadow-[0_20px_56px_rgba(32,36,42,0.16),0_2px_8px_rgba(32,36,42,0.06),inset_0_1px_0_rgba(255,255,255,0.92)]",
          isApproval ? "border-[#E6D3B1]" : "border-[#DDE1E5]",
        ].join(" ")}
      >
        {/* 1. Identity & Connection Header (draggable) */}
        <header
          data-tauri-drag-region
          className="flex h-[54px] shrink-0 cursor-move items-center justify-between border-b border-[#E9EBEE] bg-[#FFFFFF]/80 px-3.5"
        >
          <div className="pointer-events-none flex items-center gap-2.5">
            <div className="grid h-8 w-8 place-items-center rounded-full border border-[#E9EBEE] bg-[#FFFFFF] shadow-[inset_0_-1px_3px_rgba(114,121,130,0.08)]">
              <OrbVisualizer state={state} size={28} />
            </div>
            <div className="leading-tight">
              <div className="text-[0.7rem] font-semibold tracking-[0.22em] text-[#20242A]">
                ULTRON
              </div>
              <div className="mt-0.5 flex items-center gap-1.5 text-[0.64rem] text-[#727982]">
                <span
                  className={[
                    "h-1.5 w-1.5 rounded-full",
                    snapshot?.backendConnected ? "bg-[#4B7F62]" : "bg-[#A0A6AE]",
                  ].join(" ")}
                />
                <span>{snapshot?.backendConnected ? "Connected" : "Offline"}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => void handleFocusMain()}
              title="Open main ULTRON window"
              aria-label="Open main ULTRON window"
              className="grid h-7 w-7 place-items-center rounded-lg border border-transparent text-[#515862] transition-colors hover:border-[#DDE1E5] hover:bg-[#EFF1F3] hover:text-[#20242A] active:bg-[#E9EBEE]"
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => void toggleExpand(false)}
              title="Collapse to floating orb"
              aria-label="Collapse HUD"
              className="grid h-7 w-7 place-items-center rounded-lg border border-transparent text-[#515862] transition-colors hover:border-[#DDE1E5] hover:bg-[#EFF1F3] hover:text-[#20242A] active:bg-[#E9EBEE]"
            >
              <Minimize2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </header>

        {/* Main Content */}
        <div className="flex-1 space-y-2.5 overflow-y-auto px-3.5 py-3">
          {/* Notification Banner (transient, restrained status colors) */}
          {snapshot?.notification && notifyFlash ? (
            <div
              className={[
                "hud-notify-banner rounded-xl border px-3 py-2 text-[0.7rem] font-medium leading-snug",
                snapshot.notification.kind === "approval"
                  ? "border-[#E6D3B1] bg-[#FBF6EC] text-[#855B1E]"
                  : snapshot.notification.kind === "error" ||
                      snapshot.notification.kind === "stopped"
                    ? "border-[#E2C2C2] bg-[#F9EFEF] text-[#873B3B]"
                    : "border-[#C8DACF] bg-[#EFF5F1] text-[#3F6B52]",
              ].join(" ")}
            >
              {snapshot.notification.message}
            </div>
          ) : null}

          {/* 2. Current Assistant State & Mission (primary visual focus) */}
          <section className="rounded-2xl border border-[#DDE1E5] bg-[#FFFFFF] p-3 shadow-[0_1px_2px_rgba(32,36,42,0.03)]">
            <div className="flex items-center justify-between gap-2">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[0.64rem] font-medium ${meta.badgeClass}`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${meta.dotClass}`} />
                {meta.label}
              </span>
              <span className="font-mono text-[0.62rem] text-[#727982]">
                {snapshot?.currentTask ? `${snapshot.taskProgress}%` : "Standby"}
              </span>
            </div>

            <div className="mt-2.5">
              <div className="text-[0.6rem] font-medium uppercase tracking-[0.12em] text-[#A0A6AE]">
                Current Mission
              </div>
              <div className="mt-0.5 truncate text-[0.8rem] font-medium text-[#20242A]">
                {snapshot?.currentTask || meta.subtitle}
              </div>
            </div>

            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#EFF1F3]">
              <div
                className={[
                  "h-full rounded-full transition-all duration-500 ease-out",
                  state === "approval_required"
                    ? "bg-[#9A6B26]"
                    : state === "error"
                      ? "bg-[#9E4747]"
                      : "bg-[#20242A]",
                ].join(" ")}
                style={{ width: `${snapshot?.taskProgress ?? 0}%` }}
              />
            </div>
          </section>

          {/* 3. Active Application */}
          <section className="rounded-xl border border-[#E9EBEE] bg-[#FFFFFF] px-3 py-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[0.6rem] font-medium uppercase tracking-[0.12em] text-[#A0A6AE]">
                Active Application
              </span>
              <span className="font-mono text-[0.6rem] text-[#727982]">
                {metrics?.activeWindow.processName || "—"}
              </span>
            </div>
            <div className="mt-0.5 truncate text-[0.76rem] font-medium text-[#20242A]">
              {metrics?.activeWindow.title || "No foreground window"}
            </div>
          </section>

          {/* 4. Screen Observation */}
          <section className="rounded-xl border border-[#E9EBEE] bg-[#EFF1F3]/75 px-3 py-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-[0.6rem] font-medium uppercase tracking-[0.12em] text-[#727982]">
                <Eye className="h-3 w-3 text-[#515862]" />
                Screen Observation
              </span>
              <span className="font-mono text-[0.6rem] text-[#A0A6AE]">
                {obs?.status ?? "idle"} · {formatTime(obs?.capturedAt ?? null)}
              </span>
            </div>
            <p className="mt-1 line-clamp-3 text-[0.72rem] leading-relaxed text-[#515862]">
              {obs?.description || "Observer is standing by. No active screen capture."}
            </p>
            {obs?.latencyMs != null ? (
              <div className="mt-1 font-mono text-[0.58rem] text-[#A0A6AE]">
                Inference latency: {obs.latencyMs} ms
              </div>
            ) : null}
          </section>

          {/* 5. System Health (CPU, RAM, GPU, Battery + quiet Network row) */}
          <section className="space-y-1.5">
            <div className="grid grid-cols-4 gap-1.5">
              <div className="rounded-xl border border-[#E9EBEE] bg-[#FFFFFF] px-2 py-2">
                <div className="flex items-center gap-1 text-[0.56rem] font-medium uppercase tracking-[0.06em] text-[#A0A6AE]">
                  <Cpu className="h-2.5 w-2.5 text-[#515862]" />
                  CPU
                </div>
                <div className="mt-0.5 font-mono text-[0.74rem] font-semibold text-[#20242A]">
                  {metrics ? `${Math.round(metrics.cpuPercent)}%` : "—"}
                </div>
              </div>

              <div className="rounded-xl border border-[#E9EBEE] bg-[#FFFFFF] px-2 py-2">
                <div className="flex items-center gap-1 text-[0.56rem] font-medium uppercase tracking-[0.06em] text-[#A0A6AE]">
                  <MemoryStick className="h-2.5 w-2.5 text-[#515862]" />
                  RAM
                </div>
                <div className="mt-0.5 font-mono text-[0.74rem] font-semibold text-[#20242A]">
                  {metrics ? `${Math.round(metrics.ramPercent)}%` : "—"}
                </div>
              </div>

              <div className="rounded-xl border border-[#E9EBEE] bg-[#FFFFFF] px-2 py-2">
                <div className="flex items-center gap-1 text-[0.56rem] font-medium uppercase tracking-[0.06em] text-[#A0A6AE]">
                  <Gauge className="h-2.5 w-2.5 text-[#515862]" />
                  GPU
                </div>
                <div className="mt-0.5 font-mono text-[0.74rem] font-semibold text-[#20242A]">
                  {metrics?.gpu ? `${Math.round(metrics.gpu.util_percent)}%` : "N/A"}
                </div>
              </div>

              <div className="rounded-xl border border-[#E9EBEE] bg-[#FFFFFF] px-2 py-2">
                <div className="flex items-center gap-1 text-[0.56rem] font-medium uppercase tracking-[0.06em] text-[#A0A6AE]">
                  {metrics?.battery?.plugged ? (
                    <BatteryCharging className="h-2.5 w-2.5 text-[#4B7F62]" />
                  ) : (
                    <Battery className="h-2.5 w-2.5 text-[#515862]" />
                  )}
                  BAT
                </div>
                <div className="mt-0.5 font-mono text-[0.74rem] font-semibold text-[#20242A]">
                  {metrics?.battery ? `${Math.round(metrics.battery.percent)}%` : "AC"}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between rounded-lg border border-[#E9EBEE] bg-[#EFF1F3]/60 px-2.5 py-1 text-[0.62rem] text-[#727982]">
              <span className="inline-flex items-center gap-1.5">
                {metrics?.network.connected ? (
                  <Wifi className="h-3 w-3 text-[#4B7F62]" />
                ) : (
                  <WifiOff className="h-3 w-3 text-[#A0A6AE]" />
                )}
                {metrics
                  ? metrics.network.connected
                    ? "Network connected"
                    : "Offline"
                  : "Network status unavailable"}
              </span>
              {metrics ? (
                <span className="font-mono text-[0.58rem] text-[#A0A6AE]">
                  {metrics.ramUsedGb}/{metrics.ramTotalGb} GB · ↓{metrics.network.recvMb}M
                </span>
              ) : null}
            </div>
          </section>

          {snapshot?.lastError ? (
            <div className="rounded-xl border border-[#E2C2C2] bg-[#F9EFEF] px-3 py-1.5 text-[0.68rem] text-[#873B3B]">
              {snapshot.lastError}
            </div>
          ) : null}
        </div>

        {/* 6. Voice & Emergency Controls Footer */}
        <footer className="shrink-0 space-y-2 border-t border-[#E9EBEE] bg-[#FFFFFF]/90 px-3.5 py-2.5">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void sendCommand("toggle_voice")}
              title={`Toggle voice (${snapshot?.voiceShortcut ?? "Ctrl+Shift+M"})`}
              className={[
                "inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg border text-[0.72rem] font-medium transition-all active:scale-[0.98]",
                snapshot?.listening
                  ? "border-[#20242A] bg-[#20242A] text-[#FFFFFF] shadow-sm"
                  : "border-[#DDE1E5] bg-[#FFFFFF] text-[#20242A] hover:bg-[#EFF1F3]",
              ].join(" ")}
            >
              {snapshot?.listening ? (
                <Mic className="h-3.5 w-3.5" />
              ) : (
                <MicOff className="h-3.5 w-3.5 text-[#515862]" />
              )}
              {snapshot?.listening ? "Listening" : "Voice"}
              <span
                className={[
                  "hidden font-mono text-[0.58rem] sm:inline",
                  snapshot?.listening ? "text-white/70" : "text-[#A0A6AE]",
                ].join(" ")}
              >
                {snapshot?.voiceShortcut ?? "Ctrl+Shift+M"}
              </span>
            </button>

            <button
              type="button"
              onClick={() => void sendCommand("toggle_mute")}
              aria-pressed={snapshot?.muted ?? false}
              title={snapshot?.muted ? "Unmute voice replies" : "Mute voice replies"}
              className={[
                "grid h-8 w-8 shrink-0 place-items-center rounded-lg border transition-all active:scale-[0.96]",
                snapshot?.muted
                  ? "border-[#DDE1E5] bg-[#EFF1F3] text-[#727982]"
                  : "border-[#DDE1E5] bg-[#FFFFFF] text-[#20242A] hover:bg-[#EFF1F3]",
              ].join(" ")}
            >
              {snapshot?.muted ? (
                <VolumeX className="h-3.5 w-3.5" />
              ) : (
                <Volume2 className="h-3.5 w-3.5 text-[#515862]" />
              )}
            </button>
          </div>

          <button
            type="button"
            disabled={stopping}
            onClick={() => void handleEmergencyStop()}
            className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-[#E2C2C2] bg-[#F9EFEF] text-[0.7rem] font-semibold tracking-[0.14em] text-[#873B3B] transition-all hover:border-[#CFA0A0] hover:bg-[#F3E2E2] active:scale-[0.98] disabled:opacity-60"
          >
            <OctagonX className="h-3.5 w-3.5 text-[#9E4747]" />
            {stopping ? "STOPPING…" : "EMERGENCY STOP"}
          </button>
        </footer>
      </div>
    </div>
  );
}
