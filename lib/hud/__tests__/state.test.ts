import { afterEach, describe, expect, test } from "bun:test";

import { getScreenObserver } from "@/lib/observer/service";
import {
  getHudSnapshot,
  pushHudCommand,
  triggerEmergencyStop,
  updateHudAssistantState,
} from "../state";

const originalFetch = globalThis.fetch;
const originalToken = process.env.JARVIS_TOOL_TOKEN;

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalToken === undefined) delete process.env.JARVIS_TOOL_TOKEN;
  else process.env.JARVIS_TOOL_TOKEN = originalToken;
});

describe("ULTRON HUD shared state & emergency stop", () => {
  test("updates live assistant state, task progress, notifications, and command bus", async () => {
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          ok: true,
          captured_at: Date.now(),
          cpu_percent: 14.2,
          ram: { percent: 62.5, used_gb: 10, total_gb: 16 },
          gpu: null,
          battery: { percent: 85, plugged: false },
          network: { connected: true, sent_mb: 12.1, recv_mb: 44.3 },
          active_window: { title: "VS Code", process_name: "Code.exe" },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      )) as unknown as typeof fetch;

    updateHudAssistantState({
      state: "acting",
      currentTask: "Creating mini_expense_tracker",
      taskProgress: 55,
      muted: true,
      listening: false,
      notification: { id: "n1", kind: "approval", message: "Approval required" },
    });
    const cmd = pushHudCommand("toggle_voice");

    const snap = await getHudSnapshot();
    expect(snap.state).toBe("acting");
    expect(snap.currentTask).toBe("Creating mini_expense_tracker");
    expect(snap.taskProgress).toBe(55);
    expect(snap.muted).toBe(true);
    expect(snap.notification?.kind).toBe("approval");
    expect(snap.commandSeq).toBe(cmd.commandSeq);
    expect(snap.lastCommand).toBe("toggle_voice");
  });

  test("emergency stop halts observer, calls computer stop endpoint, and increments stopSeq", async () => {
    process.env.JARVIS_TOOL_TOKEN = "hud-stop-token";
    let calledStopUrl = "";
    let calledStopToken = "";

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.includes("/api/v1/computer/stop")) {
        calledStopUrl = url;
        calledStopToken = new Headers(init?.headers).get("x-jarvis-tool-token") ?? "";
        return new Response(JSON.stringify({ ok: true, stopping: true }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true, ram: {}, network: {}, active_window: {} }), { status: 200 });
    }) as unknown as typeof fetch;

    const beforeSeq = (await getHudSnapshot()).stopSeq;
    const stopRes = await triggerEmergencyStop();

    expect(stopRes.observerStopped).toBe(true);
    expect(stopRes.computerStopSent).toBe(true);
    expect(calledStopUrl).toContain("/api/v1/computer/stop");
    expect(calledStopToken).toBe("hud-stop-token");
    expect(stopRes.stopSeq).toBe(beforeSeq + 1);
    expect(getScreenObserver().getSnapshot().status).toBe("stopped");
  });
});
