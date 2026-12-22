export type ObserverRunStatus =
  | "idle"
  | "observing"
  | "paused"
  | "stopped"
  | "blocked"
  | "error";

export interface ObserverScreenshot {
  capturedAt: number;
  width: number;
  height: number;
  originalWidth: number;
  originalHeight: number;
  bytes: number;
  mime: string;
  dataUrl: string;
  activeWindow: string;
  processName: string;
  persisted: false;
}

export interface ScreenObservation {
  observedAt: number;
  capturedAt: number;
  activeApplication: string;
  visible: string;
  uiState: string;
  changedSincePrevious: string;
  uncertainty: string;
  model: string;
  latencyMs: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  estimatedCost: number | null;
  usedImageInput: true;
}

export interface ObserverSnapshot {
  status: ObserverRunStatus;
  readOnly: true;
  persisted: false;
  captureIntervalMs: number;
  model: string;
  backendConnected: boolean;
  routerConfigured: boolean;
  inFlight: boolean;
  latestScreenshot: ObserverScreenshot | null;
  latestObservation: ScreenObservation | null;
  framesCaptured: number;
  framesProcessed: number;
  framesDropped: number;
  totalTokens: number;
  totalEstimatedCost: number;
  lastCaptureAt: number | null;
  lastLatencyMs: number | null;
  lastError: string | null;
  startedAt: number | null;
  stoppedAt: number | null;
}

export type ObserverControlAction = "start" | "pause" | "resume" | "stop";
