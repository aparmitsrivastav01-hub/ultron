import {
  classifyToolRisk,
  describeToolCall,
  executeTool,
  TOOL_DEFINITIONS,
  TOOL_LABELS,
  TOOL_NAMES,
  TOOL_PHASES,
} from "./tools";
import { tinyFishConfigured } from "./tinyfish";
import {
  buildComputerApprovalPreview,
  classifyComputerToolRisk,
  computerBackendAvailable,
  COMPUTER_TOOL_DEFINITIONS,
  COMPUTER_TOOL_LABELS,
  describeComputerToolCall,
  executeComputerTool,
  isComputerTool,
} from "@/lib/computer/tools";
import { gmailConnected } from "@/lib/gmail/oauth";
import {
  buildGmailApprovalPreview,
  classifyGmailToolRisk,
  describeGmailToolCall,
  executeGmailTool,
  GMAIL_TOOL_DEFINITIONS,
  GMAIL_TOOL_LABELS,
  isGmailTool,
} from "@/lib/gmail/tools";
import {
  streamChatCompletion,
  type ChatMessage,
  type ChatToolCall,
  type ReasoningEffort,
} from "./router";
import type { ApprovalRequest, SourceRef, ToolActivity, ToolCall } from "./types";

/** Configurable cap on tool-enabled model rounds before a final wrap-up call. */
const DEFAULT_MAX_MODEL_ROUNDS = 10;
const MAX_IDENTICAL_TOOL_CALLS = 3;

export function readMaxModelRounds(): number {
  const raw = Number(process.env.ULTRON_MAX_MODEL_ROUNDS ?? "");
  if (!Number.isFinite(raw) || raw < 1) return DEFAULT_MAX_MODEL_ROUNDS;
  return Math.min(20, Math.floor(raw));
}

export interface PendingApproval {
  request: ApprovalRequest;
  /** Everything said so far, including the assistant's tool-call message. */
  history: ChatMessage[];
  /** The call waiting for consent, followed by any calls after it. */
  queue: ToolCall[];
  model: string;
  effort: ReasoningEffort | null;
}

export interface AgentHooks {
  onText: (delta: string) => void;
  onActivity: (activity: ToolActivity) => void;
  onSources: (sources: SourceRef[]) => void;
  /** The agent stopped and is waiting for the owner's decision. */
  onApproval: (pending: PendingApproval) => void;
}

export interface AgentResume {
  history: ChatMessage[];
  queue: ToolCall[];
  model: string;
  effort: ReasoningEffort | null;
  decision: "approve" | "decline";
}

export interface AgentRunInput {
  messages: ChatMessage[];
  model: string;
  effort: ReasoningEffort | null;
  hooks: AgentHooks;
  resume?: AgentResume;
}

export interface AgentResult {
  text: string;
  model: string;
  firstTokenAt: number | null;
  sources: SourceRef[];
  /** Set when the run stopped to ask for approval. */
  pending: PendingApproval | null;
}

function parseArguments(raw: string): Record<string, unknown> {
  if (!raw.trim()) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === "object" && parsed !== null
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function toWireCall(call: ToolCall): ChatToolCall {
  return {
    id: call.id,
    type: "function",
    function: { name: call.name, arguments: call.arguments },
  };
}

function phaseFor(name: string): ToolActivity["phase"] {
  if (isGmailTool(name)) return "gmail";
  if (isComputerTool(name)) return "computer";
  return TOOL_PHASES[name] ?? "other";
}

/**
 * Runs one request from start to finish: ask the model, carry out any tool it
 * asks for, feed the result back, and repeat until it answers in words.
 *
 * Tools that could change something on the internet are never run here on
 * their own. The loop stops, returns the pending call, and the owner decides.
 * Every step reports what actually happened, so nothing is claimed that a tool
 * did not confirm.
 */
export async function runAgent(input: AgentRunInput): Promise<AgentResult> {
  const messages: ChatMessage[] = input.resume
    ? [...input.resume.history]
    : [...input.messages];
  const queue: ToolCall[] = input.resume ? [...input.resume.queue] : [];

  let model = input.resume?.model ?? input.model;
  const effort = input.resume?.effort ?? input.effort;

  // The call the owner just answered: run it, or record that it was refused.
  let approvedId: string | null = null;
  let declinedId: string | null = null;
  if (input.resume) {
    const first = queue[0];
    if (first) {
      if (input.resume.decision === "approve") approvedId = first.id;
      else declinedId = first.id;
    }
  }

  const sources: SourceRef[] = [];
  const seenSources = new Set<string>();
  const callCounts = new Map<string, number>();
  const maxModelRounds = readMaxModelRounds();
  let text = "";
  let firstTokenAt: number | null = null;
  let modelRounds = 0;

  const addSources = (found: SourceRef[]) => {
    const fresh = found.filter((source) => {
      if (!source.url || seenSources.has(source.url)) return false;
      seenSources.add(source.url);
      return true;
    });
    if (fresh.length === 0) return;
    sources.push(...fresh);
    input.hooks.onSources(fresh);
  };

  const drainQueue = async (): Promise<PendingApproval | null> => {
    while (queue.length > 0) {
      const call = queue[0];
      const args = parseArguments(call.arguments);
      const label =
        (isGmailTool(call.name)
          ? GMAIL_TOOL_LABELS[call.name]
          : isComputerTool(call.name)
            ? COMPUTER_TOOL_LABELS[call.name]
            : TOOL_LABELS[call.name]) ??
        "Running a tool";
      const phase = phaseFor(call.name);

      if (declinedId === call.id) {
        queue.shift();
        declinedId = null;
        input.hooks.onActivity({
          phase,
          label,
          status: "failed",
          detail: "Declined — nothing was run",
        });
        messages.push({
          role: "tool",
          tool_call_id: call.id,
          content: JSON.stringify({
            status: "declined",
            message:
              "The owner declined this action, so nothing was run. Tell them plainly that it did not happen.",
          }),
        });
        continue;
      }

      let wasApproved = false;
      if (approvedId === call.id) {
        approvedId = null;
        wasApproved = true;
      } else {
        const assessment = isGmailTool(call.name)
          ? classifyGmailToolRisk(call.name, args)
          : isComputerTool(call.name)
            ? classifyComputerToolRisk(call.name, args)
            : classifyToolRisk(call.name, args);
        if (assessment.risk === "needs_confirmation") {
          const preview = isGmailTool(call.name)
            ? await buildGmailApprovalPreview(call.name, args)
            : isComputerTool(call.name)
              ? buildComputerApprovalPreview(call.name, args)
              : undefined;
          const pending: PendingApproval = {
            request: {
              id: crypto.randomUUID(),
              tool: call.name,
              label: label,
              url: typeof args.url === "string" ? args.url : null,
              goal: typeof args.goal === "string" ? args.goal : null,
              reason: assessment.reason,
              ...(preview ? { preview } : {}),
            },
            history: [...messages],
            queue: [...queue],
            model,
            effort,
          };
          input.hooks.onApproval(pending);
          return pending;
        }
      }

      queue.shift();
      const callFingerprint = `${call.name}:${JSON.stringify(args)}`;
      const seenCount = (callCounts.get(callFingerprint) ?? 0) + 1;
      callCounts.set(callFingerprint, seenCount);

      if (seenCount > MAX_IDENTICAL_TOOL_CALLS) {
        input.hooks.onActivity({
          phase,
          label,
          status: "failed",
          detail: "Stopped repeating identical tool call",
        });
        messages.push({
          role: "tool",
          tool_call_id: call.id,
          content: JSON.stringify({
            ok: false,
            action_status: "blocked",
            error: "LOOP_GUARD",
            message:
              "This exact tool call with the same arguments was already tried multiple times. Do not repeat it; move to a different step or report honestly what is blocking progress.",
          }),
        });
        continue;
      }

      input.hooks.onActivity({
        phase,
        label,
        status: "active",
        detail: isGmailTool(call.name)
          ? describeGmailToolCall(call.name, args)
          : isComputerTool(call.name)
            ? describeComputerToolCall(call.name, args)
            : describeToolCall(call.name, args),
      });

      const outcome = isGmailTool(call.name)
        ? await executeGmailTool(call.name, args)
        : isComputerTool(call.name)
          ? await executeComputerTool(call.name, args, { approved: wasApproved })
          : await executeTool(call.name, args);

      input.hooks.onActivity({
        phase,
        label,
        status: outcome.ok ? "done" : "failed",
        detail: outcome.detail,
      });
      if (outcome.sources.length > 0) addSources(outcome.sources);

      messages.push({
        role: "tool",
        tool_call_id: call.id,
        content: outcome.content,
      });
    }
    return null;
  };

  let hitRoundLimit = false;
  for (;;) {
    if (queue.length > 0) {
      const pending = await drainQueue();
      if (pending) {
        return { text, model, firstTokenAt, sources, pending };
      }
      continue;
    }

    if (modelRounds >= maxModelRounds) {
      hitRoundLimit = true;
      break;
    }
    modelRounds += 1;

    const [hasGmail, hasComputer] = await Promise.all([
      gmailConnected(),
      computerBackendAvailable(),
    ]);
    const availableTools = [
      ...(tinyFishConfigured() ? TOOL_DEFINITIONS : []),
      ...(hasGmail ? GMAIL_TOOL_DEFINITIONS : []),
      ...(hasComputer ? COMPUTER_TOOL_DEFINITIONS : []),
    ];

    const chat = await streamChatCompletion({
      messages,
      model,
      reasoningEffort: effort,
      // Tools are only offered when the server can actually run them.
      tools: availableTools.length > 0 ? availableTools : undefined,
      toolChoice: "auto",
    });

    let roundText = "";
    // Keep the answer readable when the model spoke before using a tool.
    let needsBreak = text.length > 0 && !/\s$/.test(text);

    for await (const delta of chat.deltas) {
      if (needsBreak) {
        needsBreak = false;
        text += "\n\n";
        input.hooks.onText("\n\n");
      }
      roundText += delta;
      text += delta;
      if (firstTokenAt === null) firstTokenAt = chat.firstTokenAt();
      input.hooks.onText(delta);
    }

    model = chat.model();

    const calls = chat.toolCalls();
    if (calls.length === 0) break;

    messages.push({
      role: "assistant",
      content: roundText,
      tool_calls: calls.map(toWireCall),
    });
    queue.push(...calls);
  }

  // Reserve one final tool-disabled call so the model ALWAYS sees the last
  // tool result and gives an accurate summary instead of silently exiting.
  if (hitRoundLimit) {
    messages.push({
      role: "system",
      content:
        "You reached the step limit for this turn. Summarize accurately using only the actual tool results above: what completed, any file paths created or modified, what failed or was blocked, and what steps remain pending.",
    });

    const wrapUp = await streamChatCompletion({
      messages,
      model,
      reasoningEffort: effort,
      toolChoice: "none",
    });

    let needsBreak = text.length > 0 && !/\s$/.test(text);
    for await (const delta of wrapUp.deltas) {
      if (needsBreak) {
        needsBreak = false;
        text += "\n\n";
        input.hooks.onText("\n\n");
      }
      text += delta;
      if (firstTokenAt === null) firstTokenAt = wrapUp.firstTokenAt();
      input.hooks.onText(delta);
    }
    model = wrapUp.model();
  }

  return { text, model, firstTokenAt, sources, pending: null };
}

export { TOOL_NAMES };
