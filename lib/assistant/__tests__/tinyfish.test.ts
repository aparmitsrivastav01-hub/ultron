import { afterEach, beforeEach, describe, expect, it } from "bun:test";

import {
  TinyFishError,
  tinyFishConfigured,
  tinyFishFetch,
  tinyFishSearch,
  tinyFishWebAutomation,
} from "../tinyfish";

const originalFetch = globalThis.fetch;
const originalKey = process.env.TINYFISH_API_KEY;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

interface Captured {
  url: string;
  init: RequestInit;
}

function stubFetch(
  handler: (url: string, init: RequestInit) => Response | Promise<Response>,
): Captured[] {
  const calls: Captured[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const requestInit = init ?? {};
    calls.push({ url, init: requestInit });
    return handler(url, requestInit);
  }) as typeof fetch;
  return calls;
}

function headerOf(init: RequestInit, name: string): string | undefined {
  const headers = init.headers as Record<string, string> | undefined;
  return headers?.[name];
}

beforeEach(() => {
  process.env.TINYFISH_API_KEY = "test-key";
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalKey === undefined) delete process.env.TINYFISH_API_KEY;
  else process.env.TINYFISH_API_KEY = originalKey;
});

describe("tinyFishSearch", () => {
  it("sends the key as a header and returns sources, never the key", async () => {
    const calls = stubFetch(() =>
      jsonResponse({
        query: "latest news",
        results: [
          {
            position: 1,
            site_name: "example.com",
            title: "Example story",
            snippet: "Something happened.",
            url: "https://example.com/story",
          },
          { position: 2, title: "Bad url", snippet: "x", url: "javascript:alert(1)" },
        ],
      }),
    );

    const outcome = await tinyFishSearch({ query: "latest news", language: "en" });

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toContain("https://api.search.tinyfish.ai?");
    expect(calls[0].url).toContain("query=latest+news");
    expect(calls[0].url).toContain("language=en");
    expect(headerOf(calls[0].init, "X-API-Key")).toBe("test-key");

    expect(outcome.ok).toBe(true);
    expect(outcome.sources).toEqual([
      { title: "Example story", url: "https://example.com/story" },
    ]);
    expect(outcome.content).not.toContain("test-key");
    expect(outcome.detail).toContain("1 result");
  });

  it("reports a missing key instead of calling the provider", async () => {
    delete process.env.TINYFISH_API_KEY;
    const calls = stubFetch(() => jsonResponse({}));

    expect(tinyFishConfigured()).toBe(false);
    await expect(tinyFishSearch({ query: "anything" })).rejects.toMatchObject({
      code: "TINYFISH_NOT_CONFIGURED",
    });
    expect(calls).toHaveLength(0);
  });

  it("maps a 429 to a rate-limit error", async () => {
    stubFetch(() => jsonResponse({ error: "RATE_LIMIT_EXCEEDED" }, 429));

    const error = await tinyFishSearch({ query: "anything" }).catch((caught) => caught);
    expect(error).toBeInstanceOf(TinyFishError);
    expect((error as TinyFishError).code).toBe("TINYFISH_RATE_LIMITED");
  });

  it("maps a 401 to an unauthorized error without echoing the key", async () => {
    stubFetch(() => jsonResponse({ error: "INVALID_API_KEY" }, 401));

    const error = await tinyFishSearch({ query: "anything" }).catch((caught) => caught);
    expect((error as TinyFishError).code).toBe("TINYFISH_UNAUTHORIZED");
    expect((error as TinyFishError).message).not.toContain("test-key");
  });

  it("turns a timeout into a TinyFish error", async () => {
    stubFetch(() => {
      const abort = new Error("aborted");
      abort.name = "AbortError";
      throw abort;
    });

    const error = await tinyFishSearch({ query: "anything" }).catch((caught) => caught);
    expect((error as TinyFishError).code).toBe("TINYFISH_TIMEOUT");
  });
});

describe("tinyFishFetch", () => {
  it("posts the urls and keeps the page bounded", async () => {
    const longText = "x".repeat(9000);
    const calls = stubFetch(() =>
      jsonResponse({
        results: [
          {
            url: "https://example.com/page",
            final_url: "https://example.com/page",
            title: "A page",
            description: "About things",
            text: longText,
          },
        ],
        errors: [],
      }),
    );

    const outcome = await tinyFishFetch({ urls: ["https://example.com/page"] });

    expect(calls[0].url).toBe("https://api.fetch.tinyfish.ai");
    expect(calls[0].init.method).toBe("POST");
    const sent = JSON.parse(String(calls[0].init.body)) as { urls: string[] };
    expect(sent.urls).toEqual(["https://example.com/page"]);

    expect(outcome.ok).toBe(true);
    expect(outcome.sources[0].url).toBe("https://example.com/page");
    expect(outcome.content.length).toBeLessThan(6000);
  });

  it("rejects a url that is not http or https", async () => {
    const calls = stubFetch(() => jsonResponse({ results: [] }));

    await expect(
      tinyFishFetch({ urls: ["file:///etc/passwd"] }),
    ).rejects.toMatchObject({ code: "TINYFISH_INVALID_REQUEST" });
    expect(calls).toHaveLength(0);
  });

  it("surfaces per-url failures", async () => {
    stubFetch(() =>
      jsonResponse({
        results: [],
        errors: [{ url: "https://blocked.example", error: "site_blocked" }],
      }),
    );

    const outcome = await tinyFishFetch({ urls: ["https://blocked.example"] });
    expect(outcome.ok).toBe(false);
    expect(outcome.content).toContain("site_blocked");
    expect(outcome.detail).toContain("No page");
  });
});

describe("tinyFishWebAutomation", () => {
  it("returns the run result when the agent completes", async () => {
    const calls = stubFetch(() =>
      jsonResponse({
        run_id: "run_1",
        status: "COMPLETED",
        result: { price: "$799" },
        error: null,
      }),
    );

    const outcome = await tinyFishWebAutomation({
      url: "https://example.com/product",
      goal: "Extract the current price",
    });

    expect(calls[0].url).toBe("https://agent.tinyfish.ai/v1/automation/run");
    const sent = JSON.parse(String(calls[0].init.body)) as {
      url: string;
      goal: string;
      agent_config: { max_duration_seconds: number };
    };
    expect(sent.goal).toBe("Extract the current price");
    expect(sent.agent_config.max_duration_seconds).toBe(90);

    expect(outcome.ok).toBe(true);
    expect(outcome.sources[0].url).toBe("https://example.com/product");
  });

  it("reports a failed run instead of pretending it worked", async () => {
    stubFetch(() =>
      jsonResponse({
        run_id: "run_2",
        status: "TASK_FAILED",
        result: null,
        error: { message: "The page never loaded." },
      }),
    );

    const outcome = await tinyFishWebAutomation({
      url: "https://example.com/product",
      goal: "Extract the current price",
    });

    expect(outcome.ok).toBe(false);
    expect(outcome.content).toContain("TASK_FAILED");
    expect(outcome.content).toContain("The page never loaded.");
  });
});
