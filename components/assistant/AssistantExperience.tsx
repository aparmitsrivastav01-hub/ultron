"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowDown,
  Globe,
  LoaderCircle,
  Search,
  Sparkles,
  X,
} from "lucide-react";

import {
  DEFAULT_SETTINGS,
  deriveConversationTitle,
  loadConversations,
  loadProjects,
  loadSettings,
  saveConversations,
  saveProjects,
  saveSettings,
  type AssistantProject,
  type AssistantSettings,
  type ConversationRecord,
  type SystemStatusSnapshot,
  type ThreadTurn,
} from "@/lib/assistant/history";
import {
  STATE_LABEL,
  type ApprovalRequest,
  type AssistantState,
  type NoticeItem,
  type ToolActivity,
} from "@/lib/assistant/types";
import {
  LatencyTrace,
  type LatencyMarkName,
  type LatencySnapshot,
} from "@/lib/voice/latency";
import { appURL } from "@/lib/voice/url";

import ApprovalCard from "./ApprovalCard";
import AssistantHeader from "./AssistantHeader";
import { SettingsModal, SystemStatusModal } from "./AssistantModals";
import AssistantSidebar from "./AssistantSidebar";
import ConversationThread from "./ConversationThread";
import CoreStage from "./CoreStage";
import GmailPanel from "./GmailPanel";
import ScreenObserverPanel from "./ScreenObserverPanel";
import LatencyReadout from "./LatencyReadout";
import VoiceInputPanel from "./VoiceInputPanel";
import Waveform from "./Waveform";
import { useSpeechInput, type VoiceConnectionStatus } from "./useSpeechInput";
import { useSpeechOutput } from "./useSpeechOutput";

let noticeSequence = 0;

function makeNotice(text: string): NoticeItem {
  noticeSequence += 1;
  return {
    id: `notice-${Date.now()}-${noticeSequence}`,
    text,
    tone: "warn",
    at: Date.now(),
  };
}

interface StreamEvent {
  event: string;
  data: unknown;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : null;
}

function parseStreamLine(line: string): StreamEvent | null {
  const trimmed = line.trim();
  if (!trimmed) return null;

  try {
    const parsed = JSON.parse(trimmed) as unknown;
    const record = asRecord(parsed);
    const event = typeof record?.event === "string" ? record.event : null;
    if (!event) return null;
    return { event, data: record?.data ?? null };
  } catch {
    return null;
  }
}

const STARTER_PROMPTS = [
  "Search the latest AI news today",
  "Explain how WebRTC handles low-latency audio",
  "Write a clean TypeScript debounce hook",
];

const STATE_DOT_CLASS: Record<AssistantState, string> = {
  idle: "bg-[#6C6C72]/60",
  listening: "bg-[#0B0B0C] animate-pulse",
  thinking: "bg-[#0B0B0C] animate-pulse",
  searching: "bg-[#2B2B2F] animate-pulse",
  reading: "bg-[#2B2B2F] animate-pulse",
  executing: "bg-[#0B0B0C] animate-pulse",
  speaking: "bg-[#0B0B0C] animate-pulse",
  error: "bg-[#0B0B0C]",
};

export default function AssistantExperience() {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const [gmailOpen, setGmailOpen] = useState(false);
  const [observerOpen, setObserverOpen] = useState(false);

  const [hydrated, setHydrated] = useState(false);
  const [conversations, setConversations] = useState<ConversationRecord[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [projects, setProjects] = useState<AssistantProject[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [settings, setSettings] = useState<AssistantSettings>(DEFAULT_SETTINGS);

  const [turns, setTurns] = useState<ThreadTurn[]>([]);
  const [draft, setDraft] = useState("");
  const [transcript, setTranscript] = useState("");
  const [notices, setNotices] = useState<NoticeItem[]>([]);
  const [sending, setSending] = useState(false);
  const [pendingApproval, setPendingApproval] = useState<ApprovalRequest | null>(null);
  const [latency, setLatency] = useState<LatencySnapshot | null>(null);
  const [systemReducedMotion, setSystemReducedMotion] = useState(false);
  const [audioLevel, setAudioLevel] = useState(0);
  const [activeToolPhase, setActiveToolPhase] = useState<
    "search" | "fetch" | "automation" | "gmail" | "computer" | "other" | null
  >(null);
  const [activeToolDetail, setActiveToolDetail] = useState<string | null>(null);
  const [hasError, setHasError] = useState(false);
  const [showJumpButton, setShowJumpButton] = useState(false);

  const [systemStatus, setSystemStatus] = useState<SystemStatusSnapshot>({
    checkedAt: 0,
    loading: false,
    router: null,
    tools: null,
    tts: null,
    error: null,
  });

  const traceRef = useRef<LatencyTrace | null>(null);
  const streamAbortRef = useRef<AbortController | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const pinnedToBottomRef = useRef(true);
  const activeConversationIdRef = useRef<string | null>(null);

  useEffect(() => {
    activeConversationIdRef.current = activeConversationId;
  }, [activeConversationId]);

  const mark = useCallback((name: LatencyMarkName) => {
    const trace = traceRef.current;
    if (!trace) return;
    trace.mark(name);
    setLatency(trace.snapshot());
  }, []);

  // Hydrate persisted client-side state safely after mount.
  useEffect(() => {
    queueMicrotask(() => {
      setConversations(loadConversations());
      setProjects(loadProjects());
      setSettings(loadSettings());
      setHydrated(true);
    });
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    saveConversations(conversations);
  }, [conversations, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    saveProjects(projects);
  }, [projects, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    saveSettings(settings);
  }, [settings, hydrated]);

  // Real system health check against existing read-only GET endpoints.
  const refreshSystemStatus = useCallback(async () => {
    setSystemStatus((prev) => ({ ...prev, loading: true, error: null }));
    try {
      const [assistantRes, ttsRes] = await Promise.all([
        fetch(appURL("/api/assistant/messages"), { cache: "no-store" }),
        fetch(appURL("/api/voice/synthesize"), { cache: "no-store" }),
      ]);

      const assistantData = asRecord(await assistantRes.json().catch(() => null));
      const ttsData = asRecord(await ttsRes.json().catch(() => null));

      setSystemStatus({
        checkedAt: Date.now(),
        loading: false,
        router: assistantData
          ? {
              configured: assistantData.configured === true,
              model:
                typeof assistantData.model === "string"
                  ? assistantData.model
                  : null,
            }
          : null,
        tools: assistantData
          ? {
              connected: assistantData.toolsConnected === true,
              list: Array.isArray(assistantData.tools)
                ? assistantData.tools.filter(
                    (entry): entry is string => typeof entry === "string",
                  )
                : [],
            }
          : null,
        tts: ttsData
          ? {
              configured: ttsData.configured === true,
              reason:
                typeof ttsData.reason === "string" ? ttsData.reason : null,
              model: typeof ttsData.model === "string" ? ttsData.model : null,
              format:
                typeof ttsData.format === "string" ? ttsData.format : null,
              voiceProfile:
                typeof ttsData.voiceProfile === "string"
                  ? ttsData.voiceProfile
                  : null,
              embeddingShape: Array.isArray(ttsData.embeddingShape)
                ? (ttsData.embeddingShape as number[])
                : null,
              embeddingDtype:
                typeof ttsData.embeddingDtype === "string"
                  ? ttsData.embeddingDtype
                  : null,
            }
          : null,
        error: null,
      });
    } catch {
      setSystemStatus((prev) => ({
        ...prev,
        checkedAt: Date.now(),
        loading: false,
        error: "Could not reach the local assistant endpoints.",
      }));
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void refreshSystemStatus();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [refreshSystemStatus]);

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setSystemReducedMotion(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  useEffect(
    () => () => {
      streamAbortRef.current?.abort();
      streamAbortRef.current = null;
    },
    [],
  );

  // Persist active conversation turns into conversation history.
  useEffect(() => {
    if (!hydrated || turns.length === 0) return;

    const currentId = activeConversationIdRef.current;
    const now = Date.now();
    const title = deriveConversationTitle(turns);

    if (!currentId) {
      const nextId = `conv-${now}`;
      activeConversationIdRef.current = nextId;
      queueMicrotask(() => {
        setActiveConversationId(nextId);
        setConversations((prev) => [
          {
            id: nextId,
            title,
            projectId: activeProjectId,
            createdAt: now,
            updatedAt: now,
            turns,
          },
          ...prev.filter((item) => item.id !== nextId),
        ]);
      });
      return;
    }

    queueMicrotask(() => {
      setConversations((prev) => {
        const exists = prev.some((item) => item.id === currentId);
        if (!exists) {
          return [
            {
              id: currentId,
              title,
              projectId: activeProjectId,
              createdAt: now,
              updatedAt: now,
              turns,
            },
            ...prev,
          ];
        }
        return prev.map((item) =>
          item.id === currentId
            ? { ...item, title, turns, updatedAt: now }
            : item,
        );
      });
    });
  }, [turns, hydrated, activeProjectId]);

  const handleTranscript = useCallback(
    (text: string) => {
      setHasError(false);
      setTranscript((previous) =>
        [previous.trim(), text.trim()].filter(Boolean).join(" "),
      );
      mark("first_partial_transcript");
    },
    [mark],
  );

  const handleVoiceStatus = useCallback(
    (status: VoiceConnectionStatus) => {
      if (status === "listening") {
        setHasError(false);
        if (!traceRef.current) {
          traceRef.current = new LatencyTrace();
          setLatency(traceRef.current.snapshot());
        }
      }
      if (status === "finalizing") mark("audio_received");
    },
    [mark],
  );

  const handleVoiceError = useCallback((message: string) => {
    setHasError(true);
    setNotices((previous) => [...previous, makeNotice(message)].slice(-3));
  }, []);

  const {
    supported: micSupported,
    listening,
    connecting,
    finalizing,
    start: startVoice,
    stop: stopVoice,
  } = useSpeechInput({
    onTranscript: handleTranscript,
    onError: handleVoiceError,
    onStatus: handleVoiceStatus,
    onAudioLevel: setAudioLevel,
  });

  const {
    status: speechStatus,
    activeTurnId: speakingTurnId,
    error: speechError,
    speak,
    beginStream,
    pushStreamAudio,
    endStream,
    resume,
    stop: stopSpeech,
  } = useSpeechOutput({
    onFirstPlayback: () => mark("first_audio_playback"),
  });

  // Surface TTS error as a subtle notice without setting state synchronously in an effect.
  const visibleNotices = useMemo(() => {
    if (!speechError) return notices;
    if (notices.some((item) => item.text === speechError)) return notices;
    return [...notices, { id: "speech-error", text: speechError, tone: "warn" as const, at: 0 }];
  }, [notices, speechError]);

  // Derive the single honest assistant state from actual live subsystem states.
  const assistantState: AssistantState = useMemo(() => {
    if (listening) return "listening";
    if (activeToolPhase === "search") return "searching";
    if (activeToolPhase === "fetch") return "reading";
    if (activeToolPhase === "automation" || activeToolPhase === "computer") return "executing";
    if (speechStatus === "speaking") return "speaking";
    if (sending || connecting || finalizing || speechStatus === "preparing") {
      return "thinking";
    }
    if (hasError || speechStatus === "error") return "error";
    return "idle";
  }, [
    listening,
    activeToolPhase,
    speechStatus,
    sending,
    connecting,
    finalizing,
    hasError,
  ]);

  const reducedMotion = systemReducedMotion || settings.reducedMotionOverride;

  // Smart auto-scroll management.
  const handleScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const isNearBottom = distanceFromBottom < 96;
    pinnedToBottomRef.current = isNearBottom;
    setShowJumpButton(!isNearBottom && turns.length > 0);
  }, [turns.length]);

  const scrollToBottom = useCallback((behavior: ScrollBehavior = "smooth") => {
    const el = scrollContainerRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior });
    pinnedToBottomRef.current = true;
    setShowJumpButton(false);
  }, []);

  useEffect(() => {
    if (!settings.autoScroll || !pinnedToBottomRef.current) return;
    scrollToBottom("auto");
  }, [turns, pendingApproval, settings.autoScroll, scrollToBottom]);

  const handleNewConversation = useCallback(() => {
    streamAbortRef.current?.abort();
    streamAbortRef.current = null;
    stopSpeech();
    setSending(false);
    setActiveToolPhase(null);
    setActiveToolDetail(null);
    setPendingApproval(null);
    setTurns([]);
    setDraft("");
    setTranscript("");
    setNotices([]);
    setLatency(null);
    setHasError(false);
    setShowJumpButton(false);
    setActiveConversationId(null);
    activeConversationIdRef.current = null;
    traceRef.current = null;
  }, [stopSpeech]);

  const handleSelectConversation = useCallback(
    (id: string) => {
      const target = conversations.find((item) => item.id === id);
      if (!target) return;
      streamAbortRef.current?.abort();
      streamAbortRef.current = null;
      stopSpeech();
      setSending(false);
      setActiveToolPhase(null);
      setActiveToolDetail(null);
      setPendingApproval(null);
      setNotices([]);
      setHasError(false);
      setLatency(null);
      setActiveConversationId(target.id);
      activeConversationIdRef.current = target.id;
      setTurns(target.turns);
      pinnedToBottomRef.current = true;
    },
    [conversations, stopSpeech],
  );

  const handleDeleteConversation = useCallback(
    (id: string) => {
      setConversations((prev) => prev.filter((item) => item.id !== id));
      if (activeConversationIdRef.current === id) {
        handleNewConversation();
      }
    },
    [handleNewConversation],
  );

  const handleCreateProject = useCallback((name: string) => {
    const project: AssistantProject = {
      id: `proj-${Date.now()}`,
      name,
      createdAt: Date.now(),
    };
    setProjects((prev) => [...prev, project]);
    setActiveProjectId(project.id);
  }, []);

  const handleDeleteProject = useCallback((id: string) => {
    setProjects((prev) => prev.filter((item) => item.id !== id));
    setConversations((prev) =>
      prev.map((item) =>
        item.projectId === id ? { ...item, projectId: null } : item,
      ),
    );
    setActiveProjectId((prev) => (prev === id ? null : prev));
  }, []);

  const handleClearHistory = useCallback(() => {
    setConversations([]);
    handleNewConversation();
  }, [handleNewConversation]);

  const handleToggleVoiceReplies = useCallback(() => {
    setSettings((prev) => {
      const next = !prev.voiceReplies;
      if (!next) stopSpeech();
      return { ...prev, voiceReplies: next };
    });
  }, [stopSpeech]);

  const submitRequest = useCallback(
    async (
      approval?: { id: string; decision: "approve" | "decline" },
      overrideText?: string,
    ) => {
      const text = (overrideText ?? (draft.trim() || transcript.trim())).trim();
      if (sending) return;
      if (!approval && !text) return;

      stopSpeech();
      setHasError(false);
      setActiveToolPhase(null);
      setActiveToolDetail(null);
      pinnedToBottomRef.current = true;

      const stamp = Date.now();
      let pendingId = `turn-${stamp}-a`;
      let history: Array<{ role: "user" | "assistant"; content: string }> = [];

      if (approval) {
        const waiting = [...turns]
          .reverse()
          .find((turn) => turn.role === "assistant" && turn.status === "pending");
        if (waiting) pendingId = waiting.id;

        setPendingApproval(null);
        setTurns((previous) =>
          previous.map((turn) =>
            turn.id === pendingId
              ? {
                  ...turn,
                  text: "",
                  status: "pending",
                  awaitingApproval: false,
                  activity:
                    approval.decision === "approve"
                      ? "Running the approved action"
                      : "Declining action",
                }
              : turn,
          ),
        );
      } else {
        const userTurn: ThreadTurn = {
          id: `turn-${stamp}-u`,
          role: "user",
          text,
          status: "done",
          at: stamp,
        };

        history = [...turns, userTurn]
          .filter((turn) => turn.status === "done" && turn.text.trim().length > 0)
          .slice(-10)
          .map((turn) => ({ role: turn.role, content: turn.text }));

        setTurns((previous) => [
          ...previous,
          userTurn,
          { id: pendingId, role: "assistant", text: "", status: "pending", at: stamp },
        ]);
      }

      if (!overrideText) setDraft("");
      setTranscript("");
      setNotices([]);
      setSending(true);

      traceRef.current = new LatencyTrace();
      mark("audio_received");
      mark("final_transcript");

      if (settings.voiceReplies) beginStream(pendingId);

      const controller = new AbortController();
      streamAbortRef.current = controller;

      let streamed = "";
      let finished = false;
      let failure: string | null = null;
      let approvalRequested = false;
      let replyModel: string | undefined;

      // Build compact, secret-free continuity summary from prior tool activities.
      const priorActivities = turns.flatMap((turn) => turn.activities ?? []);
      let activeApp: string | undefined;
      let workspace: string | undefined;
      const completedOps: string[] = [];
      const touchedPaths: string[] = [];
      let lastError: string | undefined;

      for (const act of priorActivities) {
        const detail = act.detail ?? "";
        if (act.status === "done") {
          if (act.label === "Finding VS Code workspace" && detail) {
            workspace = detail;
          } else if (
            (act.label === "Opening application" ||
              act.label === "Focusing window" ||
              act.label === "Checking active window") &&
            detail
          ) {
            activeApp = detail;
          } else if (act.label === "Creating workspace file" && detail) {
            const match = detail.match(/^Created\s+(.+?)\s+\(\d+\s+bytes\)$/);
            if (match?.[1] && !touchedPaths.includes(match[1])) {
              touchedPaths.push(match[1]);
            }
          }
          const summary = detail ? `${act.label}: ${detail}` : act.label;
          if (!completedOps.includes(summary)) completedOps.push(summary);
        } else if (act.status === "failed") {
          lastError = detail ? `${act.label}: ${detail}` : act.label;
        }
      }

      const lastPendingTurn = [...turns]
        .reverse()
        .find((turn) => turn.role === "user");
      const taskContext =
        activeApp || workspace || completedOps.length > 0 || touchedPaths.length > 0 || lastError
          ? {
              activeApp,
              workspace,
              completedOps: completedOps.slice(-8),
              touchedPaths: touchedPaths.slice(-10),
              pendingObjectives: lastPendingTurn?.text.slice(0, 200),
              lastError,
            }
          : undefined;

      try {
        const response = await fetch(appURL("/api/assistant/stream"), {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/x-ndjson",
          },
          body: JSON.stringify({
            messages: history,
            voice: settings.voiceReplies,
            ...(taskContext ? { taskContext } : {}),
            ...(approval ? { approval } : {}),
          }),
          signal: controller.signal,
        });

        if (!response.ok || !response.body) {
          const payload = asRecord(await response.json().catch(() => null));
          const message =
            typeof payload?.message === "string" ? payload.message : "";
          throw new Error(message || "ULTRON could not answer that request.");
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        const handleEvent = (parsed: StreamEvent) => {
          const data = asRecord(parsed.data);

          switch (parsed.event) {
            case "token": {
              const delta = typeof data?.text === "string" ? data.text : "";
              if (!delta) return;
              streamed += delta;
              setActiveToolPhase(null);
              setActiveToolDetail(null);
              mark("llm_first_token");
              setTurns((previous) =>
                previous.map((turn) =>
                  turn.id === pendingId
                    ? {
                        ...turn,
                        text: streamed,
                        status: "pending",
                        activity: undefined,
                      }
                    : turn,
                ),
              );
              return;
            }
            case "activity": {
              const label = typeof data?.label === "string" ? data.label : "";
              const phase =
                data?.phase === "search" ||
                data?.phase === "fetch" ||
                data?.phase === "automation" ||
                data?.phase === "gmail" ||
                data?.phase === "computer"
                  ? data.phase
                  : "other";
              const status =
                data?.status === "active" ||
                data?.status === "done" ||
                data?.status === "failed"
                  ? data.status
                  : "active";
              const detail =
                typeof data?.detail === "string" ? data.detail : undefined;
              if (!label) return;

              const activityObj: ToolActivity = { phase, label, status, detail };
              if (status === "active") {
                setActiveToolPhase(phase);
                setActiveToolDetail(detail ?? label);
              } else {
                setActiveToolPhase(null);
                setActiveToolDetail(null);
              }

              setTurns((previous) =>
                previous.map((turn) => {
                  if (turn.id !== pendingId) return turn;
                  const existing = turn.activities ?? [];
                  // Update matching active step when it transitions to done/failed.
                  let updated: ToolActivity[];
                  const matchIdx = [...existing]
                    .reverse()
                    .findIndex(
                      (item) =>
                        item.phase === phase &&
                        item.label === label &&
                        item.status === "active",
                    );
                  if (matchIdx !== -1 && status !== "active") {
                    const realIdx = existing.length - 1 - matchIdx;
                    updated = existing.map((item, idx) =>
                      idx === realIdx ? activityObj : item,
                    );
                  } else {
                    updated = [...existing, activityObj];
                  }
                  return {
                    ...turn,
                    activity: status === "active" ? label : undefined,
                    activities: updated,
                  };
                }),
              );
              return;
            }
            case "source": {
              const url = typeof data?.url === "string" ? data.url : "";
              if (!url) return;
              const title = typeof data?.title === "string" ? data.title : url;
              setTurns((previous) =>
                previous.map((turn) => {
                  if (turn.id !== pendingId) return turn;
                  const existing = turn.sources ?? [];
                  if (existing.some((source) => source.url === url)) return turn;
                  return { ...turn, sources: [...existing, { title, url }] };
                }),
              );
              return;
            }
            case "approval_required": {
              const id = typeof data?.id === "string" ? data.id : "";
              if (!id) return;
              approvalRequested = true;
              setActiveToolPhase(null);
              setActiveToolDetail(null);
              setPendingApproval({
                id,
                tool: typeof data?.tool === "string" ? data.tool : "",
                label: typeof data?.label === "string" ? data.label : "",
                url: typeof data?.url === "string" ? data.url : null,
                goal: typeof data?.goal === "string" ? data.goal : null,
                reason: typeof data?.reason === "string" ? data.reason : "",
                preview:
                  data?.preview && typeof data.preview === "object"
                    ? (data.preview as ApprovalRequest["preview"])
                    : undefined,
              });
              setTurns((previous) =>
                previous.map((turn) =>
                  turn.id === pendingId
                    ? {
                        ...turn,
                        status: "pending",
                        awaitingApproval: true,
                        activity: undefined,
                      }
                    : turn,
                ),
              );
              return;
            }
            case "sentence": {
              mark("first_complete_sentence");
              return;
            }
            case "mark": {
              const name = data?.name;
              if (name === "first_complete_sentence") mark("first_complete_sentence");
              if (name === "tts_request_started") mark("tts_request_started");
              return;
            }
            case "audio": {
              const index = typeof data?.index === "number" ? data.index : null;
              const base64 = typeof data?.base64 === "string" ? data.base64 : "";
              const mime = typeof data?.mime === "string" ? data.mime : "audio/wav";
              if (index === null || !base64) return;
              mark("first_audio_byte");
              pushStreamAudio({ index, mime, base64 });
              return;
            }
            case "done": {
              const finalText = typeof data?.text === "string" ? data.text : streamed;
              if (finalText.trim()) streamed = finalText;
              if (typeof data?.model === "string") replyModel = data.model;
              if (data?.awaitingApproval === true) approvalRequested = true;
              finished = true;
              return;
            }
            case "error": {
              const message =
                typeof data?.message === "string"
                  ? data.message
                  : "ULTRON could not answer that request.";
              if (data?.fatal === true) failure = message;
              else {
                setNotices((previous) => [...previous, makeNotice(message)].slice(-3));
              }
              return;
            }
            default:
              return;
          }
        };

        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");

          let newline = buffer.indexOf("\n");
          while (newline !== -1) {
            const line = buffer.slice(0, newline);
            buffer = buffer.slice(newline + 1);
            newline = buffer.indexOf("\n");

            const parsed = parseStreamLine(line);
            if (parsed) handleEvent(parsed);
          }
        }

        const trailing = parseStreamLine(buffer);
        if (trailing) handleEvent(trailing);

        if (settings.voiceReplies) endStream();

        if (failure) throw new Error(failure);
        if (!finished || (!streamed.trim() && !approvalRequested)) {
          throw new Error("ULTRON could not answer that request.");
        }

        const spoken = streamed.trim();
        if (!approvalRequested) {
          setTurns((previous) =>
            previous.map((turn) =>
              turn.id === pendingId
                ? {
                    ...turn,
                    text: spoken,
                    status: "done",
                    activity: undefined,
                    model: replyModel,
                  }
                : turn,
            ),
          );
        }
      } catch (error) {
        if (settings.voiceReplies) endStream();
        if (controller.signal.aborted) return;

        setHasError(true);
        const message =
          error instanceof Error && error.message
            ? error.message
            : "ULTRON could not answer that request.";

        setTurns((previous) =>
          previous.map((turn) =>
            turn.id === pendingId
              ? { ...turn, text: message, status: "failed", activity: undefined }
              : turn,
          ),
        );
        setNotices((previous) => [...previous, makeNotice(message)].slice(-3));
      } finally {
        if (streamAbortRef.current === controller) streamAbortRef.current = null;
        setSending(false);
        setActiveToolPhase(null);
        setActiveToolDetail(null);
      }
    },
    [
      beginStream,
      draft,
      endStream,
      mark,
      pushStreamAudio,
      sending,
      settings.voiceReplies,
      stopSpeech,
      transcript,
      turns,
    ],
  );

  // Desktop keyboard shortcuts (Ctrl/Cmd+K, Ctrl/Cmd+B, Ctrl/Cmd+Shift+M).
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const mod = event.metaKey || event.ctrlKey;
      if (!mod) return;

      if (event.key.toLowerCase() === "k") {
        event.preventDefault();
        handleNewConversation();
      } else if (event.key.toLowerCase() === "b") {
        event.preventDefault();
        if (window.innerWidth < 768) {
          setMobileSidebarOpen((prev) => !prev);
        } else {
          setSidebarOpen((prev) => !prev);
        }
      } else if (event.shiftKey && event.key.toLowerCase() === "m") {
        event.preventDefault();
        if (listening) void stopVoice();
        else if (micSupported && !connecting && !finalizing) {
          stopSpeech();
          setNotices([]);
          void startVoice();
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    connecting,
    finalizing,
    handleNewConversation,
    listening,
    micSupported,
    startVoice,
    stopSpeech,
    stopVoice,
  ]);

  const hudCommandSeqRef = useRef<number | null>(null);
  const hudStopSeqRef = useRef<number | null>(null);
  const prevSendingRef = useRef(false);

  // Publish live assistant state to the shared HUD state bus (zero duplicate services).
  useEffect(() => {
    const hudState = pendingApproval
      ? "approval_required"
      : hasError
        ? "error"
        : listening || connecting || finalizing
          ? "listening"
          : assistantState === "executing"
            ? "acting"
            : assistantState === "thinking" ||
                assistantState === "searching" ||
                assistantState === "reading"
              ? "thinking"
              : "idle";

    const currentTask = sending
      ? activeToolDetail || "Processing request"
      : pendingApproval
        ? `Awaiting approval: ${pendingApproval.label}`
        : null;
    const taskProgress = sending
      ? activeToolPhase
        ? 55
        : 25
      : pendingApproval
        ? 70
        : prevSendingRef.current && !sending && !hasError
          ? 100
          : 0;

    let notification: { id: string; kind: "completed" | "approval" | "error"; message: string } | undefined;
    if (pendingApproval) {
      notification = {
        id: `apr-${pendingApproval.id}`,
        kind: "approval",
        message: `Approval needed: ${pendingApproval.label}`,
      };
    } else if (prevSendingRef.current && !sending) {
      notification = hasError
        ? { id: `err-${Date.now()}`, kind: "error", message: "Task encountered an error." }
        : { id: `done-${Date.now()}`, kind: "completed", message: "Task completed." };
    }
    prevSendingRef.current = sending;

    void fetch(appURL("/api/hud/state"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        state: hudState,
        currentTask,
        taskProgress,
        muted: !settings.voiceReplies,
        listening,
        lastError: hasError ? (notices[0]?.text ?? "Assistant error") : null,
        ...(notification ? { notification } : {}),
      }),
    }).catch(() => undefined);
  }, [
    activeToolDetail,
    activeToolPhase,
    assistantState,
    connecting,
    finalizing,
    hasError,
    listening,
    notices,
    pendingApproval,
    sending,
    settings.voiceReplies,
  ]);

  // Listen for lightweight commands triggered from the floating HUD overlay.
  useEffect(() => {
    let active = true;
    const poll = async () => {
      try {
        const res = await fetch(appURL("/api/hud/state"), { cache: "no-store" });
        if (!res.ok || !active) return;
        const data = (await res.json()) as {
          commandSeq?: number;
          stopSeq?: number;
          lastCommand?: string | null;
        };
        if (typeof data.stopSeq === "number") {
          if (hudStopSeqRef.current === null) {
            hudStopSeqRef.current = data.stopSeq;
          } else if (data.stopSeq > hudStopSeqRef.current) {
            hudStopSeqRef.current = data.stopSeq;
            streamAbortRef.current?.abort();
            streamAbortRef.current = null;
            stopSpeech();
            if (listening) void stopVoice();
            setSending(false);
            setActiveToolPhase(null);
            setActiveToolDetail(null);
          }
        }
        if (typeof data.commandSeq === "number") {
          if (hudCommandSeqRef.current === null) {
            hudCommandSeqRef.current = data.commandSeq;
          } else if (data.commandSeq > hudCommandSeqRef.current) {
            hudCommandSeqRef.current = data.commandSeq;
            if (data.lastCommand === "toggle_mute") {
              handleToggleVoiceReplies();
            } else if (data.lastCommand === "toggle_voice") {
              if (listening) void stopVoice();
              else if (micSupported && !connecting && !finalizing) {
                stopSpeech();
                setNotices([]);
                void startVoice();
              }
            }
          }
        }
      } catch {
        // ignore transient poll failures
      }
    };

    const timer = window.setInterval(() => void poll(), 1500);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [
    connecting,
    finalizing,
    handleToggleVoiceReplies,
    listening,
    micSupported,
    startVoice,
    stopSpeech,
    stopVoice,
  ]);

  const activeConversation = conversations.find(
    (item) => item.id === activeConversationId,
  );
  const headerProject = projects.find(
    (item) => item.id === (activeConversation?.projectId ?? activeProjectId),
  );
  const headerTitle = activeConversation?.title ?? "New conversation";
  const isEmpty = turns.length === 0;

  const statusHealthy =
    systemStatus.router === null
      ? null
      : systemStatus.router.configured &&
        (systemStatus.tools?.connected ?? false);

  const activityLine = useMemo(() => {
    if (connecting) return "Connecting to Gnani Prisma…";
    if (finalizing) return "Finalizing speech segment…";
    if (listening) return "Listening — English, Hindi, or Hinglish";
    if (assistantState === "searching") {
      return activeToolDetail
        ? `Searching · ${activeToolDetail}`
        : "Searching the web via TinyFish";
    }
    if (assistantState === "reading") {
      return activeToolDetail
        ? `Reading · ${activeToolDetail}`
        : "Extracting webpage content";
    }
    if (assistantState === "executing") {
      return activeToolDetail
        ? `Interacting · ${activeToolDetail}`
        : "Running approved browser action";
    }
    if (speechStatus === "preparing") return "Preparing voice reply…";
    if (speechStatus === "speaking") return "Speaking response";
    if (sending) return "Processing request…";
    if (assistantState === "error") return "Action required — check message below";
    return "Ready for voice or text";
  }, [
    connecting,
    finalizing,
    listening,
    assistantState,
    activeToolDetail,
    speechStatus,
    sending,
  ]);

  const PhaseIcon =
    assistantState === "searching"
      ? Search
      : assistantState === "reading"
        ? Globe
        : assistantState === "thinking" || assistantState === "executing"
          ? LoaderCircle
          : assistantState === "error"
            ? AlertCircle
            : Sparkles;

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-[#FFFFFF] text-[#0B0B0C]">
      <AssistantSidebar
        open={sidebarOpen}
        mobileOpen={mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
        onToggleCollapse={() => setSidebarOpen((prev) => !prev)}
        conversations={conversations}
        activeConversationId={activeConversationId}
        onNewConversation={handleNewConversation}
        onSelectConversation={handleSelectConversation}
        onDeleteConversation={handleDeleteConversation}
        projects={projects}
        activeProjectId={activeProjectId}
        onSelectProject={setActiveProjectId}
        onCreateProject={handleCreateProject}
        onDeleteProject={handleDeleteProject}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenGmail={() => setGmailOpen(true)}
        onOpenObserver={() => setObserverOpen(true)}
        onOpenStatus={() => {
          setStatusOpen(true);
          void refreshSystemStatus();
        }}
        statusHealthy={statusHealthy}
      />

      {/* Main workspace column */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <AssistantHeader
          title={headerTitle}
          projectName={headerProject?.name ?? null}
          sidebarOpen={sidebarOpen}
          onToggleSidebar={() => {
            if (window.innerWidth < 768) {
              setMobileSidebarOpen((prev) => !prev);
            } else {
              setSidebarOpen((prev) => !prev);
            }
          }}
          modelLabel={systemStatus.router?.model ?? null}
          voiceReplies={settings.voiceReplies}
          onToggleVoiceReplies={handleToggleVoiceReplies}
        />

        {/* Scrollable central experience */}
        <div
          ref={scrollContainerRef}
          onScroll={handleScroll}
          className="assistant-scroll relative min-h-0 flex-1 overflow-y-auto"
        >
          {isEmpty ? (
            <div className="mx-auto flex h-full min-h-0 w-full max-w-[760px] flex-col items-center justify-center px-5 pb-10 pt-6 text-center">
              <CoreStage
                state={assistantState}
                reducedMotion={reducedMotion}
                audioLevel={audioLevel}
              />

              {/* Minimal live state + waveform beneath the core */}
              <div className="mt-2 flex flex-col items-center gap-3">
                <div
                  role="status"
                  aria-live="polite"
                  className={[
                    "inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-[0.74rem] font-medium transition-colors",
                    assistantState === "error"
                      ? "border-[#0B0B0C]/35 bg-[#F7F7F5] text-[#0B0B0C]"
                      : assistantState === "idle"
                        ? "border-[#E5E5E2] bg-[#F7F7F5] text-[#2B2B2F]"
                        : "border-[#0B0B0C]/25 bg-[#F7F7F5] text-[#0B0B0C]",
                  ].join(" ")}
                >
                  <span
                    aria-hidden="true"
                    className={`h-1.5 w-1.5 rounded-full ${STATE_DOT_CLASS[assistantState]}`}
                  />
                  <span>{STATE_LABEL[assistantState]}</span>
                </div>

                <Waveform
                  state={assistantState}
                  audioLevel={audioLevel}
                  bars={11}
                  size="md"
                />

                <p className="max-w-md text-[0.8rem] text-[#6C6C72]">
                  {activityLine}
                </p>
              </div>

              <h2 className="mt-7 text-[clamp(1.6rem,3vw,2.15rem)] font-medium tracking-[-0.03em] text-[#0B0B0C]">
                How can I help?
              </h2>
              <p className="mt-2 max-w-md text-[0.88rem] leading-relaxed text-[#6C6C72]">
                Speak naturally in English, Hindi or Hinglish, or type below. Web research and approved actions run in real time.
              </p>

              {/* Subtle starter actions */}
              <div className="mt-7 flex flex-wrap items-center justify-center gap-2">
                {STARTER_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => void submitRequest(undefined, prompt)}
                    className="rounded-xl border border-[#E5E5E2] bg-[#F7F7F5] px-3.5 py-2 text-[0.78rem] text-[#2B2B2F] transition-all hover:border-[#0B0B0C]/25 hover:bg-[#EFEFED] hover:text-[#0B0B0C]"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="mx-auto w-full max-w-[780px] px-4 pb-8 pt-4 sm:px-6">
              {/* Compact live core presence strip during conversation */}
              <div className="sticky top-0 z-10 mb-6 flex items-center justify-between gap-4 rounded-2xl border border-[#E5E5E2] bg-[#FFFFFF]/90 px-3.5 py-2 backdrop-blur-md">
                <div className="flex min-w-0 items-center gap-3">
                  <CoreStage
                    state={assistantState}
                    reducedMotion={reducedMotion}
                    audioLevel={audioLevel}
                    compact
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        aria-hidden="true"
                        className={`h-1.5 w-1.5 rounded-full ${STATE_DOT_CLASS[assistantState]}`}
                      />
                      <span className="text-[0.8rem] font-medium text-[#0B0B0C]">
                        {STATE_LABEL[assistantState]}
                      </span>
                    </div>
                    <p className="mt-0.5 flex items-center gap-1.5 truncate text-[0.73rem] text-[#6C6C72]">
                      <PhaseIcon
                        className={[
                          "h-3 w-3 shrink-0",
                          assistantState === "thinking" ||
                          assistantState === "executing"
                            ? "animate-spin text-[#0B0B0C]"
                            : assistantState === "searching" ||
                                assistantState === "reading" ||
                                assistantState === "error"
                              ? "text-[#0B0B0C]"
                              : "text-[#6C6C72]",
                        ].join(" ")}
                        aria-hidden="true"
                      />
                      <span className="truncate">{activityLine}</span>
                    </p>
                  </div>
                </div>

                <div className="hidden shrink-0 pr-1 sm:block">
                  <Waveform
                    state={assistantState}
                    audioLevel={audioLevel}
                    bars={9}
                    size="sm"
                  />
                </div>
              </div>

              {/* Conversation timeline */}
              <ConversationThread
                turns={turns}
                playbackTurnId={speakingTurnId}
                playbackStatus={speechStatus}
                onReplay={(turn) => speak(turn.text, turn.id)}
                onResume={resume}
                onStop={stopSpeech}
              />

              {pendingApproval ? (
                <ApprovalCard
                  request={pendingApproval}
                  busy={sending}
                  onDecide={(decision) =>
                    void submitRequest({ id: pendingApproval.id, decision })
                  }
                />
              ) : null}
            </div>
          )}

          {/* Jump to latest pill */}
          {showJumpButton ? (
            <div className="sticky bottom-3 flex justify-center pointer-events-none">
              <button
                type="button"
                onClick={() => scrollToBottom("smooth")}
                className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-[#E5E5E2] bg-[#FFFFFF] px-3 py-1.5 text-[0.74rem] font-medium text-[#0B0B0C] shadow-md transition-colors hover:border-[#0B0B0C]/30 hover:bg-[#F7F7F5]"
              >
                <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                Jump to latest
              </button>
            </div>
          ) : null}
        </div>

        {/* Docked bottom composer + notices */}
        <div className="shrink-0 bg-gradient-to-t from-[#FFFFFF] via-[#FFFFFF] to-[#FFFFFF]/0 px-4 pb-4 pt-2 sm:px-6 sm:pb-5">
          <div className="mx-auto w-full max-w-[780px]">
            {visibleNotices.length > 0 ? (
              <ul className="mb-2.5 space-y-1.5" aria-live="polite">
                {visibleNotices.map((notice) => (
                  <li
                    key={notice.id}
                    className="flex items-start justify-between gap-3 rounded-xl border border-[#0B0B0C]/25 bg-[#F7F7F5] px-3.5 py-2.5 text-[0.78rem] text-[#0B0B0C]"
                  >
                    <span className="flex items-start gap-2">
                      <AlertCircle
                        className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0B0B0C]"
                        aria-hidden="true"
                      />
                      <span>{notice.text}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setHasError(false);
                        setNotices((prev) =>
                          prev.filter((item) => item.id !== notice.id),
                        );
                      }}
                      aria-label="Dismiss error"
                      className="grid h-5 w-5 shrink-0 place-items-center rounded text-[#6C6C72] hover:bg-black/[0.05] hover:text-[#0B0B0C]"
                    >
                      <X className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}

            <LatencyReadout snapshot={latency} />

            <VoiceInputPanel
              draft={draft}
              onDraftChange={setDraft}
              onSubmit={() => void submitRequest()}
              sending={sending}
              micSupported={micSupported}
              listening={listening}
              connecting={connecting}
              finalizing={finalizing}
              transcript={transcript}
              audioLevel={audioLevel}
              assistantState={assistantState}
              voiceReplies={settings.voiceReplies}
              onToggleVoiceReplies={handleToggleVoiceReplies}
              onStartVoice={() => {
                stopSpeech();
                setHasError(false);
                setNotices([]);
                void startVoice();
              }}
              onStopVoice={() => void stopVoice()}
              onClearTranscript={() => {
                setTranscript("");
                setNotices([]);
              }}
            />

            <p className="mt-2.5 text-center text-[0.66rem] text-[#6C6C72]/75">
              Gnani Prisma v3.0 · Mayson Router · TinyFish Tools · Keys stay server-side
            </p>
          </div>
        </div>
      </div>

      {settingsOpen ? (
        <SettingsModal
          settings={settings}
          onChange={setSettings}
          conversationCount={conversations.length}
          onClearHistory={handleClearHistory}
          onClose={() => setSettingsOpen(false)}
        />
      ) : null}

      {statusOpen ? (
        <SystemStatusModal
          snapshot={systemStatus}
          micSupported={micSupported}
          onRefresh={() => void refreshSystemStatus()}
          onClose={() => setStatusOpen(false)}
        />
      ) : null}

      {gmailOpen ? (
        <GmailPanel
          onClose={() => setGmailOpen(false)}
          onAskAssistant={(prompt) => void submitRequest(undefined, prompt)}
        />
      ) : null}

      {observerOpen ? (
        <ScreenObserverPanel onClose={() => setObserverOpen(false)} />
      ) : null}
    </div>
  );
}
