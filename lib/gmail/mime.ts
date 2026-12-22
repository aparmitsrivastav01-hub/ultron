import type { EmailAttachment, EmailMessage, EmailSummary } from "./types";

export function base64UrlEncode(input: string | Buffer): string {
  const buf = typeof input === "string" ? Buffer.from(input, "utf8") : input;
  return buf.toString("base64url");
}

export function base64UrlDecode(input: string): string {
  if (!input) return "";
  return Buffer.from(input, "base64url").toString("utf8");
}

/** Strips CR/LF to prevent email header injection. */
export function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim();
}

export interface RawGmailHeader {
  name?: string;
  value?: string;
}

export interface RawGmailPart {
  partId?: string;
  mimeType?: string;
  filename?: string;
  headers?: RawGmailHeader[];
  body?: { size?: number; data?: string; attachmentId?: string };
  parts?: RawGmailPart[];
}

export interface RawGmailMessage {
  id?: string;
  threadId?: string;
  labelIds?: string[];
  snippet?: string;
  payload?: RawGmailPart;
  internalDate?: string;
}

export function getHeader(
  headers: RawGmailHeader[] | undefined,
  name: string,
): string {
  if (!Array.isArray(headers)) return "";
  const lower = name.toLowerCase();
  const found = headers.find((h) => h.name?.toLowerCase() === lower);
  return typeof found?.value === "string" ? found.value : "";
}

function stripHtml(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<\/div>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function collectAttachments(part: RawGmailPart | undefined, out: EmailAttachment[]): void {
  if (!part) return;
  if (part.filename && part.filename.trim().length > 0) {
    out.push({
      filename: part.filename.trim(),
      mimeType: part.mimeType || "application/octet-stream",
      size: typeof part.body?.size === "number" ? part.body.size : 0,
      attachmentId:
        typeof part.body?.attachmentId === "string" ? part.body.attachmentId : null,
    });
  }
  if (Array.isArray(part.parts)) {
    for (const child of part.parts) collectAttachments(child, out);
  }
}

function extractBody(part: RawGmailPart | undefined): { plain: string; html: string } {
  if (!part) return { plain: "", html: "" };

  const mime = (part.mimeType || "").toLowerCase();
  if (mime === "text/plain" && part.body?.data && !part.filename) {
    return { plain: base64UrlDecode(part.body.data), html: "" };
  }
  if (mime === "text/html" && part.body?.data && !part.filename) {
    return { plain: "", html: base64UrlDecode(part.body.data) };
  }

  let plain = "";
  let html = "";
  if (Array.isArray(part.parts)) {
    for (const child of part.parts) {
      const extracted = extractBody(child);
      if (!plain && extracted.plain) plain = extracted.plain;
      if (!html && extracted.html) html = extracted.html;
    }
  }
  return { plain, html };
}

export function parseEmailSummary(raw: RawGmailMessage): EmailSummary {
  const headers = raw.payload?.headers;
  const labelIds = Array.isArray(raw.labelIds) ? raw.labelIds : [];
  const attachments: EmailAttachment[] = [];
  collectAttachments(raw.payload, attachments);

  return {
    id: raw.id || "",
    threadId: raw.threadId || "",
    from: getHeader(headers, "From"),
    to: getHeader(headers, "To"),
    cc: getHeader(headers, "Cc"),
    bcc: getHeader(headers, "Bcc"),
    subject: getHeader(headers, "Subject") || "(No subject)",
    date: getHeader(headers, "Date"),
    snippet: raw.snippet || "",
    labelIds,
    unread: labelIds.includes("UNREAD"),
    starred: labelIds.includes("STARRED"),
    important: labelIds.includes("IMPORTANT"),
    hasAttachments: attachments.length > 0,
  };
}

export function parseEmailMessage(raw: RawGmailMessage, maxBodyChars = 8000): EmailMessage {
  const summary = parseEmailSummary(raw);
  const headers = raw.payload?.headers;
  const { plain, html } = extractBody(raw.payload);
  const body = (plain || (html ? stripHtml(html) : summary.snippet)).trim();
  const attachments: EmailAttachment[] = [];
  collectAttachments(raw.payload, attachments);

  return {
    ...summary,
    bodyText: body.length > maxBodyChars ? `${body.slice(0, maxBodyChars)}…` : body,
    messageIdHeader: getHeader(headers, "Message-ID"),
    referencesHeader: getHeader(headers, "References"),
    inReplyToHeader: getHeader(headers, "In-Reply-To"),
    attachments,
  };
}

export interface ComposeEmailInput {
  to: string;
  subject: string;
  body: string;
  cc?: string;
  bcc?: string;
  inReplyTo?: string;
  references?: string;
}

/**
 * Encodes a safe RFC 2822 UTF-8 plain-text message as base64url for the Gmail
 * API `raw` field. Strips CR/LF from all headers to prevent header injection.
 */
export function buildRawMimeMessage(input: ComposeEmailInput): string {
  const lines: string[] = [];
  lines.push(`To: ${sanitizeHeaderValue(input.to)}`);
  if (input.cc?.trim()) lines.push(`Cc: ${sanitizeHeaderValue(input.cc)}`);
  if (input.bcc?.trim()) lines.push(`Bcc: ${sanitizeHeaderValue(input.bcc)}`);
  lines.push(`Subject: ${sanitizeHeaderValue(input.subject)}`);
  if (input.inReplyTo?.trim()) {
    lines.push(`In-Reply-To: ${sanitizeHeaderValue(input.inReplyTo)}`);
  }
  if (input.references?.trim()) {
    lines.push(`References: ${sanitizeHeaderValue(input.references)}`);
  }
  lines.push("MIME-Version: 1.0");
  lines.push('Content-Type: text/plain; charset="UTF-8"');
  lines.push("Content-Transfer-Encoding: 8bit");
  lines.push("");
  lines.push(input.body.replace(/\r?\n/g, "\r\n"));

  return base64UrlEncode(lines.join("\r\n"));
}

/** Validates basic email recipient syntax without being overly restrictive. */
export function hasValidRecipient(value: string): boolean {
  const parts = value
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return false;
  const emailRe = /^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/;
  return parts.every((part) => {
    const bracket = part.match(/<([^<>]+)>/);
    const addr = (bracket ? bracket[1] : part).trim();
    return emailRe.test(addr);
  });
}

/** Escapes quotes and backslashes for safe Gmail search operator values. */
export function quoteGmailSearchValue(value: string): string {
  const cleaned = value.replace(/[\r\n]+/g, " ").replace(/"/g, '\\"').trim();
  return cleaned.includes(" ") ? `"${cleaned}"` : cleaned;
}
