export type AssistantState =
  | "idle"
  | "listening"
  | "thinking"
  | "searching"
  | "reading"
  | "executing"
  | "speaking"
  | "error";

export type ActivityKind =
  | "listening"
  | "processing"
  | "memory"
  | "model"
  | "tool"
  | "composing"
  | "speaking"
  | "notice";

export type ActivityStatus = "pending" | "active" | "done" | "failed";

export interface ActivityItem {
  id: string;
  kind: ActivityKind;
  label: string;
  detail?: string;
  status: ActivityStatus;
  startedAt: number;
  endedAt?: number;
}

export interface ModelSelection {
  id: string;
  provider: string;
  model: string;
}

export interface NoticeItem {
  id: string;
  text: string;
  tone: "info" | "warn";
  at: number;
}

/**
 * Every event the assistant surface understands. A future backend adapter only
 * has to translate its own stream into this union; nothing in the UI reaches
 * past this contract.
 */
export type AssistantEvent =
  | { type: "state"; state: AssistantState }
  | { type: "activity"; item: ActivityItem }
  | { type: "notice"; notice: NoticeItem }
  | { type: "clear" };

/**
 * The one interface the interface talks to. `send` receives plain text from the
 * composer or the microphone; the transport decides what, if anything, happens.
 */
export interface AssistantTransport {
  readonly id: string;
  readonly simulated: boolean;
  subscribe(listener: (event: AssistantEvent) => void): () => void;
  send(text: string): void;
  /** Stop any work in progress and leave the interface quiet. */
  cancel(): void;
  dispose(): void;
}

export const MODEL_OPTIONS: ModelSelection[] = [
  { id: "anthropic-claude", provider: "Anthropic", model: "Claude" },
  { id: "openai-gpt", provider: "OpenAI", model: "GPT" },
  { id: "local-ollama", provider: "Local (Ollama)", model: "Local model" },
];

export const DEFAULT_MODEL_ID = MODEL_OPTIONS[0].id;

export const STATE_LABEL: Record<AssistantState, string> = {
  idle: "Ready",
  listening: "Listening",
  thinking: "Thinking",
  searching: "Searching the web",
  reading: "Reading sources",
  executing: "Executing action",
  speaking: "Speaking",
  error: "Error",
};

/** A page the assistant actually read, shown as a link under its reply. */
export interface SourceRef {
  title: string;
  url: string;
}

/** Optional structured preview for email/bulk-action confirmations. */
export interface EmailApprovalPreview {
  action: string;
  to?: string;
  cc?: string;
  bcc?: string;
  subject?: string;
  body?: string;
  threadId?: string | null;
  count?: number;
  labels?: string[];
}

/** An action that changes something and therefore needs the owner's consent. */
export interface ApprovalRequest {
  id: string;
  tool: string;
  label: string;
  url: string | null;
  goal: string | null;
  reason: string;
  preview?: EmailApprovalPreview;
}

/** One tool call the model asked for, in the shape providers stream. */
export interface ToolCall {
  id: string;
  name: string;
  arguments: string;
}

/** The OpenAI-compatible function schema sent with a chat request. */
export interface ToolDefinition {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

/** A live stage the assistant is running, streamed to the interface. */
export interface ToolActivity {
  phase: "search" | "fetch" | "automation" | "gmail" | "computer" | "other";
  label: string;
  status: "active" | "done" | "failed";
  detail?: string;
}
