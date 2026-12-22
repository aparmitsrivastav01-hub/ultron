export type HudAssistantState =
  | "idle"
  | "listening"
  | "thinking"
  | "observing"
  | "acting"
  | "approval_required"
  | "error";

export type HudCommandAction =
  | "toggle_voice"
  | "toggle_mute"
  | "focus_main"
  | "emergency_stop";

export interface HudNotification {
  id: string;
  kind: "completed" | "approval" | "error" | "stopped";
  message: string;
  at: number;
}

export interface HudGpuMetrics {
  name: string;
  util_percent: number;
  mem_used_mb: number;
  mem_total_mb: number;
}

export interface HudSystemMetrics {
  capturedAt: number;
  cpuPercent: number;
  ramPercent: number;
  ramUsedGb: number;
  ramTotalGb: number;
  gpu: HudGpuMetrics | null;
  battery: { percent: number; plugged: boolean } | null;
  network: { connected: boolean; sentMb: number; recvMb: number };
  activeWindow: { title: string; processName: string };
}

export interface HudObserverSummary {
  status: string;
  inFlight: boolean;
  activeApplication: string | null;
  description: string | null;
  capturedAt: number | null;
  latencyMs: number | null;
}

export interface HudStateSnapshot {
  state: HudAssistantState;
  currentTask: string | null;
  taskProgress: number;
  muted: boolean;
  listening: boolean;
  voiceShortcut: string;
  lastError: string | null;
  notification: HudNotification | null;
  observer: HudObserverSummary;
  metrics: HudSystemMetrics | null;
  backendConnected: boolean;
  stopSeq: number;
  commandSeq: number;
  lastCommand: HudCommandAction | null;
  updatedAt: number;
}
