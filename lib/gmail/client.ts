import {
  buildRawMimeMessage,
  hasValidRecipient,
  parseEmailMessage,
  parseEmailSummary,
  quoteGmailSearchValue,
  type RawGmailMessage,
} from "./mime";
import { getValidAccessToken } from "./oauth";
import {
  GmailError,
  type EmailDraft,
  type EmailMessage,
  type EmailSummary,
  type EmailThread,
} from "./types";

const GMAIL_API_BASE = "https://gmail.googleapis.com/gmail/v1/users/me";
const REQUEST_TIMEOUT_MS = 20_000;
const MAX_RETRIES = 2;

export interface GmailClientOptions {
  tokenProvider?: (forceRefresh?: boolean) => Promise<string>;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normalizeLimit(limit: unknown, fallback = 10, max = 50): number {
  const n = typeof limit === "number" && Number.isFinite(limit) ? Math.floor(limit) : fallback;
  return Math.max(1, Math.min(max, n));
}

async function gmailRequest<T>(
  path: string,
  init: { method?: string; body?: unknown; query?: Record<string, string | number | undefined> } = {},
  options: GmailClientOptions = {},
): Promise<T> {
  const tokenProvider = options.tokenProvider ?? getValidAccessToken;
  const params = new URLSearchParams();
  if (init.query) {
    for (const [key, value] of Object.entries(init.query)) {
      if (value !== undefined && String(value).length > 0) {
        params.set(key, String(value));
      }
    }
  }
  const url = `${GMAIL_API_BASE}${path}${params.size > 0 ? `?${params.toString()}` : ""}`;

  let refreshed = false;

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
    const token = await tokenProvider(refreshed);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    let response: Response;
    try {
      response = await fetch(url, {
        method: init.method ?? "GET",
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/json",
          ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
        },
        body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
        signal: controller.signal,
        cache: "no-store",
      });
    } catch (error) {
      clearTimeout(timer);
      if (error instanceof Error && error.name === "AbortError") {
        throw new GmailError("GMAIL_TIMEOUT", "Gmail took too long to respond.");
      }
      throw new GmailError("GMAIL_UNREACHABLE", "Could not reach the Gmail API.");
    } finally {
      clearTimeout(timer);
    }

    if (response.status === 401 && !refreshed) {
      await response.body?.cancel().catch(() => undefined);
      refreshed = true;
      continue;
    }

    if ((response.status === 429 || response.status >= 500) && attempt < MAX_RETRIES) {
      const retryAfter = Number.parseFloat(response.headers.get("retry-after") ?? "");
      await response.body?.cancel().catch(() => undefined);
      const waitMs = Number.isFinite(retryAfter)
        ? Math.min(5000, Math.max(300, retryAfter * 1000))
        : 400 * (attempt + 1);
      await delay(waitMs);
      continue;
    }

    if (response.status === 204) {
      return undefined as T;
    }

    const payload = (await response.json().catch(() => null)) as
      | { error?: { message?: string } }
      | null;

    if (!response.ok) {
      const detail = payload?.error?.message;
      if (response.status === 401 || response.status === 403) {
        throw new GmailError(
          "GMAIL_AUTH_FAILED",
          detail || "Gmail authorization failed or lacks required permission.",
          response.status,
        );
      }
      if (response.status === 404) {
        throw new GmailError(
          "GMAIL_NOT_FOUND",
          detail || "The requested email, thread, or draft was not found.",
          404,
        );
      }
      if (response.status === 429) {
        throw new GmailError(
          "GMAIL_RATE_LIMITED",
          "Gmail API rate limit reached. Please try again shortly.",
          429,
        );
      }
      if (response.status === 400) {
        throw new GmailError(
          "GMAIL_INVALID_REQUEST",
          detail || "Gmail rejected the request as invalid.",
          400,
        );
      }
      throw new GmailError(
        "GMAIL_UPSTREAM",
        detail || "Gmail API returned an error.",
        response.status,
      );
    }

    return payload as T;
  }

  throw new GmailError("GMAIL_UPSTREAM", "Gmail API request failed after retries.");
}

/* ------------------------------------------------------------------ *
 * Reading & Listing
 * ------------------------------------------------------------------ */

export async function getProfile(options: GmailClientOptions = {}): Promise<{
  emailAddress: string;
  messagesTotal: number;
  threadsTotal: number;
}> {
  return gmailRequest("/profile", {}, options);
}

export async function listLabels(
  options: GmailClientOptions = {},
): Promise<Array<{ id: string; name: string; type?: string }>> {
  const res = await gmailRequest<{
    labels?: Array<{ id: string; name: string; type?: string }>;
  }>("/labels", {}, options);
  return Array.isArray(res.labels) ? res.labels : [];
}

async function resolveLabelId(
  nameOrId: string,
  options: GmailClientOptions = {},
): Promise<string> {
  const trimmed = nameOrId.trim();
  if (!trimmed) {
    throw new GmailError("GMAIL_INVALID_REQUEST", "A label name or ID is required.");
  }
  const labels = await listLabels(options);
  const exactId = labels.find((l) => l.id === trimmed);
  if (exactId) return exactId.id;
  const byName = labels.find((l) => l.name.toLowerCase() === trimmed.toLowerCase());
  if (byName) return byName.id;
  throw new GmailError("GMAIL_NOT_FOUND", `Label "${trimmed}" does not exist in Gmail.`);
}

export async function getEmailSummaryById(
  id: string,
  options: GmailClientOptions = {},
): Promise<EmailSummary> {
  const safeId = id.trim();
  if (!safeId) throw new GmailError("GMAIL_INVALID_REQUEST", "An email ID is required.");
  const raw = await gmailRequest<RawGmailMessage>(
    `/messages/${encodeURIComponent(safeId)}`,
    { query: { format: "metadata" } },
    options,
  );
  return parseEmailSummary(raw);
}

export interface ListEmailsResult {
  messages: EmailSummary[];
  nextPageToken: string | null;
  resultSizeEstimate: number;
}

export async function listEmails(
  input: {
    query?: string;
    labelIds?: string[];
    maxResults?: number;
    pageToken?: string;
    includeSpamTrash?: boolean;
  } = {},
  options: GmailClientOptions = {},
): Promise<ListEmailsResult> {
  const maxResults = normalizeLimit(input.maxResults, 10, 50);
  const listRes = await gmailRequest<{
    messages?: Array<{ id: string; threadId: string }>;
    nextPageToken?: string;
    resultSizeEstimate?: number;
  }>(
    "/messages",
    {
      query: {
        q: input.query?.trim() || undefined,
        maxResults,
        pageToken: input.pageToken?.trim() || undefined,
        includeSpamTrash: input.includeSpamTrash ? "true" : undefined,
        labelIds: input.labelIds?.length ? input.labelIds.join(",") : undefined,
      },
    },
    options,
  );

  const refs = Array.isArray(listRes.messages) ? listRes.messages : [];
  const messages = await Promise.all(
    refs.map((ref) => getEmailSummaryById(ref.id, options)),
  );

  return {
    messages,
    nextPageToken: listRes.nextPageToken ?? null,
    resultSizeEstimate: listRes.resultSizeEstimate ?? messages.length,
  };
}

export async function getEmail(
  id: string,
  options: GmailClientOptions = {},
): Promise<EmailMessage> {
  const safeId = id.trim();
  if (!safeId) throw new GmailError("GMAIL_INVALID_REQUEST", "An email ID is required.");
  const raw = await gmailRequest<RawGmailMessage>(
    `/messages/${encodeURIComponent(safeId)}`,
    { query: { format: "full" } },
    options,
  );
  return parseEmailMessage(raw);
}

export async function getThread(
  threadId: string,
  options: GmailClientOptions = {},
): Promise<EmailThread> {
  const safeId = threadId.trim();
  if (!safeId) throw new GmailError("GMAIL_INVALID_REQUEST", "A thread ID is required.");
  const raw = await gmailRequest<{
    id: string;
    historyId?: string;
    messages?: RawGmailMessage[];
  }>(
    `/threads/${encodeURIComponent(safeId)}`,
    { query: { format: "full" } },
    options,
  );
  return {
    id: raw.id,
    historyId: raw.historyId ?? null,
    messages: (raw.messages ?? []).map((m) => parseEmailMessage(m)),
  };
}

export async function getUnreadEmails(
  maxResults = 15,
  pageToken?: string,
  options: GmailClientOptions = {},
): Promise<ListEmailsResult> {
  return listEmails({ query: "is:unread in:inbox", maxResults, pageToken }, options);
}

export async function getLatestEmails(
  maxResults = 10,
  options: GmailClientOptions = {},
): Promise<ListEmailsResult> {
  return listEmails({ query: "in:inbox", maxResults }, options);
}

export async function getUnreadCount(options: GmailClientOptions = {}): Promise<number> {
  const res = await gmailRequest<{ messagesUnread?: number }>(
    "/labels/UNREAD",
    {},
    options,
  ).catch(() => ({ messagesUnread: undefined }));
  if (typeof res.messagesUnread === "number") return res.messagesUnread;

  const list = await gmailRequest<{ resultSizeEstimate?: number }>(
    "/messages",
    { query: { q: "is:unread in:inbox", maxResults: 1 } },
    options,
  );
  return list.resultSizeEstimate ?? 0;
}

/* ------------------------------------------------------------------ *
 * Search Helpers (full Gmail search operator support)
 * ------------------------------------------------------------------ */

export async function searchEmails(
  query: string,
  maxResults = 15,
  pageToken?: string,
  options: GmailClientOptions = {},
): Promise<ListEmailsResult> {
  const q = query.trim();
  if (!q) throw new GmailError("GMAIL_INVALID_REQUEST", "A search query is required.");
  return listEmails({ query: q, maxResults, pageToken }, options);
}

export async function searchBySender(
  sender: string,
  maxResults = 15,
  options: GmailClientOptions = {},
): Promise<ListEmailsResult> {
  const s = sender.trim();
  if (!s) throw new GmailError("GMAIL_INVALID_REQUEST", "A sender name or email is required.");
  return listEmails({ query: `from:${quoteGmailSearchValue(s)}`, maxResults }, options);
}

export async function searchBySubject(
  subject: string,
  maxResults = 15,
  options: GmailClientOptions = {},
): Promise<ListEmailsResult> {
  const s = subject.trim();
  if (!s) throw new GmailError("GMAIL_INVALID_REQUEST", "A subject term is required.");
  return listEmails({ query: `subject:${quoteGmailSearchValue(s)}`, maxResults }, options);
}

export async function searchByDate(
  input: { after?: string; before?: string; query?: string; maxResults?: number },
  options: GmailClientOptions = {},
): Promise<ListEmailsResult> {
  const parts: string[] = [];
  if (input.after?.trim()) parts.push(`after:${input.after.trim()}`);
  if (input.before?.trim()) parts.push(`before:${input.before.trim()}`);
  if (input.query?.trim()) parts.push(input.query.trim());
  if (parts.length === 0) {
    throw new GmailError("GMAIL_INVALID_REQUEST", "Provide after and/or before dates (YYYY/MM/DD).");
  }
  return listEmails({ query: parts.join(" "), maxResults: input.maxResults ?? 15 }, options);
}

export async function searchByLabel(
  label: string,
  maxResults = 15,
  options: GmailClientOptions = {},
): Promise<ListEmailsResult> {
  const l = label.trim();
  if (!l) throw new GmailError("GMAIL_INVALID_REQUEST", "A label name is required.");
  return listEmails({ query: `label:${quoteGmailSearchValue(l)}`, maxResults }, options);
}

/* ------------------------------------------------------------------ *
 * Management (single & batch label modifications)
 * ------------------------------------------------------------------ */

async function modifyMessages(
  messageIds: string[],
  addLabelIds: string[],
  removeLabelIds: string[],
  options: GmailClientOptions = {},
): Promise<{ updated: number; messageIds: string[] }> {
  const ids = [...new Set(messageIds.map((id) => id.trim()).filter(Boolean))];
  if (ids.length === 0) {
    throw new GmailError("GMAIL_INVALID_REQUEST", "At least one message ID is required.");
  }

  if (ids.length === 1) {
    await gmailRequest(
      `/messages/${encodeURIComponent(ids[0])}/modify`,
      {
        method: "POST",
        body: { addLabelIds, removeLabelIds },
      },
      options,
    );
  } else {
    await gmailRequest(
      "/messages/batchModify",
      {
        method: "POST",
        body: { ids, addLabelIds, removeLabelIds },
      },
      options,
    );
  }

  return { updated: ids.length, messageIds: ids };
}

export async function markAsRead(messageIds: string[], options: GmailClientOptions = {}) {
  return modifyMessages(messageIds, [], ["UNREAD"], options);
}

export async function markAsUnread(messageIds: string[], options: GmailClientOptions = {}) {
  return modifyMessages(messageIds, ["UNREAD"], [], options);
}

export async function starEmail(messageIds: string[], options: GmailClientOptions = {}) {
  return modifyMessages(messageIds, ["STARRED"], [], options);
}

export async function unstarEmail(messageIds: string[], options: GmailClientOptions = {}) {
  return modifyMessages(messageIds, [], ["STARRED"], options);
}

export async function archiveEmail(messageIds: string[], options: GmailClientOptions = {}) {
  return modifyMessages(messageIds, [], ["INBOX"], options);
}

export async function addLabel(
  messageIds: string[],
  label: string,
  options: GmailClientOptions = {},
) {
  const labelId = await resolveLabelId(label, options);
  return modifyMessages(messageIds, [labelId], [], options);
}

export async function removeLabel(
  messageIds: string[],
  label: string,
  options: GmailClientOptions = {},
) {
  const labelId = await resolveLabelId(label, options);
  return modifyMessages(messageIds, [], [labelId], options);
}

/* ------------------------------------------------------------------ *
 * Draft Management
 * ------------------------------------------------------------------ */

interface RawDraft {
  id: string;
  message?: RawGmailMessage;
}

function parseDraft(raw: RawDraft): EmailDraft {
  const msg = raw.message ? parseEmailMessage(raw.message) : null;
  return {
    id: raw.id,
    messageId: raw.message?.id ?? null,
    threadId: raw.message?.threadId ?? null,
    to: msg?.to ?? "",
    cc: msg?.cc ?? "",
    bcc: msg?.bcc ?? "",
    subject: msg?.subject ?? "(No subject)",
    snippet: msg?.snippet ?? "",
    bodyText: msg?.bodyText ?? "",
    date: msg?.date ?? "",
  };
}

export async function getDrafts(
  maxResults = 15,
  options: GmailClientOptions = {},
): Promise<EmailDraft[]> {
  const listRes = await gmailRequest<{ drafts?: Array<{ id: string }> }>(
    "/drafts",
    { query: { maxResults: normalizeLimit(maxResults, 15, 50) } },
    options,
  );
  const refs = Array.isArray(listRes.drafts) ? listRes.drafts : [];
  const drafts = await Promise.all(
    refs.map((ref) =>
      gmailRequest<RawDraft>(
        `/drafts/${encodeURIComponent(ref.id)}`,
        { query: { format: "full" } },
        options,
      ),
    ),
  );
  return drafts.map(parseDraft);
}

export async function createDraft(
  input: {
    to: string;
    subject: string;
    body: string;
    cc?: string;
    bcc?: string;
    threadId?: string;
    inReplyTo?: string;
    references?: string;
  },
  options: GmailClientOptions = {},
): Promise<EmailDraft> {
  if (!hasValidRecipient(input.to)) {
    throw new GmailError("GMAIL_INVALID_REQUEST", "Provide a valid recipient email address.");
  }
  const raw = buildRawMimeMessage(input);
  const res = await gmailRequest<RawDraft>(
    "/drafts",
    {
      method: "POST",
      body: {
        message: {
          raw,
          ...(input.threadId ? { threadId: input.threadId } : {}),
        },
      },
    },
    options,
  );
  return {
    id: res.id,
    messageId: res.message?.id ?? null,
    threadId: res.message?.threadId ?? input.threadId ?? null,
    to: input.to,
    cc: input.cc ?? "",
    bcc: input.bcc ?? "",
    subject: input.subject,
    snippet: input.body.slice(0, 140),
    bodyText: input.body,
    date: new Date().toISOString(),
  };
}

export async function updateDraft(
  input: {
    draftId: string;
    to: string;
    subject: string;
    body: string;
    cc?: string;
    bcc?: string;
    threadId?: string;
  },
  options: GmailClientOptions = {},
): Promise<EmailDraft> {
  const draftId = input.draftId.trim();
  if (!draftId) throw new GmailError("GMAIL_INVALID_REQUEST", "A draft ID is required.");
  if (!hasValidRecipient(input.to)) {
    throw new GmailError("GMAIL_INVALID_REQUEST", "Provide a valid recipient email address.");
  }
  const raw = buildRawMimeMessage(input);
  const res = await gmailRequest<RawDraft>(
    `/drafts/${encodeURIComponent(draftId)}`,
    {
      method: "PUT",
      body: {
        id: draftId,
        message: {
          raw,
          ...(input.threadId ? { threadId: input.threadId } : {}),
        },
      },
    },
    options,
  );
  return {
    id: res.id || draftId,
    messageId: res.message?.id ?? null,
    threadId: res.message?.threadId ?? input.threadId ?? null,
    to: input.to,
    cc: input.cc ?? "",
    bcc: input.bcc ?? "",
    subject: input.subject,
    snippet: input.body.slice(0, 140),
    bodyText: input.body,
    date: new Date().toISOString(),
  };
}

export async function deleteDraft(
  draftId: string,
  options: GmailClientOptions = {},
): Promise<{ deleted: true; draftId: string }> {
  const safeId = draftId.trim();
  if (!safeId) throw new GmailError("GMAIL_INVALID_REQUEST", "A draft ID is required.");
  await gmailRequest(`/drafts/${encodeURIComponent(safeId)}`, { method: "DELETE" }, options);
  return { deleted: true, draftId: safeId };
}

/* ------------------------------------------------------------------ *
 * Sending (ONLY executed after explicit owner approval!)
 * ------------------------------------------------------------------ */

export async function sendEmail(
  input: {
    to: string;
    subject: string;
    body: string;
    cc?: string;
    bcc?: string;
    threadId?: string;
    inReplyTo?: string;
    references?: string;
  },
  options: GmailClientOptions = {},
): Promise<{ id: string; threadId: string; labelIds: string[] }> {
  if (!hasValidRecipient(input.to)) {
    throw new GmailError("GMAIL_INVALID_REQUEST", "Provide a valid recipient email address.");
  }
  if (!input.subject.trim()) {
    throw new GmailError("GMAIL_INVALID_REQUEST", "A subject is required.");
  }
  const raw = buildRawMimeMessage(input);
  const res = await gmailRequest<{ id: string; threadId: string; labelIds?: string[] }>(
    "/messages/send",
    {
      method: "POST",
      body: {
        raw,
        ...(input.threadId ? { threadId: input.threadId } : {}),
      },
    },
    options,
  );
  return {
    id: res.id,
    threadId: res.threadId,
    labelIds: Array.isArray(res.labelIds) ? res.labelIds : [],
  };
}

export async function replyToEmail(
  input: {
    messageId: string;
    body: string;
    cc?: string;
    bcc?: string;
    replyAll?: boolean;
  },
  options: GmailClientOptions = {},
): Promise<{ id: string; threadId: string; to: string; subject: string }> {
  const original = await getEmail(input.messageId, options);
  const to = input.replyAll && original.to
    ? [original.from, original.to].filter(Boolean).join(", ")
    : original.from;
  const subject = /^re:/i.test(original.subject)
    ? original.subject
    : `Re: ${original.subject}`;
  const references = [original.referencesHeader, original.messageIdHeader]
    .filter(Boolean)
    .join(" ")
    .trim();

  const sent = await sendEmail(
    {
      to,
      cc: input.cc,
      bcc: input.bcc,
      subject,
      body: input.body,
      threadId: original.threadId,
      inReplyTo: original.messageIdHeader || undefined,
      references: references || undefined,
    },
    options,
  );

  return { id: sent.id, threadId: sent.threadId, to, subject };
}

export async function forwardEmail(
  input: {
    messageId: string;
    to: string;
    note?: string;
    cc?: string;
    bcc?: string;
  },
  options: GmailClientOptions = {},
): Promise<{ id: string; threadId: string; subject: string }> {
  const original = await getEmail(input.messageId, options);
  const subject = /^fwd:/i.test(original.subject)
    ? original.subject
    : `Fwd: ${original.subject}`;
  const forwardedBody = [
    input.note?.trim() ? `${input.note.trim()}\n` : "",
    "---------- Forwarded message ----------",
    `From: ${original.from}`,
    `Date: ${original.date}`,
    `Subject: ${original.subject}`,
    `To: ${original.to}`,
    "",
    original.bodyText,
  ]
    .filter((line) => line !== undefined)
    .join("\n");

  const sent = await sendEmail(
    {
      to: input.to,
      cc: input.cc,
      bcc: input.bcc,
      subject,
      body: forwardedBody,
    },
    options,
  );

  return { id: sent.id, threadId: sent.threadId, subject };
}
