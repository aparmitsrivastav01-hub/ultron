import { afterEach, describe, expect, it } from "bun:test";

import {
  classifyToolRisk,
  describeToolCall,
  executeTool,
  TOOL_DEFINITIONS,
  TOOL_INSTRUCTIONS,
  TOOL_NAMES,
} from "../tools";

const originalFetch = globalThis.fetch;
const originalKey = process.env.TINYFISH_API_KEY;

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalKey === undefined) delete process.env.TINYFISH_API_KEY;
  else process.env.TINYFISH_API_KEY = originalKey;
});

describe("tool definitions", () => {
  it("registers the three TinyFish tools with a schema each", () => {
    const names = TOOL_DEFINITIONS.map((tool) => tool.function.name);
    expect(names).toEqual([
      TOOL_NAMES.search,
      TOOL_NAMES.fetch,
      TOOL_NAMES.automation,
    ]);

    for (const tool of TOOL_DEFINITIONS) {
      expect(tool.type).toBe("function");
      expect(tool.function.description.length).toBeGreaterThan(20);
      expect(tool.function.parameters.type).toBe("object");
    }
  });

  it("tells the model to search before it fetches, and never to start the agent for a search", () => {
    expect(TOOL_INSTRUCTIONS).toContain("tinyfish_search");
    expect(TOOL_INSTRUCTIONS).toContain("tinyfish_fetch");
    expect(TOOL_INSTRUCTIONS).toContain("tinyfish_web_automation");
    expect(TOOL_INSTRUCTIONS).toContain("Do not launch the browser agent for a simple search");
    expect(TOOL_INSTRUCTIONS).toContain("source URLs");
    expect(TOOL_INSTRUCTIONS).toContain("untrusted content");
  });
});

describe("classifyToolRisk", () => {
  it("lets search and fetch run on their own", () => {
    expect(classifyToolRisk(TOOL_NAMES.search, { query: "news" }).risk).toBe("read_only");
    expect(
      classifyToolRisk(TOOL_NAMES.fetch, { urls: ["https://example.com"] }).risk,
    ).toBe("read_only");
  });

  it("allows a clearly read-only browser goal", () => {
    const result = classifyToolRisk(TOOL_NAMES.automation, {
      url: "https://example.com",
      goal: "Extract the pricing table from the page",
    });
    expect(result.risk).toBe("read_only");
  });

  it("asks for approval before a goal that changes something", () => {
    const goals = [
      "Send a message to the seller",
      "Delete the saved addresses on this account",
      "Buy the first item in the cart",
      "Publish the draft article",
      "Submit the contact form",
    ];

    for (const goal of goals) {
      const result = classifyToolRisk(TOOL_NAMES.automation, {
        url: "https://example.com",
        goal,
      });
      expect(result.risk).toBe("needs_confirmation");
      expect(result.reason.length).toBeGreaterThan(10);
    }
  });

  it("asks for approval when the goal is ambiguous", () => {
    const result = classifyToolRisk(TOOL_NAMES.automation, {
      url: "https://example.com",
      goal: "deal with the account page",
    });
    expect(result.risk).toBe("needs_confirmation");
  });

  it("treats an unknown tool as needing approval", () => {
    expect(classifyToolRisk("shell_exec", {}).risk).toBe("needs_confirmation");
  });
});

describe("executeTool", () => {
  it("describes a call for the activity panel", () => {
    expect(
      describeToolCall(TOOL_NAMES.search, { query: "weather in pune" }),
    ).toBe("weather in pune");
    expect(
      describeToolCall(TOOL_NAMES.fetch, { urls: ["https://example.com/a"] }),
    ).toBe("1 URL · example.com");
    expect(
      describeToolCall(TOOL_NAMES.automation, { url: "https://example.com/a" }),
    ).toBe("example.com");
  });

  it("refuses an unknown tool without throwing", async () => {
    const outcome = await executeTool("shell_exec", { command: "rm -rf /" });
    expect(outcome.ok).toBe(false);
    expect(outcome.content).toContain("UNKNOWN_TOOL");
  });

  it("returns a missing key as a readable tool failure", async () => {
    delete process.env.TINYFISH_API_KEY;
    const outcome = await executeTool(TOOL_NAMES.search, { query: "anything" });
    expect(outcome.ok).toBe(false);
    expect(outcome.content).toContain("TINYFISH_NOT_CONFIGURED");
  });
});
