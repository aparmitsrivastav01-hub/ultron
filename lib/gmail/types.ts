export const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.modify";

export type GmailErrorCode =
  | "GMAIL_NOT_CONFIGURED"
  | "GMAIL_NOT_CONNECTED"
  | "GMAIL_OAUTH_FAILED"
  | "GMAIL_OAUTH_STATE_MISMATCH"
  | "GMAIL_OAUTH_CANCELLED"
  | "GMAIL_AUTH_FAILED"
  | "GMAIL_RATE_LIMITED"
  | "GMAIL_NOT_FOUND"
  | "GMAIL_INVALID_REQUEST"
  | "GMAIL_TIMEOUT"
  | "GMAIL_UNREACHABLE"
  | "GMAIL_UPSTREAM"
  | "GMAIL_STORAGE_UNAVAILABLE";

export class GmailError extends Error {
  readonly code: GmailErrorCode;
  readonly status?: number;

  constructor(code: GmailErrorCode, message: string, status?: number) {
    super(message);
    this.name = "GmailError";
    this.code = code;
    this.status = status;
  }
}

export interface GmailTokenRecord {
  refreshToken: string;
  accessToken?: string;
  expiresAt?: number;
  scope: string;
  email: string | null;
  connectedAt: number;
}

export interface GmailStatus {
  configured: boolean;
  connected: boolean;
  email: string | null;
  scope: string;
  reason:
    | "ready"
    | "missing_oauth_client"
    | "not_connected"
    | "storage_unavailable";
  setupHint?: string;
}

export interface EmailAttachment {
  filename: string;
  mimeType: string;
  size: number;
  attachmentId: string | null;
}

export interface EmailSummary {
  id: string;
  threadId: string;
  from: string;
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  date: string;
  snippet: string;
  labelIds: string[];
  unread: boolean;
  starred: boolean;
  important: boolean;
  hasAttachments: boolean;
}

export interface EmailMessage extends EmailSummary {
  bodyText: string;
  messageIdHeader: string;
  referencesHeader: string;
  inReplyToHeader: string;
  attachments: EmailAttachment[];
}

export interface EmailThread {
  id: string;
  historyId: string | null;
  messages: EmailMessage[];
}

export interface EmailDraft {
  id: string;
  messageId: string | null;
  threadId: string | null;
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  snippet: string;
  bodyText: string;
  date: string;
}

export interface EmailBriefingItem {
  id: string;
  threadId: string;
  sender: string;
  subject: string;
  receivedDate: string;
  priority: "high" | "medium" | "low";
  category:
    | "important"
    | "internship"
    | "meeting"
    | "reply_needed"
    | "newsletter"
    | "general";
  shortSummary: string;
  suggestedNextAction: string;
  requiresReply: boolean;
}

export interface EmailBriefing {
  generatedAt: number;
  unreadCount: number;
  overview: string;
  items: EmailBriefingItem[];
  model: string;
}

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
