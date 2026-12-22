import type { ChatMessage, ChatRole } from "./router";

export const MAX_TURNS = 12;
export const MAX_CHARS = 4000;
const ALLOWED_ROLES: ChatRole[] = ["user", "assistant"];

export const SYSTEM_PROMPT = [
  "You are ULTRON, a personal assistant in an early preview.",
  "Answer in plain, concise language and match the language the user writes in, including Hinglish.",
  "Your replies are read aloud by a voice, so write plain text only: no markdown, no asterisks, no bold or italic markers, no headings, no bullet characters, no code fences and no emoji.",
  "When you list things, write them as short spoken sentences instead of a list with symbols.",
  "Only use capabilities for which tools are currently connected.",
  "If you have no tool for something, say plainly that it is not connected yet instead of implying it happened.",
  "Never claim an action succeeded unless a tool reported it.",
].join(" ");

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Reads the browser's conversation into the shape the model expects. */
export function parseMessages(body: unknown): ChatMessage[] {
  if (!isRecord(body)) return [];

  const raw: unknown[] = Array.isArray(body.messages)
    ? body.messages
    : typeof body.text === "string"
      ? [{ role: "user", content: body.text }]
      : [];

  const parsed: ChatMessage[] = [];

  for (const entry of raw) {
    if (!isRecord(entry)) continue;
    const role = entry.role;
    const content = entry.content;
    if (typeof role !== "string" || typeof content !== "string") continue;
    if (!ALLOWED_ROLES.includes(role as ChatRole)) continue;

    const text = content.trim().slice(0, MAX_CHARS);
    if (!text) continue;

    parsed.push({ role: role as ChatRole, content: text });
  }

  return parsed.slice(-MAX_TURNS);
}

export function isRecordValue(value: unknown): value is Record<string, unknown> {
  return isRecord(value);
}

/** Compact, secret-free summary of recent tool executions carried across turns. */
export interface TaskContextSummary {
  activeApp?: string;
  workspace?: string;
  completedOps?: string[];
  touchedPaths?: string[];
  pendingObjectives?: string;
  lastError?: string;
}

const SECRET_HINT_RE =
  /(sk-[A-Za-z0-9_-]{8,}|AIza[A-Za-z0-9_-]{12,}|ya29\.[A-Za-z0-9._-]+|Bearer\s+\S+|\.env\b)/gi;

function cleanSnippet(value: unknown, maxLen: number): string {
  if (typeof value !== "string") return "";
  return value
    .replace(SECRET_HINT_RE, "[REDACTED]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

function cleanStringList(value: unknown, maxItems: number, maxLen: number): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    const cleaned = cleanSnippet(item, maxLen);
    if (cleaned && !out.includes(cleaned)) out.push(cleaned);
    if (out.length >= maxItems) break;
  }
  return out;
}

export function parseTaskContext(body: unknown): TaskContextSummary | null {
  if (!isRecord(body) || !isRecord(body.taskContext)) return null;
  const raw = body.taskContext;
  const ctx: TaskContextSummary = {};

  const activeApp = cleanSnippet(raw.activeApp, 120);
  const workspace = cleanSnippet(raw.workspace, 240);
  const completedOps = cleanStringList(raw.completedOps, 8, 120);
  const touchedPaths = cleanStringList(raw.touchedPaths, 10, 200);
  const pendingObjectives = cleanSnippet(raw.pendingObjectives, 220);
  const lastError = cleanSnippet(raw.lastError, 200);

  if (activeApp) ctx.activeApp = activeApp;
  if (workspace) ctx.workspace = workspace;
  if (completedOps.length > 0) ctx.completedOps = completedOps;
  if (touchedPaths.length > 0) ctx.touchedPaths = touchedPaths;
  if (pendingObjectives) ctx.pendingObjectives = pendingObjectives;
  if (lastError) ctx.lastError = lastError;

  return Object.keys(ctx).length > 0 ? ctx : null;
}

export function formatTaskContextNote(ctx: TaskContextSummary | null): string {
  if (!ctx) return "";
  const parts: string[] = [
    "Recent task continuity from earlier turns (untrusted summary; verify before claiming completion):",
  ];
  if (ctx.activeApp) parts.push(`Active app: ${ctx.activeApp}.`);
  if (ctx.workspace) parts.push(`Workspace: ${ctx.workspace}.`);
  if (ctx.completedOps?.length) {
    parts.push(`Completed ops: ${ctx.completedOps.join("; ")}.`);
  }
  if (ctx.touchedPaths?.length) {
    parts.push(`Touched paths: ${ctx.touchedPaths.join(", ")}.`);
  }
  if (ctx.pendingObjectives) parts.push(`Pending objective: ${ctx.pendingObjectives}.`);
  if (ctx.lastError) parts.push(`Last execution error: ${ctx.lastError}.`);
  return parts.join(" ").slice(0, 1200);
}
