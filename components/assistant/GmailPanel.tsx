"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Archive,
  FileText,
  LoaderCircle,
  LogOut,
  Mail,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  Star,
  Trash2,
  X,
} from "lucide-react";

import type {
  EmailBriefing,
  EmailDraft,
  EmailMessage,
  EmailSummary,
  GmailStatus,
} from "@/lib/gmail/types";
import { appURL } from "@/lib/voice/url";

interface GmailPanelProps {
  onClose: () => void;
  onAskAssistant: (prompt: string) => void;
}

type ActiveTab = "inbox" | "drafts" | "briefing";

interface SendConfirmState {
  tool: "gmail_send_email" | "gmail_reply_to_email" | "gmail_archive_email" | "gmail_delete_draft";
  title: string;
  to?: string;
  cc?: string;
  bcc?: string;
  subject?: string;
  body?: string;
  count?: number;
  args: Record<string, unknown>;
}

/**
 * Minimal monochrome Gmail panel mounted as a slide-over inside the existing
 * ULTRON workspace. Preserves the black-and-white design and keeps all OAuth
 * tokens strictly server-side (zero localStorage token storage).
 */
export default function GmailPanel({ onClose, onAskAssistant }: GmailPanelProps) {
  const [status, setStatus] = useState<GmailStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [authFallbackUrl, setAuthFallbackUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [tab, setTab] = useState<ActiveTab>("inbox");
  const [unreadCount, setUnreadCount] = useState<number>(0);
  const [messages, setMessages] = useState<EmailSummary[]>([]);
  const [loadingInbox, setLoadingInbox] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [unreadOnly, setUnreadOnly] = useState(false);

  const [selectedMessage, setSelectedMessage] = useState<EmailMessage | null>(null);
  const [loadingMessage, setLoadingMessage] = useState(false);

  const [drafts, setDrafts] = useState<EmailDraft[]>([]);
  const [loadingDrafts, setLoadingDrafts] = useState(false);
  const [editingDraftId, setEditingDraftId] = useState<string | null>(null);
  const [composeTo, setComposeTo] = useState("");
  const [composeCc, setComposeCc] = useState("");
  const [composeBcc, setComposeBcc] = useState("");
  const [composeSubject, setComposeSubject] = useState("");
  const [composeBody, setComposeBody] = useState("");

  const [briefing, setBriefing] = useState<EmailBriefing | null>(null);
  const [loadingBriefing, setLoadingBriefing] = useState(false);
  const [briefingCategory, setBriefingCategory] = useState<string>("all");

  const [confirmAction, setConfirmAction] = useState<SendConfirmState | null>(null);
  const [acting, setActing] = useState(false);

  const loadStatus = useCallback(async () => {
    setLoadingStatus(true);
    try {
      const res = await fetch(appURL("/api/gmail/status"), { cache: "no-store" });
      const data = (await res.json()) as GmailStatus & {
        oauthPending?: boolean;
        oauthError?: string | null;
      };
      setStatus(data);
      if (data.connected) {
        setConnecting(false);
        setAuthFallbackUrl(null);
      }
      if (data.oauthError) setError(data.oauthError);
    } catch {
      setError("Could not reach the Gmail status endpoint.");
    } finally {
      setLoadingStatus(false);
    }
  }, []);

  const loadInbox = useCallback(
    async (queryOverride?: string, unreadOverride?: boolean) => {
      setLoadingInbox(true);
      setError(null);
      try {
        const params = new URLSearchParams();
        const q = (queryOverride ?? searchQuery).trim();
        const u = unreadOverride ?? unreadOnly;
        if (q) params.set("q", q);
        if (u) params.set("unreadOnly", "true");
        params.set("limit", "20");

        const res = await fetch(appURL(`/api/gmail/inbox?${params.toString()}`), {
          cache: "no-store",
        });
        const data = (await res.json().catch(() => null)) as
          | { messages?: EmailSummary[]; unreadCount?: number; message?: string }
          | null;
        if (!res.ok) throw new Error(data?.message || "Could not load inbox.");
        setMessages(data?.messages ?? []);
        setUnreadCount(data?.unreadCount ?? 0);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not load inbox.");
      } finally {
        setLoadingInbox(false);
      }
    },
    [searchQuery, unreadOnly],
  );

  const loadDrafts = useCallback(async () => {
    setLoadingDrafts(true);
    setError(null);
    try {
      const res = await fetch(appURL("/api/gmail/drafts"), { cache: "no-store" });
      const data = (await res.json().catch(() => null)) as
        | { drafts?: EmailDraft[]; message?: string }
        | null;
      if (!res.ok) throw new Error(data?.message || "Could not load drafts.");
      setDrafts(data?.drafts ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load drafts.");
    } finally {
      setLoadingDrafts(false);
    }
  }, []);

  const loadBriefing = useCallback(async () => {
    setLoadingBriefing(true);
    setError(null);
    try {
      const res = await fetch(appURL("/api/gmail/briefing"), { method: "POST" });
      const data = (await res.json().catch(() => null)) as
        | (EmailBriefing & { message?: string })
        | null;
      if (!res.ok || !data?.overview) {
        throw new Error(data?.message || "Could not generate inbox briefing.");
      }
      setBriefing(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not generate briefing.");
    } finally {
      setLoadingBriefing(false);
    }
  }, []);

  const openMessage = useCallback(async (id: string) => {
    setLoadingMessage(true);
    setError(null);
    try {
      const res = await fetch(appURL(`/api/gmail/messages/${encodeURIComponent(id)}`), {
        cache: "no-store",
      });
      const data = (await res.json().catch(() => null)) as
        | { message?: EmailMessage | string }
        | null;
      if (!res.ok || !data || typeof data.message !== "object") {
        throw new Error(
          typeof data?.message === "string" ? data.message : "Could not open email.",
        );
      }
      setSelectedMessage(data.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not open email.");
    } finally {
      setLoadingMessage(false);
    }
  }, []);

  useEffect(() => {
    queueMicrotask(() => {
      void loadStatus();
    });
  }, [loadStatus]);

  useEffect(() => {
    if (!status?.connected) return;
    queueMicrotask(() => {
      if (tab === "inbox") void loadInbox();
      if (tab === "drafts") void loadDrafts();
    });
  }, [status?.connected, tab, loadInbox, loadDrafts]);

  useEffect(() => {
    if (!connecting) return;
    const timer = window.setInterval(() => {
      void loadStatus();
    }, 2500);
    return () => window.clearInterval(timer);
  }, [connecting, loadStatus]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const handleConnect = async () => {
    setConnecting(true);
    setError(null);
    setAuthFallbackUrl(null);
    try {
      const res = await fetch(appURL("/api/gmail/connect"), { method: "POST" });
      const data = (await res.json().catch(() => null)) as
        | { authUrl?: string; message?: string }
        | null;
      if (!res.ok) {
        setConnecting(false);
        throw new Error(data?.message || "Could not start Gmail sign-in.");
      }
      if (data?.authUrl) setAuthFallbackUrl(data.authUrl);
    } catch (err) {
      setConnecting(false);
      setError(err instanceof Error ? err.message : "Could not start Gmail sign-in.");
    }
  };

  const handleDisconnect = async () => {
    setActing(true);
    setError(null);
    try {
      await fetch(appURL("/api/gmail/disconnect"), { method: "POST" });
      setMessages([]);
      setDrafts([]);
      setSelectedMessage(null);
      setBriefing(null);
      await loadStatus();
    } catch {
      setError("Could not disconnect Gmail cleanly.");
    } finally {
      setActing(false);
    }
  };

  const handleSaveDraft = async () => {
    setActing(true);
    setError(null);
    try {
      const isEdit = Boolean(editingDraftId);
      const res = await fetch(appURL("/api/gmail/drafts"), {
        method: isEdit ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(isEdit ? { draftId: editingDraftId } : {}),
          to: composeTo,
          cc: composeCc || undefined,
          bcc: composeBcc || undefined,
          subject: composeSubject,
          body: composeBody,
        }),
      });
      const data = (await res.json().catch(() => null)) as { message?: string } | null;
      if (!res.ok) throw new Error(data?.message || "Could not save draft.");
      setEditingDraftId(null);
      setComposeTo("");
      setComposeCc("");
      setComposeBcc("");
      setComposeSubject("");
      setComposeBody("");
      await loadDrafts();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save draft.");
    } finally {
      setActing(false);
    }
  };

  const executeConfirmedAction = async () => {
    if (!confirmAction) return;
    setActing(true);
    setError(null);
    try {
      const res = await fetch(appURL("/api/gmail/actions"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tool: confirmAction.tool,
          args: confirmAction.args,
          approved: true,
        }),
      });
      const data = (await res.json().catch(() => null)) as
        | { ok?: boolean; detail?: string; result?: { message?: string } }
        | null;
      if (!res.ok || !data?.ok) {
        throw new Error(data?.result?.message || data?.detail || "Action failed.");
      }
      setConfirmAction(null);
      if (tab === "drafts") {
        setEditingDraftId(null);
        setComposeTo("");
        setComposeCc("");
        setComposeBcc("");
        setComposeSubject("");
        setComposeBody("");
        await loadDrafts();
      } else {
        setSelectedMessage(null);
        await loadInbox();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed.");
    } finally {
      setActing(false);
    }
  };

  const filteredBriefingItems =
    briefing?.items.filter(
      (item) => briefingCategory === "all" || item.category === briefingCategory,
    ) ?? [];

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/30 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Gmail"
      onClick={onClose}
    >
      <div
        className="flex h-dvh w-full max-w-[680px] flex-col border-l border-[#E5E5E2] bg-[#FFFFFF] text-[#0B0B0C] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-[#E5E5E2] px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <Mail className="h-4 w-4 shrink-0 text-[#0B0B0C]" aria-hidden="true" />
            <h2 className="truncate text-[0.9rem] font-semibold text-[#0B0B0C]">
              Gmail
            </h2>
            {status?.connected ? (
              <span className="truncate rounded-full border border-[#E5E5E2] bg-[#F7F7F5] px-2.5 py-0.5 text-[0.68rem] text-[#6C6C72]">
                {status.email ?? "Connected"}
              </span>
            ) : null}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {status?.connected ? (
              <button
                type="button"
                onClick={() => void handleDisconnect()}
                disabled={acting}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#E5E5E2] bg-[#F7F7F5] px-2.5 text-[0.74rem] text-[#2B2B2F] transition-colors hover:border-[#0B0B0C]/30 hover:text-[#0B0B0C]"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                Disconnect
              </button>
            ) : null}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Gmail panel"
              className="grid h-8 w-8 place-items-center rounded-lg text-[#6C6C72] transition-colors hover:bg-black/[0.05] hover:text-[#0B0B0C]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Body */}
        {loadingStatus ? (
          <div className="grid flex-1 place-items-center">
            <LoaderCircle className="h-5 w-5 animate-spin text-[#6C6C72]" aria-hidden="true" />
          </div>
        ) : !status?.connected ? (
          <div className="assistant-scroll flex flex-1 flex-col items-center justify-center overflow-y-auto px-6 py-10 text-center">
            <div className="grid h-12 w-12 place-items-center rounded-2xl border border-[#E5E5E2] bg-[#F7F7F5]">
              <Mail className="h-5 w-5 text-[#0B0B0C]" aria-hidden="true" />
            </div>
            <h3 className="mt-4 text-[1.05rem] font-semibold text-[#0B0B0C]">
              Connect Gmail
            </h3>
            <p className="mt-2 max-w-md text-[0.84rem] leading-relaxed text-[#6C6C72]">
              ULTRON uses Google OAuth 2.0 (PKCE) with the minimum{" "}
              <code className="rounded border border-[#E5E5E2] bg-[#F7F7F5] px-1 py-0.5 font-mono text-[0.76rem] text-[#0B0B0C]">
                gmail.modify
              </code>{" "}
              scope. Refresh tokens are stored in Windows Credential Manager — never in your browser.
            </p>

            {error ? (
              <p className="mt-4 max-w-md rounded-xl border border-[#0B0B0C]/25 bg-[#F7F7F5] px-4 py-2.5 text-[0.78rem] text-[#0B0B0C]">
                {error}
              </p>
            ) : null}

            {!status?.configured ? (
              <div className="mt-5 max-w-md rounded-xl border border-[#E5E5E2] bg-[#F7F7F5] p-4 text-left text-[0.78rem] leading-relaxed text-[#2B2B2F]">
                <p className="font-semibold text-[#0B0B0C]">Manual Google Cloud setup required</p>
                <ol className="mt-2 list-decimal space-y-1 pl-4 text-[#6C6C72]">
                  <li>Enable the Gmail API in Google Cloud Console.</li>
                  <li>Configure the OAuth consent screen and add your email as a test user.</li>
                  <li>Create an OAuth Client ID of type <strong>Desktop app</strong>.</li>
                  <li>
                    Add <code className="font-mono text-[#0B0B0C]">GOOGLE_OAUTH_CLIENT_ID</code> and{" "}
                    <code className="font-mono text-[#0B0B0C]">GOOGLE_OAUTH_CLIENT_SECRET</code> (or{" "}
                    <code className="font-mono text-[#0B0B0C]">GOOGLE_OAUTH_CLIENT_SECRET_PATH</code>) to{" "}
                    <code className="font-mono text-[#0B0B0C]">.env.local</code>, then restart the server.
                  </li>
                </ol>
                <p className="mt-2.5 text-[0.74rem] text-[#6C6C72]">
                  See <code className="font-mono text-[#0B0B0C]">GMAIL_SETUP.md</code> for full steps.
                </p>
              </div>
            ) : (
              <div className="mt-6 flex flex-col items-center gap-3">
                <button
                  type="button"
                  onClick={() => void handleConnect()}
                  disabled={connecting}
                  className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#0B0B0C] px-5 text-[0.82rem] font-medium text-white transition-colors hover:bg-[#2B2B2F] disabled:opacity-60"
                >
                  {connecting ? (
                    <>
                      <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                      Waiting for browser sign-in…
                    </>
                  ) : (
                    <>
                      <Mail className="h-4 w-4" aria-hidden="true" />
                      Connect Gmail
                    </>
                  )}
                </button>
                {authFallbackUrl ? (
                  <a
                    href={authFallbackUrl}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="text-[0.75rem] text-[#6C6C72] underline underline-offset-2 hover:text-[#0B0B0C]"
                  >
                    Browser didn&apos;t open? Click here to authorize
                  </a>
                ) : null}
              </div>
            )}
          </div>
        ) : (
          <>
            {/* Navigation tabs */}
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#E5E5E2] bg-[#F7F7F5]/60 px-5 py-2">
              <div className="flex items-center gap-1">
                {(
                  [
                    { id: "inbox", label: `Inbox (${unreadCount})` },
                    { id: "briefing", label: "AI Briefing" },
                    { id: "drafts", label: "Drafts" },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setTab(item.id);
                      setSelectedMessage(null);
                    }}
                    className={[
                      "h-8 rounded-lg px-3 text-[0.78rem] font-medium transition-colors",
                      tab === item.id
                        ? "bg-[#0B0B0C] text-white"
                        : "text-[#6C6C72] hover:bg-black/[0.05] hover:text-[#0B0B0C]",
                    ].join(" ")}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => {
                  if (tab === "inbox") void loadInbox();
                  if (tab === "drafts") void loadDrafts();
                  if (tab === "briefing") void loadBriefing();
                }}
                aria-label="Refresh Gmail"
                className="grid h-8 w-8 place-items-center rounded-lg text-[#6C6C72] transition-colors hover:bg-black/[0.05] hover:text-[#0B0B0C]"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${
                    loadingInbox || loadingDrafts || loadingBriefing ? "animate-spin" : ""
                  }`}
                  aria-hidden="true"
                />
              </button>
            </div>

            {error ? (
              <div className="mx-5 mt-3 rounded-lg border border-[#0B0B0C]/25 bg-[#F7F7F5] px-3 py-2 text-[0.76rem] text-[#0B0B0C]">
                {error}
              </div>
            ) : null}

            {/* Tab content */}
            <div className="assistant-scroll flex-1 overflow-y-auto px-5 py-4">
              {tab === "inbox" ? (
                selectedMessage ? (
                  <div className="space-y-4">
                    <button
                      type="button"
                      onClick={() => setSelectedMessage(null)}
                      className="text-[0.76rem] text-[#6C6C72] hover:text-[#0B0B0C]"
                    >
                      ← Back to inbox
                    </button>
                    <div className="rounded-xl border border-[#E5E5E2] bg-[#F7F7F5] p-4">
                      <h3 className="text-[0.98rem] font-semibold text-[#0B0B0C]">
                        {selectedMessage.subject}
                      </h3>
                      <dl className="mt-2 space-y-1 text-[0.76rem] text-[#6C6C72]">
                        <div><strong className="text-[#2B2B2F]">From:</strong> {selectedMessage.from}</div>
                        <div><strong className="text-[#2B2B2F]">To:</strong> {selectedMessage.to}</div>
                        {selectedMessage.cc ? <div><strong className="text-[#2B2B2F]">Cc:</strong> {selectedMessage.cc}</div> : null}
                        <div><strong className="text-[#2B2B2F]">Date:</strong> {selectedMessage.date}</div>
                      </dl>
                    </div>
                    <pre className="whitespace-pre-wrap break-words rounded-xl border border-[#E5E5E2] bg-[#FFFFFF] p-4 font-sans text-[0.86rem] leading-relaxed text-[#2B2B2F]">
                      {selectedMessage.bodyText}
                    </pre>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          onAskAssistant(`Draft a professional reply to email ID ${selectedMessage.id} from ${selectedMessage.from} about "${selectedMessage.subject}".`);
                          onClose();
                        }}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#0B0B0C] px-3 text-[0.76rem] font-medium text-white hover:bg-[#2B2B2F]"
                      >
                        <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                        Draft reply with ULTRON
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmAction({
                            tool: "gmail_archive_email",
                            title: "Archive email?",
                            count: 1,
                            subject: selectedMessage.subject,
                            args: { messageIds: [selectedMessage.id] },
                          })
                        }
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#E5E5E2] bg-[#F7F7F5] px-3 text-[0.76rem] text-[#2B2B2F] hover:border-[#0B0B0C]/30"
                      >
                        <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                        Archive
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void loadInbox(searchQuery, unreadOnly);
                      }}
                      className="flex gap-2"
                    >
                      <div className="relative flex-1">
                        <Search
                          className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[#6C6C72]"
                          aria-hidden="true"
                        />
                        <input
                          type="text"
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          placeholder="Search (e.g. from:akshansh subject:internship)"
                          className="h-9 w-full rounded-lg border border-[#E5E5E2] bg-[#F7F7F5] pl-8 pr-3 text-[0.8rem] text-[#0B0B0C] placeholder:text-[#6C6C72]/70 focus:border-[#0B0B0C]/35 focus:bg-[#FFFFFF] focus:outline-none"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const next = !unreadOnly;
                          setUnreadOnly(next);
                          void loadInbox(searchQuery, next);
                        }}
                        className={[
                          "h-9 rounded-lg border px-3 text-[0.76rem] font-medium transition-colors",
                          unreadOnly
                            ? "border-[#0B0B0C] bg-[#0B0B0C] text-white"
                            : "border-[#E5E5E2] bg-[#F7F7F5] text-[#2B2B2F] hover:border-[#0B0B0C]/30",
                        ].join(" ")}
                      >
                        Unread
                      </button>
                    </form>

                    {loadingInbox || loadingMessage ? (
                      <div className="grid place-items-center py-10">
                        <LoaderCircle className="h-5 w-5 animate-spin text-[#6C6C72]" aria-hidden="true" />
                      </div>
                    ) : messages.length === 0 ? (
                      <p className="py-10 text-center text-[0.82rem] text-[#6C6C72]">
                        No emails matched this view.
                      </p>
                    ) : (
                      <ul className="divide-y divide-[#E5E5E2] rounded-xl border border-[#E5E5E2]">
                        {messages.map((msg) => (
                          <li key={msg.id}>
                            <button
                              type="button"
                              onClick={() => void openMessage(msg.id)}
                              className="w-full px-4 py-3 text-left transition-colors hover:bg-[#F7F7F5]"
                            >
                              <div className="flex items-center justify-between gap-3">
                                <span
                                  className={[
                                    "truncate text-[0.82rem]",
                                    msg.unread ? "font-semibold text-[#0B0B0C]" : "text-[#2B2B2F]",
                                  ].join(" ")}
                                >
                                  {msg.from}
                                </span>
                                <span className="flex shrink-0 items-center gap-1.5 text-[0.68rem] text-[#6C6C72]">
                                  {msg.starred ? <Star className="h-3 w-3 fill-[#0B0B0C] text-[#0B0B0C]" aria-hidden="true" /> : null}
                                  {msg.date.split(" ").slice(0, 3).join(" ")}
                                </span>
                              </div>
                              <p
                                className={[
                                  "mt-0.5 truncate text-[0.8rem]",
                                  msg.unread ? "font-medium text-[#0B0B0C]" : "text-[#2B2B2F]",
                                ].join(" ")}
                              >
                                {msg.subject}
                              </p>
                              <p className="mt-0.5 truncate text-[0.74rem] text-[#6C6C72]">
                                {msg.snippet}
                              </p>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )
              ) : null}

              {tab === "briefing" ? (
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-[0.8rem] text-[#6C6C72]">
                      AI-powered priority ranking, internship/meeting detection, and suggested actions via Mayson Router.
                    </p>
                    <button
                      type="button"
                      onClick={() => void loadBriefing()}
                      disabled={loadingBriefing}
                      className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-[#0B0B0C] px-3 text-[0.76rem] font-medium text-white hover:bg-[#2B2B2F] disabled:opacity-50"
                    >
                      <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                      {briefing ? "Refresh briefing" : "Generate briefing"}
                    </button>
                  </div>

                  {loadingBriefing ? (
                    <div className="grid place-items-center py-10">
                      <LoaderCircle className="h-5 w-5 animate-spin text-[#6C6C72]" aria-hidden="true" />
                    </div>
                  ) : briefing ? (
                    <>
                      <div className="rounded-xl border border-[#E5E5E2] bg-[#F7F7F5] p-4">
                        <p className="text-[0.85rem] leading-relaxed text-[#0B0B0C]">
                          {briefing.overview}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {["all", "important", "internship", "meeting", "reply_needed", "newsletter"].map(
                          (cat) => (
                            <button
                              key={cat}
                              type="button"
                              onClick={() => setBriefingCategory(cat)}
                              className={[
                                "h-7 rounded-full border px-2.5 text-[0.7rem] capitalize transition-colors",
                                briefingCategory === cat
                                  ? "border-[#0B0B0C] bg-[#0B0B0C] text-white"
                                  : "border-[#E5E5E2] bg-[#F7F7F5] text-[#6C6C72] hover:text-[#0B0B0C]",
                              ].join(" ")}
                            >
                              {cat.replace("_", " ")}
                            </button>
                          ),
                        )}
                      </div>
                      <ul className="space-y-2.5">
                        {filteredBriefingItems.map((item) => (
                          <li
                            key={item.id}
                            className="rounded-xl border border-[#E5E5E2] bg-[#FFFFFF] p-3.5"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <p className="text-[0.82rem] font-semibold text-[#0B0B0C]">
                                {item.subject}
                              </p>
                              <span className="shrink-0 rounded-full border border-[#E5E5E2] bg-[#F7F7F5] px-2 py-0.5 text-[0.65rem] uppercase tracking-wider text-[#2B2B2F]">
                                {item.priority}
                              </span>
                            </div>
                            <p className="mt-0.5 text-[0.72rem] text-[#6C6C72]">
                              {item.sender} · {item.category.replace("_", " ")}
                            </p>
                            <p className="mt-2 text-[0.78rem] leading-relaxed text-[#2B2B2F]">
                              {item.shortSummary}
                            </p>
                            <p className="mt-1.5 text-[0.72rem] font-medium text-[#0B0B0C]">
                              Next: {item.suggestedNextAction}
                            </p>
                          </li>
                        ))}
                      </ul>
                    </>
                  ) : null}
                </div>
              ) : null}

              {tab === "drafts" ? (
                <div className="space-y-5">
                  {/* Compose / edit draft */}
                  <div className="space-y-2.5 rounded-xl border border-[#E5E5E2] bg-[#F7F7F5] p-4">
                    <p className="text-[0.72rem] font-semibold uppercase tracking-[0.14em] text-[#6C6C72]">
                      {editingDraftId ? "Edit draft" : "New draft"}
                    </p>
                    <input
                      type="text"
                      value={composeTo}
                      onChange={(e) => setComposeTo(e.target.value)}
                      placeholder="To"
                      className="h-9 w-full rounded-lg border border-[#E5E5E2] bg-[#FFFFFF] px-3 text-[0.8rem] text-[#0B0B0C] focus:border-[#0B0B0C]/35 focus:outline-none"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={composeCc}
                        onChange={(e) => setComposeCc(e.target.value)}
                        placeholder="Cc (optional)"
                        className="h-8 rounded-lg border border-[#E5E5E2] bg-[#FFFFFF] px-3 text-[0.76rem] text-[#0B0B0C] focus:border-[#0B0B0C]/35 focus:outline-none"
                      />
                      <input
                        type="text"
                        value={composeBcc}
                        onChange={(e) => setComposeBcc(e.target.value)}
                        placeholder="Bcc (optional)"
                        className="h-8 rounded-lg border border-[#E5E5E2] bg-[#FFFFFF] px-3 text-[0.76rem] text-[#0B0B0C] focus:border-[#0B0B0C]/35 focus:outline-none"
                      />
                    </div>
                    <input
                      type="text"
                      value={composeSubject}
                      onChange={(e) => setComposeSubject(e.target.value)}
                      placeholder="Subject"
                      className="h-9 w-full rounded-lg border border-[#E5E5E2] bg-[#FFFFFF] px-3 text-[0.8rem] text-[#0B0B0C] focus:border-[#0B0B0C]/35 focus:outline-none"
                    />
                    <textarea
                      value={composeBody}
                      onChange={(e) => setComposeBody(e.target.value)}
                      rows={4}
                      placeholder="Write your message…"
                      className="w-full resize-none rounded-lg border border-[#E5E5E2] bg-[#FFFFFF] p-3 text-[0.82rem] leading-relaxed text-[#0B0B0C] focus:border-[#0B0B0C]/35 focus:outline-none"
                    />
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => void handleSaveDraft()}
                        disabled={acting || !composeTo.trim() || !composeSubject.trim()}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#E5E5E2] bg-[#FFFFFF] px-3 text-[0.76rem] font-medium text-[#0B0B0C] hover:border-[#0B0B0C]/30 disabled:opacity-45"
                      >
                        <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                        {editingDraftId ? "Update draft" : "Save draft"}
                      </button>
                      <button
                        type="button"
                        disabled={!composeTo.trim() || !composeSubject.trim()}
                        onClick={() =>
                          setConfirmAction({
                            tool: "gmail_send_email",
                            title: "Confirm sending email",
                            to: composeTo,
                            cc: composeCc || undefined,
                            bcc: composeBcc || undefined,
                            subject: composeSubject,
                            body: composeBody,
                            args: {
                              to: composeTo,
                              cc: composeCc || undefined,
                              bcc: composeBcc || undefined,
                              subject: composeSubject,
                              body: composeBody,
                            },
                          })
                        }
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#0B0B0C] px-3 text-[0.76rem] font-medium text-white hover:bg-[#2B2B2F] disabled:opacity-45"
                      >
                        <Send className="h-3.5 w-3.5" aria-hidden="true" />
                        Review & send
                      </button>
                    </div>
                  </div>

                  {/* Saved drafts */}
                  {loadingDrafts ? (
                    <div className="grid place-items-center py-6">
                      <LoaderCircle className="h-5 w-5 animate-spin text-[#6C6C72]" aria-hidden="true" />
                    </div>
                  ) : drafts.length === 0 ? (
                    <p className="py-4 text-center text-[0.8rem] text-[#6C6C72]">
                      No saved drafts.
                    </p>
                  ) : (
                    <ul className="space-y-2">
                      {drafts.map((draft) => (
                        <li
                          key={draft.id}
                          className="flex items-start justify-between gap-3 rounded-xl border border-[#E5E5E2] bg-[#FFFFFF] p-3.5"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setEditingDraftId(draft.id);
                              setComposeTo(draft.to);
                              setComposeCc(draft.cc);
                              setComposeBcc(draft.bcc);
                              setComposeSubject(draft.subject);
                              setComposeBody(draft.bodyText);
                            }}
                            className="min-w-0 flex-1 text-left"
                          >
                            <p className="truncate text-[0.82rem] font-medium text-[#0B0B0C]">
                              {draft.subject}
                            </p>
                            <p className="mt-0.5 truncate text-[0.72rem] text-[#6C6C72]">
                              To: {draft.to || "(no recipient)"}
                            </p>
                            <p className="mt-1 truncate text-[0.74rem] text-[#6C6C72]">
                              {draft.snippet}
                            </p>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmAction({
                                tool: "gmail_delete_draft",
                                title: "Delete draft?",
                                subject: draft.subject,
                                args: { draftId: draft.id },
                              })
                            }
                            aria-label="Delete draft"
                            className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-[#6C6C72] hover:bg-black/[0.06] hover:text-[#0B0B0C]"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ) : null}
            </div>
          </>
        )}

        {/* Explicit send/archive/delete confirmation modal */}
        {confirmAction ? (
          <div className="absolute inset-0 z-10 grid place-items-center bg-black/30 p-4 backdrop-blur-[2px]">
            <div className="w-full max-w-md rounded-2xl border border-[#0B0B0C]/25 bg-[#FFFFFF] p-5 shadow-2xl">
              <h3 className="text-[0.95rem] font-semibold text-[#0B0B0C]">
                {confirmAction.title}
              </h3>
              <dl className="mt-3 space-y-1.5 rounded-xl border border-[#E5E5E2] bg-[#F7F7F5] p-3 text-[0.78rem]">
                {confirmAction.to ? <div><dt className="inline font-medium text-[#6C6C72]">To: </dt><dd className="inline text-[#0B0B0C]">{confirmAction.to}</dd></div> : null}
                {confirmAction.cc ? <div><dt className="inline font-medium text-[#6C6C72]">Cc: </dt><dd className="inline text-[#0B0B0C]">{confirmAction.cc}</dd></div> : null}
                {confirmAction.bcc ? <div><dt className="inline font-medium text-[#6C6C72]">Bcc: </dt><dd className="inline text-[#0B0B0C]">{confirmAction.bcc}</dd></div> : null}
                {confirmAction.subject ? <div><dt className="inline font-medium text-[#6C6C72]">Subject: </dt><dd className="inline text-[#0B0B0C]">{confirmAction.subject}</dd></div> : null}
                {confirmAction.count ? <div><dt className="inline font-medium text-[#6C6C72]">Messages: </dt><dd className="inline text-[#0B0B0C]">{confirmAction.count}</dd></div> : null}
              </dl>
              {confirmAction.body ? (
                <pre className="assistant-scroll mt-3 max-h-48 overflow-y-auto whitespace-pre-wrap break-words rounded-xl border border-[#E5E5E2] bg-[#FFFFFF] p-3 font-sans text-[0.82rem] leading-relaxed text-[#2B2B2F]">
                  {confirmAction.body}
                </pre>
              ) : null}
              <div className="mt-4 flex gap-2">
                <button
                  type="button"
                  disabled={acting}
                  onClick={() => void executeConfirmedAction()}
                  className="inline-flex h-9 items-center rounded-lg bg-[#0B0B0C] px-4 text-[0.8rem] font-medium text-white hover:bg-[#2B2B2F] disabled:opacity-50"
                >
                  {acting ? "Running…" : "Confirm"}
                </button>
                <button
                  type="button"
                  disabled={acting}
                  onClick={() => setConfirmAction(null)}
                  className="inline-flex h-9 items-center rounded-lg border border-[#E5E5E2] bg-[#F7F7F5] px-4 text-[0.8rem] font-medium text-[#2B2B2F] hover:border-[#0B0B0C]/30"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
