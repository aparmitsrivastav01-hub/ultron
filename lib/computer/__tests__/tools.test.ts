import { afterEach, describe, expect, test } from "bun:test";

import {
  buildComputerApprovalPreview,
  classifyComputerToolRisk,
  clearComputerStatusCache,
  executeComputerTool,
  isComputerTool,
} from "../tools";

const originalFetch = globalThis.fetch;
const originalToken = process.env.JARVIS_TOOL_TOKEN;
const originalUrl = process.env.COMPUTER_BACKEND_URL;

afterEach(() => {
  globalThis.fetch = originalFetch;
  clearComputerStatusCache();
  if (originalToken === undefined) delete process.env.JARVIS_TOOL_TOKEN;
  else process.env.JARVIS_TOOL_TOKEN = originalToken;
  if (originalUrl === undefined) delete process.env.COMPUTER_BACKEND_URL;
  else process.env.COMPUTER_BACKEND_URL = originalUrl;
});

describe("computer tool bridge", () => {
  test("recognizes computer tools and enforces approval on mutating/file actions", () => {
    expect(isComputerTool("computer_open_application")).toBe(true);
    expect(isComputerTool("computer_create_file")).toBe(true);
    expect(isComputerTool("tinyfish_search")).toBe(false);

    expect(
      classifyComputerToolRisk("computer_open_application", { app: "edge" }).risk,
    ).toBe("read_only");
    expect(
      classifyComputerToolRisk("computer_open_application", { app: "powershell" }).risk,
    ).toBe("needs_confirmation");
    expect(
      classifyComputerToolRisk("computer_create_file", {
        path: "sum.py",
        content: "print(1+2)",
      }).risk,
    ).toBe("needs_confirmation");
    expect(
      classifyComputerToolRisk("computer_close_application", { target: "notepad" }).risk,
    ).toBe("needs_confirmation");
  });

  test("builds preview for computer_create_file approval card", () => {
    const preview = buildComputerApprovalPreview("computer_create_file", {
      path: "sum.py",
      content: "a = 2\nb = 3\nprint(a + b)\n",
    });
    expect(preview?.action).toBe("Create local file");
    expect(preview?.subject).toBe("sum.py");
    expect(preview?.body).toContain("print(a + b)");
  });

  test("passes approval flag and strips raw base64 screenshot payload", async () => {
    process.env.JARVIS_TOOL_TOKEN = "test-token";
    process.env.COMPUTER_BACKEND_URL = "http://127.0.0.1:8000";

    let capturedBody: Record<string, unknown> = {};
    globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      capturedBody = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      return new Response(
        JSON.stringify({
          outcome: {
            ok: true,
            action_status: "completed",
            active_window: "Notepad",
            image: {
              mime: "image/jpeg",
              base64: "HUGE_BASE64_PAYLOAD",
              width: 1280,
              height: 800,
              bytes: 12345,
              persisted: false,
            },
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }) as unknown as typeof fetch;

    const result = await executeComputerTool(
      "computer_capture_screen",
      {},
      { approved: true },
    );

    expect(result.ok).toBe(true);
    expect(capturedBody["approved"]).toBe(true);
    expect(result.content).not.toContain("HUGE_BASE64_PAYLOAD");
    expect(result.content).toContain('"persisted":false');
  });

  test("surfaces started_unverified honestly when process launched without window", async () => {
    process.env.JARVIS_TOOL_TOKEN = "test-token";
    process.env.COMPUTER_BACKEND_URL = "http://127.0.0.1:8000";

    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          outcome: {
            ok: false,
            action_status: "started_unverified",
            launched: true,
            window_found: false,
            spawned_pid: 4321,
            message: "Microsoft Edge process was launched (PID 4321), but no visible window was verified within 4.5 seconds.",
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      )) as unknown as typeof fetch;

    const result = await executeComputerTool("computer_open_application", { app: "edge" });
    expect(result.ok).toBe(false);
    expect(result.content).toContain("started_unverified");
    expect(result.content).toContain('"launched":true');
    expect(result.detail).toContain("4321");
  });
});
