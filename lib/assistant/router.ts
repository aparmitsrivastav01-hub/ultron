import type { ToolCall, ToolDefinition } from "./types";

export type ChatRole = "system" | "user" | "assistant" | "tool";

/** One tool call in the OpenAI-compatible wire shape. */
export interface ChatToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

export interface ChatMessage {
  role: ChatRole;
  content: string;
  /** Assistant messages that ask for tools carry these. */
  tool_calls?: ChatToolCall[];
  /** Tool results name the call they answer. */
  tool_call_id?: string;
}

export interface RouterConfig {
  baseUrl: string;
  apiKey: string;
  defaultModel: string;
  /** Cheap, fast model for everyday conversational requests. */
  fastModel: string;
  /** Stronger model kept for requests that genuinely need reasoning. */
  reasoningModel: string;
  /**
   * When set, every request is answered by this model: automatic model
   * selection and reasoning-based routing are bypassed.
   */
  modelOverride: string | null;
}

export type RouterErrorCode =
  | "ROUTER_NOT_CONFIGURED"
  | "ROUTER_TIMEOUT"
  | "ROUTER_UNREACHABLE"
  | "ROUTER_UPSTREAM"
  | "ROUTER_BAD_RESPONSE";

export class RouterError extends Error {
  readonly code: RouterErrorCode;
  readonly status?: number;

  constructor(code: RouterErrorCode, message: string, status?: number) {
    super(message);
    this.name = "RouterError";
    this.code = code;
    this.status = status;
  }
}

const FALLBACK_BASE_URL = "https://ai-router.mayson.dev/api/v1";
const FALLBACK_MODEL = "google/gemini-4-neon";
const REQUEST_TIMEOUT_MS = 30_000;

/**
 * Temporary benchmark switch. While a model override is active, every request
 * goes to the same model, so automatic selection and reasoning-based routing
 * are bypassed. Set MAYSON_ROUTER_MODEL_OVERRIDE to another model id, or to
 * `off`, to restore automatic selection.
 */
const BENCHMARK_MODEL = "alibaba/qwen3.5-flash";

/** The model every request must use, or null when selection is automatic. */
export function readModelOverride(): string | null {
  const raw = process.env.MAYSON_ROUTER_MODEL_OVERRIDE?.trim();
  if (raw && /^(off|none|auto|false|0)$/i.test(raw)) return null;
  return raw || BENCHMARK_MODEL;
}

/** One line per provider request so the model actually used is on record. */
function logModelChoice(path: string, model: string, config: RouterConfig) {
  console.info(
    `[assistant] llm request path=${path} model=${model} override=${
      config.modelOverride ?? "none"
    }`,
  );
}

function normalizeBaseUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) return FALLBACK_BASE_URL;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

/**
 * Reads the Mayson Router settings from the server environment. The API key
 * never leaves the server: it is only used for the outbound provider request.
 */
export function readRouterConfig(): RouterConfig | null {
  const apiKey = process.env.MAYSON_ROUTER_API_KEY?.trim();
  if (!apiKey) return null;

  const defaultModel =
    process.env.MAYSON_ROUTER_DEFAULT_MODEL?.trim() || FALLBACK_MODEL;
  const modelOverride = readModelOverride();

  return {
    baseUrl: normalizeBaseUrl(process.env.MAYSON_ROUTER_BASE_URL ?? ""),
    apiKey,
    defaultModel: modelOverride ?? defaultModel,
    fastModel:
      modelOverride ??
      (process.env.MAYSON_ROUTER_FAST_MODEL?.trim() || defaultModel),
    reasoningModel:
      modelOverride ??
      (process.env.MAYSON_ROUTER_REASONING_MODEL?.trim() || defaultModel),
    modelOverride,
  };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : null;
}

function extractReply(payload: unknown): string {
  const root = asRecord(payload);
  const choices = root?.choices;
  if (!Array.isArray(choices) || choices.length === 0) return "";

  const first = asRecord(choices[0]);
  const message = asRecord(first?.message);
  const content = message?.content;

  if (typeof content === "string") return content.trim();

  if (Array.isArray(content)) {
    const text = content
      .map((part) => {
        const record = asRecord(part);
        return typeof record?.text === "string" ? record.text : "";
      })
      .join("")
      .trim();
    return text;
  }

  return "";
}

function extractModel(payload: unknown): string | null {
  const root = asRecord(payload);
  return typeof root?.model === "string" ? root.model : null;
}

function upstreamMessage(payload: unknown): string | null {
  const root = asRecord(payload);
  const error = asRecord(root?.error);
  if (typeof error?.message === "string") return error.message;
  if (typeof root?.message === "string") return root.message;
  return null;
}

export interface ChatCompletionInput {
  messages: ChatMessage[];
  model?: string;
  temperature?: number;
  maxTokens?: number;
}

export interface ChatCompletionResult {
  reply: string;
  model: string;
}

/**
 * Calls the Mayson Router (OpenAI-compatible `/chat/completions`) from the
 * server. Nothing here is exposed to the browser and no provider key is ever
 * returned to the client.
 */
export async function requestChatCompletion({
  messages,
  model,
  temperature = 0.4,
  maxTokens = 800,
}: ChatCompletionInput): Promise<ChatCompletionResult> {
  const config = readRouterConfig();
  if (!config) {
    throw new RouterError(
      "ROUTER_NOT_CONFIGURED",
      "The model router is not configured on this server yet.",
    );
  }

  const chosenModel = model?.trim() || config.defaultModel;
  logModelChoice("chat", chosenModel, config);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(`${config.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify({
        model: chosenModel,
        messages,
        temperature,
        max_tokens: maxTokens,
        stream: false,
      }),
      signal: controller.signal,
      cache: "no-store",
    });

    const payload: unknown = await response.json().catch(() => null);

    if (!response.ok) {
      const detail = upstreamMessage(payload);
      throw new RouterError(
        "ROUTER_UPSTREAM",
        detail
          ? `The model router rejected the request: ${detail}`
          : "The model router rejected the request.",
        response.status,
      );
    }

    const reply = extractReply(payload);
    if (!reply) {
      throw new RouterError(
        "ROUTER_BAD_RESPONSE",
        "The model router returned an empty response.",
      );
    }

    return { reply, model: extractModel(payload) ?? chosenModel };
  } catch (error) {
    if (error instanceof RouterError) throw error;

    if (error instanceof Error && error.name === "AbortError") {
      throw new RouterError(
        "ROUTER_TIMEOUT",
        "The model router took too long to answer.",
      );
    }

    throw new RouterError(
      "ROUTER_UNREACHABLE",
      "The model router could not be reached.",
    );
  } finally {
    clearTimeout(timer);
  }
}

/* ------------------------------------------------------------------ *
 * Streaming + model choice
 * ------------------------------------------------------------------ */

export type ReasoningEffort = "low" | "medium" | "high";

export interface ChatStreamInput extends ChatCompletionInput {
  /**
   * Only sent when explicitly configured. Providers that do not know this
   * field reject the request, so it is opt-in rather than always on.
   */
  reasoningEffort?: ReasoningEffort | null;
  /** Tools the model may call, in the provider's function-calling shape. */
  tools?: ToolDefinition[];
  toolChoice?: "auto" | "none";
}

export interface ChatStream {
  /** Token deltas in the exact order the provider sent them. */
  deltas: AsyncGenerator<string>;
  /** The model that answered. Empty until the first chunk arrives. */
  model: () => string;
  /** Wall-clock time of the first token, or null if nothing arrived. */
  firstTokenAt: () => number | null;
  /** Tool calls the model asked for, assembled from the streamed fragments. */
  toolCalls: () => ToolCall[];
  /** Why the model stopped, when the provider said so. */
  finishReason: () => string | null;
}

/** Reads the documented `reasoning_effort` setting, if the server sets one. */
export function readReasoningEffort(): ReasoningEffort | null {
  const raw = process.env.MAYSON_ROUTER_REASONING_EFFORT?.trim().toLowerCase();
  if (raw === "low" || raw === "medium" || raw === "high") return raw;
  return null;
}

const COMPLEX_HINTS =
  /\b(why|how come|explain|compare|analyse|analyze|analyze|design|architect|plan|strategy|trade-?off|debug|refactor|prove|derive|step by step|pros and cons|evaluate|reason)\b/i;

/**
 * Picks the cheapest model that can plausibly answer. Short everyday requests
 * go to the fast model; anything long, multi-part or explicitly analytical is
 * reserved for the stronger reasoning model.
 */
export function chooseModel(
  config: RouterConfig,
  messages: ChatMessage[],
): { model: string; effort: ReasoningEffort | null } {
  // Benchmark mode: one model for everything, no reasoning-based routing.
  if (config.modelOverride) {
    return { model: config.modelOverride, effort: null };
  }

  const lastUser = [...messages].reverse().find((m) => m.role === "user");
  const text = lastUser?.content ?? "";
  const turns = messages.filter((m) => m.role !== "system").length;

  const complex =
    text.length > 220 ||
    turns > 6 ||
    COMPLEX_HINTS.test(text) ||
    text.split(/\n/).filter((line) => line.trim().length > 0).length > 2;

  if (complex) {
    return { model: config.reasoningModel, effort: null };
  }

  return { model: config.fastModel, effort: readReasoningEffort() ?? "low" };
}

function parseSseData(block: string): string | null {
  const parts: string[] = [];
  for (const line of block.split("\n")) {
    if (!line.startsWith("data:")) continue;
    parts.push(line.slice(5).trimStart());
  }
  return parts.length > 0 ? parts.join("\n") : null;
}

function extractDelta(payload: unknown): string {
  const root = asRecord(payload);
  const choices = root?.choices;
  if (!Array.isArray(choices) || choices.length === 0) return "";

  const first = asRecord(choices[0]);
  const delta = asRecord(first?.delta);

  const content = delta?.content ?? asRecord(first?.message)?.content;
  if (typeof content === "string") return content;

  if (Array.isArray(content)) {
    return content
      .map((part) => {
        const record = asRecord(part);
        return typeof record?.text === "string" ? record.text : "";
      })
      .join("");
  }

  return "";
}

/** Everything the stream reader learns besides the text deltas. */
export interface StreamState {
  model: string | null;
  firstTokenAt: number | null;
  toolCalls: Map<number, { id: string; name: string; arguments: string }>;
  finishReason: string | null;
}

export function createStreamState(): StreamState {
  return {
    model: null,
    firstTokenAt: null,
    toolCalls: new Map(),
    finishReason: null,
  };
}

/**
 * Folds one chunk's tool-call fragments into the running state. Providers send
 * a call in pieces: the name arrives once and the arguments arrive as a series
 * of partial JSON strings that only parse once concatenated.
 */
export function collectToolCalls(payload: unknown, state: StreamState): void {
  const root = asRecord(payload);
  const choices = root?.choices;
  if (!Array.isArray(choices)) return;

  for (const choice of choices) {
    const record = asRecord(choice);
    if (!record) continue;

    if (typeof record.finish_reason === "string" && record.finish_reason) {
      state.finishReason = record.finish_reason;
    }

    // Streaming responses carry `delta`, non-streaming ones carry `message`.
    const source = asRecord(record.delta) ?? asRecord(record.message);
    const calls = source?.tool_calls;
    if (!Array.isArray(calls)) continue;

    for (const raw of calls) {
      const entry = asRecord(raw);
      if (!entry) continue;

      const index = typeof entry.index === "number" ? entry.index : 0;
      const current = state.toolCalls.get(index) ?? { id: "", name: "", arguments: "" };
      if (typeof entry.id === "string" && entry.id) current.id = entry.id;

      const fn = asRecord(entry.function);
      if (typeof fn?.name === "string" && fn.name) current.name += fn.name;
      if (typeof fn?.arguments === "string") current.arguments += fn.arguments;

      state.toolCalls.set(index, current);
    }
  }
}

/** The assembled tool calls, in the order the provider numbered them. */
export function readToolCalls(state: StreamState): ToolCall[] {
  return [...state.toolCalls.entries()]
    .sort((left, right) => left[0] - right[0])
    .filter(([, call]) => call.name.length > 0)
    .map(([index, call]) => ({
      id: call.id || `call_${index}`,
      name: call.name,
      arguments: call.arguments,
    }));
}

async function* readStream(
  body: ReadableStream<Uint8Array>,
  state: StreamState,
  fallbackModel: string,
): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const consume = function* (block: string): Generator<string> {
    const data = parseSseData(block);
    if (data === null) return;
    if (data === "[DONE]") return;

    let payload: unknown;
    try {
      payload = JSON.parse(data) as unknown;
    } catch {
      return;
    }

    const root = asRecord(payload);
    if (state.model === null && typeof root?.model === "string") {
      state.model = root.model;
    }

    collectToolCalls(payload, state);

    const delta = extractDelta(payload);
    if (!delta) return;

    if (state.firstTokenAt === null) state.firstTokenAt = Date.now();
    yield delta;
  };

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");

      let boundary = buffer.indexOf("\n\n");
      while (boundary !== -1) {
        const block = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        boundary = buffer.indexOf("\n\n");
        yield* consume(block);
      }
    }

    if (buffer.trim()) yield* consume(buffer);
  } finally {
    if (state.model === null) state.model = fallbackModel;
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

/**
 * Streams a chat completion from the Mayson Router (OpenAI-compatible
 * `/chat/completions` with `stream: true`). Deltas are yielded the moment they
 * arrive, so the caller can start speaking the first finished sentence long
 * before the model has finished writing.
 */
export async function streamChatCompletion({
  messages,
  model,
  temperature = 0.4,
  maxTokens = 800,
  reasoningEffort = null,
  tools,
  toolChoice,
}: ChatStreamInput): Promise<ChatStream> {
  const config = readRouterConfig();
  if (!config) {
    throw new RouterError(
      "ROUTER_NOT_CONFIGURED",
      "The model router is not configured on this server yet.",
    );
  }

  const chosenModel = model?.trim() || config.defaultModel;
  logModelChoice("stream", chosenModel, config);
  const state = createStreamState();

  const buildBody = (effort: ReasoningEffort | null): string =>
    JSON.stringify({
      model: chosenModel,
      messages,
      temperature,
      max_tokens: maxTokens,
      stream: true,
      ...(effort ? { reasoning_effort: effort } : {}),
      ...(tools && tools.length > 0
        ? { tools, tool_choice: toolChoice ?? "auto" }
        : {}),
    });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  const open = async (
    effort: ReasoningEffort | null,
  ): Promise<Response> =>
    fetch(`${config.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "text/event-stream",
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: buildBody(effort),
      signal: controller.signal,
      cache: "no-store",
    });

  let response: Response;
  try {
    response = await open(reasoningEffort);

    // A provider that does not support `reasoning_effort` rejects the whole
    // request. Retry once without it rather than failing the conversation.
    if (!response.ok && response.status === 400 && reasoningEffort) {
      await response.body?.cancel().catch(() => undefined);
      response = await open(null);
    }
  } catch (error) {
    clearTimeout(timer);
    if (error instanceof Error && error.name === "AbortError") {
      throw new RouterError(
        "ROUTER_TIMEOUT",
        "The model router took too long to answer.",
      );
    }
    throw new RouterError(
      "ROUTER_UNREACHABLE",
      "The model router could not be reached.",
    );
  }

  const contentType = (response.headers.get("content-type") ?? "").toLowerCase();

  if (!response.ok) {
    const payload: unknown = contentType.includes("json")
      ? await response.json().catch(() => null)
      : null;
    clearTimeout(timer);

    const detail = upstreamMessage(payload);
    throw new RouterError(
      "ROUTER_UPSTREAM",
      detail
        ? `The model router rejected the request: ${detail}`
        : "The model router rejected the request.",
      response.status,
    );
  }

  // Some providers answer a streaming request with one complete JSON body.
  if (contentType.includes("application/json") || !response.body) {
    const payload: unknown = await response.json().catch(() => null);
    clearTimeout(timer);

    const reply = extractReply(payload);
    collectToolCalls(payload, state);
    if (!reply && state.toolCalls.size === 0) {
      throw new RouterError(
        "ROUTER_BAD_RESPONSE",
        "The model router returned an empty response.",
      );
    }

    state.model = extractModel(payload) ?? chosenModel;
    state.firstTokenAt = Date.now();

    return {
      deltas: (async function* () {
        if (reply) yield reply;
      })(),
      model: () => state.model ?? chosenModel,
      firstTokenAt: () => state.firstTokenAt,
      toolCalls: () => readToolCalls(state),
      finishReason: () => state.finishReason,
    };
  }

  const body = response.body;

  return {
    deltas: (async function* () {
      try {
        yield* readStream(body, state, chosenModel);
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") {
          throw new RouterError(
            "ROUTER_TIMEOUT",
            "The model router took too long to answer.",
          );
        }
        throw error;
      } finally {
        clearTimeout(timer);
      }
    })(),
    model: () => state.model ?? chosenModel,
    firstTokenAt: () => state.firstTokenAt,
    toolCalls: () => readToolCalls(state),
    finishReason: () => state.finishReason,
  };
}
