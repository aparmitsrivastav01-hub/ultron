import { afterEach, describe, expect, test } from "bun:test";

import { ScreenObserverService, type VisionCallResult } from "../service";

const originalFetch = globalThis.fetch;
const originalApiKey = process.env.MAYSON_ROUTER_API_KEY;
const originalToken = process.env.JARVIS_TOOL_TOKEN;

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function makeVisionResult(label: string): VisionCallResult {
  return {
    parsed: {
      active_application: label,
      visible: `Showing ${label}`,
      ui_state: "Idle",
      changed_since_previous: "First observation in session.",
      uncertainty: "None.",
    },
    model: "alibaba/qwen3.5-flash",
    latencyMs: 25,
    promptTokens: 500,
    completionTokens: 60,
    totalTokens: 560,
    estimatedCost: 0.0002,
  };
}

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalApiKey === undefined) delete process.env.MAYSON_ROUTER_API_KEY;
  else process.env.MAYSON_ROUTER_API_KEY = originalApiKey;
  if (originalToken === undefined) delete process.env.JARVIS_TOOL_TOKEN;
  else process.env.JARVIS_TOOL_TOKEN = originalToken;
});

describe("ScreenObserverService (Phase 1 read-only)", () => {
  test("keeps latest frame only and never exceeds 1 concurrent inference request", async () => {
    let frameSeq = 0;
    let activeInfer = 0;
    let maxConcurrentInfer = 0;
    const seenWindows: string[] = [];

    const service = new ScreenObserverService({
      captureIntervalMs: 20,
      fetchFrame: async () => {
        frameSeq += 1;
        return {
          ok: true,
          captured_at: Date.now(),
          active_window: `Win-${frameSeq}`,
          process_name: "app.exe",
          image: {
            mime: "image/jpeg",
            base64: "AAAA",
            width: 800,
            height: 600,
            original_width: 1600,
            original_height: 1200,
            bytes: 128,
            persisted: false,
          },
        };
      },
      inferFrame: async (shot) => {
        activeInfer += 1;
        maxConcurrentInfer = Math.max(maxConcurrentInfer, activeInfer);
        seenWindows.push(shot.activeWindow);
        await wait(65);
        activeInfer -= 1;
        return makeVisionResult(shot.activeWindow);
      },
    });

    service.start();
    await wait(160);
    service.stop();

    const snap = service.getSnapshot();
    expect(maxConcurrentInfer).toBe(1);
    expect(snap.framesCaptured).toBeGreaterThanOrEqual(4);
    expect(snap.framesDropped).toBeGreaterThan(0);
    expect(snap.latestScreenshot).toBeNull();
    expect(snap.status).toBe("stopped");
    expect(seenWindows.length).toBeGreaterThanOrEqual(1);
  });

  test("pause stops capture and resume restarts; stop aborts in-flight inference", async () => {
    let captures = 0;
    let aborted = false;

    const service = new ScreenObserverService({
      captureIntervalMs: 25,
      fetchFrame: async () => {
        captures += 1;
        return {
          ok: true,
          captured_at: Date.now(),
          active_window: `Frame-${captures}`,
          process_name: "code.exe",
          image: { mime: "image/jpeg", base64: "BBBB", width: 640, height: 480, bytes: 64, persisted: false },
        };
      },
      inferFrame: async (shot, _prev, signal) => {
        await new Promise<void>((resolve, reject) => {
          const t = setTimeout(resolve, 200);
          signal.addEventListener("abort", () => {
            aborted = true;
            clearTimeout(t);
            reject(new Error("aborted"));
          });
        });
        return makeVisionResult(shot.activeWindow);
      },
    });

    service.start();
    await wait(40);
    service.pause();
    const afterPause = captures;
    expect(service.getSnapshot().status).toBe("paused");
    await wait(70);
    expect(captures).toBe(afterPause);

    service.resume();
    expect(service.getSnapshot().status).toBe("observing");
    await wait(40);
    expect(captures).toBeGreaterThan(afterPause);

    service.stop();
    expect(service.getSnapshot().status).toBe("stopped");
    expect(service.getSnapshot().inFlight).toBe(false);
    expect(aborted).toBe(true);
    const afterStop = captures;
    await wait(70);
    expect(captures).toBe(afterStop);
  });

  test("blocks sensitive windows without calling the model and clears screenshot", async () => {
    let inferCalls = 0;
    const service = new ScreenObserverService({
      captureIntervalMs: 200,
      fetchFrame: async () => ({
        ok: false,
        blocked: true,
        error: "SENSITIVE_WINDOW_BLOCKED",
        message: "Sensitive window blocked.",
      }),
      inferFrame: async () => {
        inferCalls += 1;
        return makeVisionResult("should-not-run");
      },
    });

    service.start();
    await wait(40);
    const snap = service.getSnapshot();
    service.stop();

    expect(snap.status).toBe("blocked");
    expect(snap.latestScreenshot).toBeNull();
    expect(inferCalls).toBe(0);
  });

  test("default vision call sends actual multimodal image_url payload to Mayson Router", async () => {
    process.env.MAYSON_ROUTER_API_KEY = "test-key";
    process.env.JARVIS_TOOL_TOKEN = "test-tok";

    let capturedBody: Record<string, unknown> = {};
    globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      capturedBody = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      return new Response(
        JSON.stringify({
          model: "alibaba/qwen3.5-flash",
          choices: [
            {
              message: {
                content: JSON.stringify({
                  active_application: "Chrome",
                  visible: "Browser window visible.",
                  ui_state: "Loaded",
                  changed_since_previous: "First observation in session.",
                  uncertainty: "None.",
                }),
              },
            },
          ],
          usage: {
            prompt_tokens: 900,
            completion_tokens: 80,
            total_tokens: 980,
            gateway_cost: 0.00031,
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }) as unknown as typeof fetch;

    const service = new ScreenObserverService({
      captureIntervalMs: 5000,
      fetchFrame: async () => ({
        ok: true,
        captured_at: Date.now(),
        active_window: "Chrome",
        process_name: "chrome.exe",
        image: { mime: "image/jpeg", base64: "REAL_JPEG_B64", width: 1024, height: 640, bytes: 9000, persisted: false },
      }),
    });

    service.start();
    await wait(60);
    service.stop();

    const messages = capturedBody.messages as Array<{ role: string; content: unknown }>;
    const userContent = messages?.[1]?.content as Array<Record<string, unknown>>;
    expect(capturedBody.model).toBe("alibaba/qwen3.5-flash");
    expect(userContent?.[0]?.type).toBe("text");
    expect(userContent?.[1]?.type).toBe("image_url");
    expect((userContent?.[1]?.image_url as { url: string })?.url).toBe(
      "data:image/jpeg;base64,REAL_JPEG_B64",
    );
  });
});
