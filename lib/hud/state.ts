import { getScreenObserver } from "@/lib/observer/service";
import type {
  HudAssistantState,
  HudCommandAction,
  HudNotification,
  HudStateSnapshot,
  HudSystemMetrics,
} from "./types";

const DEFAULT_BACKEND_URL = "http://127.0.0.1:8000";
const METRICS_CACHE_TTL_MS = 2000;

const ALLOWED_STATES = new Set<HudAssistantState>([
  "idle",
  "listening",
  "thinking",
  "observing",
  "acting",
  "approval_required",
  "error",
]);

interface HudInternalState {
  state: HudAssistantState;
  currentTask: string | null;
  taskProgress: number;
  muted: boolean;
  listening: boolean;
  voiceShortcut: string;
  lastError: string | null;
  notification: HudNotification | null;
  stopSeq: number;
  commandSeq: number;
  lastCommand: HudCommandAction | null;
  updatedAt: number;
}

declare global {
  var __ultronHudState: HudInternalState | undefined;
  var __ultronHudMetricsCache:
    | { at: number; connected: boolean; metrics: HudSystemMetrics | null }
    | undefined;
}

function getStore(): HudInternalState {
  if (!globalThis.__ultronHudState) {
    globalThis.__ultronHudState = {
      state: "idle",
      currentTask: null,
      taskProgress: 0,
      muted: false,
      listening: false,
      voiceShortcut: "Ctrl+Shift+M",
      lastError: null,
      notification: null,
      stopSeq: 0,
      commandSeq: 0,
      lastCommand: null,
      updatedAt: Date.now(),
    };
  }
  return globalThis.__ultronHudState;
}

function backendBaseUrl(): string {
  return (
    process.env.COMPUTER_BACKEND_URL?.trim() || DEFAULT_BACKEND_URL
  ).replace(/\/+$/, "");
}

function backendToken(): string {
  return process.env.JARVIS_TOOL_TOKEN?.trim() || "";
}

async function fetchMetrics(): Promise<{
  connected: boolean;
  metrics: HudSystemMetrics | null;
}> {
  const cached = globalThis.__ultronHudMetricsCache;
  if (cached && Date.now() - cached.at < METRICS_CACHE_TTL_MS) {
    return { connected: cached.connected, metrics: cached.metrics };
  }

  try {
    const resp = await fetch(`${backendBaseUrl()}/api/v1/hud/metrics`, {
      cache: "no-store",
      signal: AbortSignal.timeout(1500),
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = (await resp.json()) as Record<string, unknown>;
    const ram = (data.ram as Record<string, unknown>) ?? {};
    const net = (data.network as Record<string, unknown>) ?? {};
    const batt = data.battery as Record<string, unknown> | null;
    const aw = (data.active_window as Record<string, unknown>) ?? {};
    const gpu = data.gpu as Record<string, unknown> | null;

    const metrics: HudSystemMetrics = {
      capturedAt: Number(data.captured_at ?? Date.now()),
      cpuPercent: Number(data.cpu_percent ?? 0),
      ramPercent: Number(ram.percent ?? 0),
      ramUsedGb: Number(ram.used_gb ?? 0),
      ramTotalGb: Number(ram.total_gb ?? 0),
      gpu: gpu
        ? {
            name: String(gpu.name ?? "GPU"),
            util_percent: Number(gpu.util_percent ?? 0),
            mem_used_mb: Number(gpu.mem_used_mb ?? 0),
            mem_total_mb: Number(gpu.mem_total_mb ?? 0),
          }
        : null,
      battery: batt
        ? {
            percent: Number(batt.percent ?? 0),
            plugged: Boolean(batt.plugged),
          }
        : null,
      network: {
        connected: Boolean(net.connected),
        sentMb: Number(net.sent_mb ?? 0),
        recvMb: Number(net.recv_mb ?? 0),
      },
      activeWindow: {
        title: String(aw.title ?? ""),
        processName: String(aw.process_name ?? ""),
      },
    };
    globalThis.__ultronHudMetricsCache = {
      at: Date.now(),
      connected: true,
      metrics,
    };
    return { connected: true, metrics };
  } catch {
    globalThis.__ultronHudMetricsCache = {
      at: Date.now(),
      connected: false,
      metrics: cached?.metrics ?? null,
    };
    return { connected: false, metrics: cached?.metrics ?? null };
  }
}

export function updateHudAssistantState(patch: Record<string, unknown>): HudInternalState {
  const store = getStore();
  if (typeof patch.state === "string" && ALLOWED_STATES.has(patch.state as HudAssistantState)) {
    store.state = patch.state as HudAssistantState;
  }
  if ("currentTask" in patch) {
    store.currentTask =
      typeof patch.currentTask === "string" && patch.currentTask.trim()
        ? patch.currentTask.trim().slice(0, 180)
        : null;
  }
  if (typeof patch.taskProgress === "number" && Number.isFinite(patch.taskProgress)) {
    store.taskProgress = Math.max(0, Math.min(100, Math.round(patch.taskProgress)));
  }
  if (typeof patch.muted === "boolean") store.muted = patch.muted;
  if (typeof patch.listening === "boolean") store.listening = patch.listening;
  if ("lastError" in patch) {
    store.lastError =
      typeof patch.lastError === "string" && patch.lastError.trim()
        ? patch.lastError.trim().slice(0, 220)
        : null;
  }
  if (patch.notification && typeof patch.notification === "object") {
    const n = patch.notification as Record<string, unknown>;
    const kind = n.kind;
    if (
      kind === "completed" ||
      kind === "approval" ||
      kind === "error" ||
      kind === "stopped"
    ) {
      store.notification = {
        id: typeof n.id === "string" ? n.id : `hud-n-${Date.now()}`,
        kind,
        message: typeof n.message === "string" ? n.message.slice(0, 160) : "",
        at: Date.now(),
      };
    }
  }
  store.updatedAt = Date.now();
  return store;
}

export function pushHudCommand(action: HudCommandAction): HudInternalState {
  const store = getStore();
  store.commandSeq += 1;
  store.lastCommand = action;
  store.updatedAt = Date.now();
  return store;
}

export async function triggerEmergencyStop(): Promise<{
  observerStopped: boolean;
  computerStopSent: boolean;
  computerStopError: string | null;
  stopSeq: number;
}> {
  const store = getStore();

  // 1. Immediately halt the live Screen Observer (cancels capture + aborts inference).
  getScreenObserver().stop();

  // 2. Call existing FastAPI computer-use cancellation endpoint.
  let computerStopSent = false;
  let computerStopError: string | null = null;
  const token = backendToken();
  if (token) {
    try {
      const resp = await fetch(`${backendBaseUrl()}/api/v1/computer/stop`, {
        method: "POST",
        headers: { "x-jarvis-tool-token": token },
        signal: AbortSignal.timeout(2500),
      });
      if (resp.ok) {
        computerStopSent = true;
      } else {
        computerStopError = `Backend stop returned HTTP ${resp.status}.`;
      }
    } catch (err) {
      computerStopError =
        err instanceof Error ? err.message : "Could not reach backend stop endpoint.";
    }
  } else {
    computerStopError = "JARVIS_TOOL_TOKEN not configured.";
  }

  // 3. Signal main assistant window to abort any active stream and silence TTS.
  store.stopSeq += 1;
  store.commandSeq += 1;
  store.lastCommand = "emergency_stop";
  store.state = "idle";
  store.listening = false;
  store.currentTask = null;
  store.taskProgress = 0;
  store.notification = {
    id: `stop-${Date.now()}`,
    kind: "stopped",
    message: "Emergency STOP triggered — tasks, observer, and audio halted.",
    at: Date.now(),
  };
  store.updatedAt = Date.now();

  return {
    observerStopped: true,
    computerStopSent,
    computerStopError,
    stopSeq: store.stopSeq,
  };
}

export async function getHudSnapshot(): Promise<HudStateSnapshot> {
  const store = getStore();
  const obs = getScreenObserver().getSnapshot();
  const { connected, metrics } = await fetchMetrics();

  // Derive effective live state without duplicating Screen Observer logic.
  let effectiveState = store.state;
  if (effectiveState === "idle" && obs.status === "observing") {
    effectiveState = "observing";
  }

  return {
    state: effectiveState,
    currentTask: store.currentTask,
    taskProgress: store.taskProgress,
    muted: store.muted,
    listening: store.listening,
    voiceShortcut: store.voiceShortcut,
    lastError: store.lastError ?? obs.lastError,
    notification: store.notification,
    observer: {
      status: obs.status,
      inFlight: obs.inFlight,
      activeApplication: obs.latestObservation?.activeApplication ?? null,
      description: obs.latestObservation?.visible ?? null,
      capturedAt: obs.latestObservation?.capturedAt ?? obs.lastCaptureAt,
      latencyMs: obs.latestObservation?.latencyMs ?? obs.lastLatencyMs,
    },
    metrics,
    backendConnected: connected,
    stopSeq: store.stopSeq,
    commandSeq: store.commandSeq,
    lastCommand: store.lastCommand,
    updatedAt: store.updatedAt,
  };
}
