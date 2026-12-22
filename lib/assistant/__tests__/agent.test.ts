import { afterEach, beforeEach, describe, expect, it } from "bun:test";

import { readMaxModelRounds, runAgent, type PendingApproval } from "../agent";
import { formatTaskContextNote, parseTaskContext } from "../prompt";
import type { ChatMessage } from "../router";
import type { ApprovalRequest, SourceRef, ToolActivity } from "../types";

const originalFetch = globalThis.fetch;
const originalRouterKey = process.env.MAYSON_ROUTER_API_KEY;
const originalRouterUrl = process.env.MAYSON_ROUTER_BASE_URL;
const originalTinyKey = process.env.TINYFISH_API_KEY;

interface RouterBody {
  model: string;
  messages: ChatMessage[];
  tools?: Array<{ function: { name: string } }>;
}

function sse(chunks: unknown[]): Response {
  const body =
    chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join("") +
    "data: [DONE]\n\n";
  return new Response(body, {
    status: 200,
    headers: { "Content-Type": "text/event-stream" },
  });
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function contentChunk(text: string, finish: string | null = null): unknown {
  return {
    choices: [{ index: 0, delta: { content: text }, finish_reason: finish }],
    model: "test/model",
  };
}

function toolChunk(
  index: number,
  id: string | null,
  name: string | null,
  args: string,
  finish: string | null = null,
): unknown {
  const fn: { name?: string; arguments: string } = { arguments: args };
  if (name) fn.name = name;

  return {
    choices: [
      {
        index: 0,
        delta: {
          tool_calls: [
            {
              index,
              ...(id ? { id } : {}),
              ...(name ? { type: "function" } : {}),
              function: fn,
            },
          ],
        },
        finish_reason: finish,
      },
    ],
    model: "test/model",
  };
}

function hooks() {
  const text: string[] = [];
  const activities: ToolActivity[] = [];
  const sources: SourceRef[] = [];
  const approvals: ApprovalRequest[] = [];

  return {
    collected: { text, activities, sources, approvals },
    hooks: {
      onText(delta: string) {
        text.push(delta);
      },
      onActivity(activity: ToolActivity) {
        activities.push(activity);
      },
      onSources(found: SourceRef[]) {
        sources.push(...found);
      },
      onApproval(request: PendingApproval) {
        approvals.push(request.request);
      },
    },
  };
}

beforeEach(() => {
  process.env.MAYSON_ROUTER_API_KEY = "router-test-key";
  process.env.MAYSON_ROUTER_BASE_URL = "https://router.test/v1";
  process.env.TINYFISH_API_KEY = "tinyfish-test-key";
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalRouterKey === undefined) delete process.env.MAYSON_ROUTER_API_KEY;
  else process.env.MAYSON_ROUTER_API_KEY = originalRouterKey;
  if (originalRouterUrl === undefined) delete process.env.MAYSON_ROUTER_BASE_URL;
  else process.env.MAYSON_ROUTER_BASE_URL = originalRouterUrl;
  if (originalTinyKey === undefined) delete process.env.TINYFISH_API_KEY;
  else process.env.TINYFISH_API_KEY = originalTinyKey;
});

describe("runAgent tool selection", () => {
  it("searches when the model asks for a search, then answers with the sources", async () => {
    const routerBodies: RouterBody[] = [];
    const searchCalls: string[] = [];

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;

      if (url.includes("/chat/completions")) {
        routerBodies.push(JSON.parse(String(init?.body ?? "{}")) as RouterBody);

        if (routerBodies.length === 1) {
          return sse([
            toolChunk(0, "call_1", "tinyfish_search", '{"query":'),
            toolChunk(0, null, null, '"latest ai news"}', "tool_calls"),
          ]);
        }
        return sse([contentChunk("The "), contentChunk("answer.", "stop")]);
      }

      if (url.includes("api.search.tinyfish.ai")) {
        searchCalls.push(url);
        return jsonResponse({
          query: "latest ai news",
          results: [
            {
              position: 1,
              title: "AI story",
              snippet: "A thing happened.",
              url: "https://news.example/ai",
            },
          ],
        });
      }

      throw new Error(`unexpected request: ${url}`);
    }) as typeof fetch;

    const { collected, hooks: agentHooks } = hooks();

    const result = await runAgent({
      messages: [
        { role: "system", content: "You are ULTRON." },
        { role: "user", content: "What happened in AI today?" },
      ],
      model: "test/model",
      effort: null,
      hooks: agentHooks,
    });

    expect(searchCalls).toHaveLength(1);
    expect(routerBodies).toHaveLength(2);

    // The first request offers all three tools.
    expect(routerBodies[0].tools?.map((tool) => tool.function.name)).toEqual([
      "tinyfish_search",
      "tinyfish_fetch",
      "tinyfish_web_automation",
    ]);

    // The second request carries the tool result back to the model.
    const toolMessage = routerBodies[1].messages.find((message) => message.role === "tool");
    expect(toolMessage?.tool_call_id).toBe("call_1");
    expect(toolMessage?.content).toContain("https://news.example/ai");

    expect(collected.activities.map((item) => item.label)).toContain("Searching the web");
    expect(collected.activities.some((item) => item.status === "done")).toBe(true);
    expect(collected.sources).toEqual([
      { title: "AI story", url: "https://news.example/ai" },
    ]);
    expect(result.text).toBe("The answer.");
    expect(result.pending).toBeNull();
    expect(collected.approvals).toHaveLength(0);
  });

  it("stops for approval before a browser agent changes a website", async () => {
    const routerBodies: RouterBody[] = [];
    let agentCalls = 0;

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;

      if (url.includes("/chat/completions")) {
        routerBodies.push(JSON.parse(String(init?.body ?? "{}")) as RouterBody);

        if (routerBodies.length === 1) {
          return sse([
            toolChunk(
              0,
              "call_9",
              "tinyfish_web_automation",
              '{"url":"https://shop.example/checkout","goal":"Buy the first item in the cart"}',
              "tool_calls",
            ),
          ]);
        }
        return sse([contentChunk("Done.", "stop")]);
      }

      if (url.includes("agent.tinyfish.ai")) {
        agentCalls += 1;
        return jsonResponse({ status: "COMPLETED", result: { ok: true } });
      }

      throw new Error(`unexpected request: ${url}`);
    }) as typeof fetch;

    const { collected, hooks: agentHooks } = hooks();

    const first = await runAgent({
      messages: [
        { role: "system", content: "You are ULTRON." },
        { role: "user", content: "Buy that thing for me" },
      ],
      model: "test/model",
      effort: null,
      hooks: agentHooks,
    });

    expect(agentCalls).toBe(0);
    expect(first.pending).not.toBeNull();
    expect(collected.approvals).toHaveLength(1);
    expect(collected.approvals[0].url).toBe("https://shop.example/checkout");
    expect(collected.approvals[0].reason).toContain("buy");

    // Nothing was sent to the model again while the decision is pending.
    expect(routerBodies).toHaveLength(1);

    const pending = first.pending as PendingApproval;

    const second = await runAgent({
      messages: [],
      model: "test/model",
      effort: null,
      hooks: hooks().hooks,
      resume: {
        history: pending.history,
        queue: pending.queue,
        model: pending.model,
        effort: pending.effort,
        decision: "approve",
      },
    });

    expect(agentCalls).toBe(1);
    expect(second.pending).toBeNull();
    expect(second.text).toContain("Done.");
  });

  it("runs nothing when the owner declines", async () => {
    const routerBodies: RouterBody[] = [];
    let agentCalls = 0;

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;

      if (url.includes("/chat/completions")) {
        routerBodies.push(JSON.parse(String(init?.body ?? "{}")) as RouterBody);

        if (routerBodies.length === 1) {
          return sse([
            toolChunk(
              0,
              "call_5",
              "tinyfish_web_automation",
              '{"url":"https://shop.example/cart","goal":"Delete every saved address"}',
              "tool_calls",
            ),
          ]);
        }
        return sse([contentChunk("Understood, I did nothing.", "stop")]);
      }

      if (url.includes("agent.tinyfish.ai")) {
        agentCalls += 1;
        return jsonResponse({ status: "COMPLETED", result: {} });
      }

      throw new Error(`unexpected request: ${url}`);
    }) as typeof fetch;

    const first = await runAgent({
      messages: [
        { role: "system", content: "You are ULTRON." },
        { role: "user", content: "Clear my addresses" },
      ],
      model: "test/model",
      effort: null,
      hooks: hooks().hooks,
    });

    const pending = first.pending as PendingApproval;
    expect(pending).not.toBeNull();

    const second = await runAgent({
      messages: [],
      model: "test/model",
      effort: null,
      hooks: hooks().hooks,
      resume: {
        history: pending.history,
        queue: pending.queue,
        model: pending.model,
        effort: pending.effort,
        decision: "decline",
      },
    });

    expect(agentCalls).toBe(0);
    expect(second.text).toContain("I did nothing");

    const toolMessage = routerBodies[1].messages.find((message) => message.role === "tool");
    expect(toolMessage?.content).toContain("declined");
  });

  it("defaults max model rounds to 10 and runs a final tool-disabled summary on limit", async () => {
    const prev = process.env.ULTRON_MAX_MODEL_ROUNDS;
    delete process.env.ULTRON_MAX_MODEL_ROUNDS;
    expect(readMaxModelRounds()).toBe(10);

    process.env.ULTRON_MAX_MODEL_ROUNDS = "2";
    const routerBodies: Array<RouterBody & { tool_choice?: string }> = [];

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.includes("/chat/completions")) {
        const parsed = JSON.parse(String(init?.body ?? "{}")) as RouterBody & {
          tool_choice?: string;
        };
        routerBodies.push(parsed);

        if (routerBodies.length <= 2) {
          return sse([
            toolChunk(
              0,
              `call_${routerBodies.length}`,
              "tinyfish_search",
              `{"query":"step ${routerBodies.length}"}`,
              "tool_calls",
            ),
          ]);
        }
        return sse([contentChunk("Reached step limit; completed two searches.", "stop")]);
      }
      if (url.includes("api.search.tinyfish.ai")) {
        return jsonResponse({ query: "step", results: [] });
      }
      throw new Error(`unexpected request: ${url}`);
    }) as typeof fetch;

    try {
      const result = await runAgent({
        messages: [
          { role: "system", content: "You are ULTRON." },
          { role: "user", content: "Run many searches" },
        ],
        model: "test/model",
        effort: null,
        hooks: hooks().hooks,
      });

      expect(routerBodies).toHaveLength(3);
      expect(routerBodies[2].tools).toBeUndefined();
      expect(routerBodies[2].tool_choice).toBeUndefined();
      // Final wrap-up call MUST include the result from round 2's tool call
      const toolMsgs = routerBodies[2].messages.filter((m) => m.role === "tool");
      expect(toolMsgs.some((m) => m.tool_call_id === "call_2")).toBe(true);
      expect(result.text).toContain("Reached step limit");
    } finally {
      if (prev === undefined) delete process.env.ULTRON_MAX_MODEL_ROUNDS;
      else process.env.ULTRON_MAX_MODEL_ROUNDS = prev;
    }
  });

  it("blocks identical repeated tool calls via LOOP_GUARD", async () => {
    const prev = process.env.ULTRON_MAX_MODEL_ROUNDS;
    process.env.ULTRON_MAX_MODEL_ROUNDS = "6";
    let calls = 0;
    const seenToolContents: string[] = [];

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.includes("/chat/completions")) {
        const parsed = JSON.parse(String(init?.body ?? "{}")) as RouterBody;
        calls += 1;
        for (const m of parsed.messages) {
          if (m.role === "tool" && typeof m.content === "string") {
            seenToolContents.push(m.content);
          }
        }
        if (calls <= 4) {
          return sse([
            toolChunk(0, `dup_${calls}`, "tinyfish_search", '{"query":"same"}', "tool_calls"),
          ]);
        }
        return sse([contentChunk("Stopped repeating.", "stop")]);
      }
      if (url.includes("api.search.tinyfish.ai")) {
        return jsonResponse({ query: "same", results: [] });
      }
      throw new Error(`unexpected request: ${url}`);
    }) as typeof fetch;

    try {
      const result = await runAgent({
        messages: [{ role: "user", content: "Loop test" }],
        model: "test/model",
        effort: null,
        hooks: hooks().hooks,
      });
      expect(seenToolContents.some((c) => c.includes("LOOP_GUARD"))).toBe(true);
      expect(result.text).toBe("Stopped repeating.");
    } finally {
      if (prev === undefined) delete process.env.ULTRON_MAX_MODEL_ROUNDS;
      else process.env.ULTRON_MAX_MODEL_ROUNDS = prev;
    }
  });

  it("sanitizes and bounds task continuity summaries", () => {
    const ctx = parseTaskContext({
      taskContext: {
        activeApp: "Visual Studio Code",
        workspace: "C:\\Users\\demo\\Desktop\\proj",
        completedOps: ["Found workspace", "Read sk-1234567890abcdef"],
        touchedPaths: ["C:\\Users\\demo\\Desktop\\proj\\mini_expense_tracker\\main.py"],
        pendingObjectives: "Create tests",
        lastError: "Bearer secret-token-value failed",
      },
    });
    const note = formatTaskContextNote(ctx);
    expect(note).toContain("Visual Studio Code");
    expect(note).toContain("mini_expense_tracker");
    expect(note).not.toContain("sk-1234567890abcdef");
    expect(note).not.toContain("secret-token-value");
    expect(note.length).toBeLessThanOrEqual(1200);
  });
});
