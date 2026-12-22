import type { SourceRef, ToolActivity } from "./types";

export interface ThreadTurn {
  id: string;
  role: "user" | "assistant";
  text: string;
  status: "done" | "pending" | "failed";
  /** Pages this reply actually read, shown as links under the text. */
  sources?: SourceRef[];
  /** What the assistant is doing right now, while the turn is still open. */
  activity?: string;
  /** Recorded tool activity steps for this turn, from actual server events. */
  activities?: ToolActivity[];
  /** True while the turn is waiting for the owner's decision. */
  awaitingApproval?: boolean;
  /** Model id reported by the server when the turn completed. */
  model?: string;
  /** Timestamp when this turn was created. */
  at?: number;
}

export interface AssistantProject {
  id: string;
  name: string;
  createdAt: number;
}

export interface ConversationRecord {
  id: string;
  title: string;
  projectId: string | null;
  createdAt: number;
  updatedAt: number;
  turns: ThreadTurn[];
}

export interface AssistantSettings {
  voiceReplies: boolean;
  autoScroll: boolean;
  reducedMotionOverride: boolean;
}

export interface SystemStatusSnapshot {
  checkedAt: number;
  loading: boolean;
  router: {
    configured: boolean;
    model: string | null;
  } | null;
  tools: {
    connected: boolean;
    list: string[];
  } | null;
  tts: {
    configured: boolean;
    reason: string | null;
    model: string | null;
    format: string | null;
    voiceProfile: string | null;
    embeddingShape: number[] | null;
    embeddingDtype: string | null;
  } | null;
  error: string | null;
}

export const DEFAULT_SETTINGS: AssistantSettings = {
  voiceReplies: true,
  autoScroll: true,
  reducedMotionOverride: false,
};

const CONVERSATIONS_KEY = "jarvis.conversations.v1";
const PROJECTS_KEY = "jarvis.projects.v1";
const SETTINGS_KEY = "jarvis.settings.v1";
const MAX_CONVERSATIONS = 40;

function safeRead<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWrite(key: string, value: unknown): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage quota full or blocked — fail quietly without breaking the app.
  }
}

export function loadConversations(): ConversationRecord[] {
  const parsed = safeRead<unknown>(CONVERSATIONS_KEY, []);
  if (!Array.isArray(parsed)) return [];
  return parsed.filter(
    (item): item is ConversationRecord =>
      Boolean(item) &&
      typeof item === "object" &&
      typeof (item as ConversationRecord).id === "string" &&
      Array.isArray((item as ConversationRecord).turns),
  );
}

export function saveConversations(list: ConversationRecord[]): void {
  safeWrite(CONVERSATIONS_KEY, list.slice(0, MAX_CONVERSATIONS));
}

export function loadProjects(): AssistantProject[] {
  const parsed = safeRead<unknown>(PROJECTS_KEY, []);
  if (!Array.isArray(parsed)) return [];
  return parsed.filter(
    (item): item is AssistantProject =>
      Boolean(item) &&
      typeof item === "object" &&
      typeof (item as AssistantProject).id === "string" &&
      typeof (item as AssistantProject).name === "string",
  );
}

export function saveProjects(list: AssistantProject[]): void {
  safeWrite(PROJECTS_KEY, list);
}

export function loadSettings(): AssistantSettings {
  const parsed = safeRead<Partial<AssistantSettings>>(SETTINGS_KEY, {});
  return {
    voiceReplies:
      typeof parsed.voiceReplies === "boolean"
        ? parsed.voiceReplies
        : DEFAULT_SETTINGS.voiceReplies,
    autoScroll:
      typeof parsed.autoScroll === "boolean"
        ? parsed.autoScroll
        : DEFAULT_SETTINGS.autoScroll,
    reducedMotionOverride:
      typeof parsed.reducedMotionOverride === "boolean"
        ? parsed.reducedMotionOverride
        : DEFAULT_SETTINGS.reducedMotionOverride,
  };
}

export function saveSettings(settings: AssistantSettings): void {
  safeWrite(SETTINGS_KEY, settings);
}

export function deriveConversationTitle(turns: ThreadTurn[]): string {
  const firstUser = turns.find((turn) => turn.role === "user" && turn.text.trim());
  if (!firstUser) return "New conversation";
  const singleLine = firstUser.text.replace(/\s+/g, " ").trim();
  return singleLine.length > 44 ? `${singleLine.slice(0, 44)}…` : singleLine;
}

export function groupConversationsByDate(
  conversations: ConversationRecord[],
): Array<{ label: string; items: ConversationRecord[] }> {
  const now = new Date();
  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
  ).getTime();
  const startOfYesterday = startOfToday - 24 * 60 * 60 * 1000;
  const startOfWeek = startOfToday - 7 * 24 * 60 * 60 * 1000;

  const today: ConversationRecord[] = [];
  const yesterday: ConversationRecord[] = [];
  const week: ConversationRecord[] = [];
  const older: ConversationRecord[] = [];

  for (const item of [...conversations].sort((a, b) => b.updatedAt - a.updatedAt)) {
    if (item.updatedAt >= startOfToday) today.push(item);
    else if (item.updatedAt >= startOfYesterday) yesterday.push(item);
    else if (item.updatedAt >= startOfWeek) week.push(item);
    else older.push(item);
  }

  return [
    { label: "Today", items: today },
    { label: "Yesterday", items: yesterday },
    { label: "Previous 7 days", items: week },
    { label: "Earlier", items: older },
  ].filter((group) => group.items.length > 0);
}
