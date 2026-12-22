import { NextResponse } from "next/server";

import { runAgent } from "@/lib/assistant/agent";
import {
  formatTaskContextNote,
  parseMessages,
  parseTaskContext,
  SYSTEM_PROMPT,
} from "@/lib/assistant/prompt";
import {
  chooseModel,
  readRouterConfig,
  RouterError,
} from "@/lib/assistant/router";
import { tinyFishConfigured } from "@/lib/assistant/tinyfish";
import { TOOL_INSTRUCTIONS } from "@/lib/assistant/tools";
import {
  COMPUTER_OFFLINE_INSTRUCTION,
  COMPUTER_TOOL_INSTRUCTIONS,
  getComputerStatus,
} from "@/lib/computer/tools";
import { gmailConnected } from "@/lib/gmail/oauth";
import { GMAIL_TOOL_INSTRUCTIONS } from "@/lib/gmail/tools";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Reports whether model routing is configured, without revealing any secret. */
export async function GET() {
  const config = readRouterConfig();
  const [hasGmail, computer] = await Promise.all([
    gmailConnected(),
    getComputerStatus(),
  ]);

  return NextResponse.json(
    {
      configured: Boolean(config),
      model: config?.defaultModel ?? null,
      toolsConnected: tinyFishConfigured(),
      tools: [
        ...(tinyFishConfigured()
          ? ["tinyfish_search", "tinyfish_fetch", "tinyfish_web_automation"]
          : []),
        ...(computer.connected ? computer.tools : []),
      ],
      gmailConnected: hasGmail,
      computerConnected: computer.connected,
      computerWorkspace: computer.workspaceDir,
    },
    { status: 200 },
  );
}

/**
 * Non-streaming answer path, kept for callers that only want the finished
 * text. The assistant interface uses `/api/assistant/stream` instead, which
 * starts speaking the first sentence before the reply is complete.
 */
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { code: "INVALID_BODY", message: "The request could not be read." },
      { status: 400 },
    );
  }

  const messages = parseMessages(body);
  const last = messages[messages.length - 1];

  if (!last || last.role !== "user") {
    return NextResponse.json(
      {
        code: "INVALID_REQUEST",
        message: "Send at least one message from you for ULTRON to answer.",
      },
      { status: 400 },
    );
  }

  const config = readRouterConfig();
  if (!config) {
    return NextResponse.json(
      {
        code: "ROUTER_NOT_CONFIGURED",
        message: "The model router is not configured on this server yet.",
      },
      { status: 503 },
    );
  }

  try {
    const { model, effort } = chooseModel(config, messages);
    const contextNote = formatTaskContextNote(parseTaskContext(body));
    const [hasGmail, computer] = await Promise.all([
      gmailConnected(),
      getComputerStatus(),
    ]);
    const systemPrompt = [
      SYSTEM_PROMPT,
      ...(tinyFishConfigured() ? [TOOL_INSTRUCTIONS] : []),
      ...(hasGmail ? [GMAIL_TOOL_INSTRUCTIONS] : []),
      computer.connected ? COMPUTER_TOOL_INSTRUCTIONS : COMPUTER_OFFLINE_INSTRUCTION,
      ...(contextNote ? [contextNote] : []),
    ].join(" ");
    const result = await runAgent({
      messages: [
        {
          role: "system",
          content: systemPrompt,
        },
        ...messages,
      ],
      model,
      effort,
      hooks: {
        onText() {},
        onActivity() {},
        onSources() {},
        onApproval() {},
      },
    });

    // This path has no way to ask the owner, so it never runs a gated action.
    if (result.pending) {
      return NextResponse.json(
        {
          code: "APPROVAL_REQUIRED",
          message:
            "This request needs your approval first. Ask for it in the assistant interface.",
          request: result.pending.request,
        },
        { status: 409 },
      );
    }

    return NextResponse.json(
      {
        reply: result.text,
        model: result.model,
        sources: result.sources,
        toolsConnected: tinyFishConfigured(),
      },
      { status: 200 },
    );
  } catch (error) {
    if (error instanceof RouterError) {
      const status =
        error.code === "ROUTER_NOT_CONFIGURED"
          ? 503
          : error.code === "ROUTER_TIMEOUT"
            ? 504
            : error.code === "ROUTER_UPSTREAM"
              ? 502
              : 500;

      return NextResponse.json(
        { code: error.code, message: error.message },
        { status },
      );
    }

    return NextResponse.json(
      {
        code: "ASSISTANT_UNAVAILABLE",
        message: "ULTRON could not answer that request. Please try again.",
      },
      { status: 500 },
    );
  }
}
