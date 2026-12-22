import type {
  ActivityItem,
  AssistantEvent,
  AssistantState,
  AssistantTransport,
} from "./types";

type Listener = (event: AssistantEvent) => void;

function createEmitter() {
  const listeners = new Set<Listener>();
  return {
    subscribe(listener: Listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    emit(event: AssistantEvent) {
      for (const listener of listeners) listener(event);
    },
    clear() {
      listeners.clear();
    },
  };
}

let sequence = 0;
function nextId(prefix: string) {
  sequence += 1;
  return `${prefix}-${sequence}`;
}

/**
 * Default transport. Nothing is connected yet, so a request is reported back
 * honestly and no activity is invented. Swap this for a real adapter that
 * emits the same events.
 */
export function createOfflineTransport(): AssistantTransport {
  const emitter = createEmitter();

  return {
    id: "offline",
    simulated: false,
    subscribe: emitter.subscribe,
    send(text: string) {
      const trimmed = text.trim();
      emitter.emit({ type: "state", state: "idle" });
      emitter.emit({
        type: "notice",
        notice: {
          id: nextId("notice"),
          tone: "warn",
          at: Date.now(),
          text: trimmed
            ? "No assistant backend is connected yet, so this request was not sent or processed."
            : "Nothing was entered.",
        },
      });
    },
    cancel() {
      emitter.emit({ type: "state", state: "idle" });
    },
    dispose() {
      emitter.clear();
    },
  };
}

/**
 * Development-only transport. It plays a fixed, clearly labelled sequence so
 * the interface can be judged without a backend. Every item it emits is marked
 * as simulated and the UI shows a permanent demo badge while it is active.
 */
export function createDemoTransport(): AssistantTransport {
  const emitter = createEmitter();
  const timers = new Set<ReturnType<typeof setTimeout>>();
  let cancelled = false;

  function later(ms: number, run: () => void) {
    const timer = setTimeout(() => {
      timers.delete(timer);
      if (!cancelled) run();
    }, ms);
    timers.add(timer);
  }

  function emitState(state: AssistantState) {
    emitter.emit({ type: "state", state });
  }

  function emitItem(item: ActivityItem) {
    emitter.emit({ type: "activity", item });
  }

  function stopAll() {
    for (const timer of timers) clearTimeout(timer);
    timers.clear();
  }

  return {
    id: "demo",
    simulated: true,
    subscribe: emitter.subscribe,
    send(text: string) {
      stopAll();
      const request = text.trim();
      const now = Date.now();

      const steps: Array<{
        delay: number;
        run: () => void;
      }> = [];

      const stages: Array<{
        kind: ActivityItem["kind"];
        label: string;
        detail: string;
        state: AssistantState;
        duration: number;
      }> = [
        {
          kind: "listening",
          label: "Listening to your request",
          detail: "Simulated input",
          state: "listening",
          duration: 900,
        },
        {
          kind: "processing",
          label: "Processing your request",
          detail: "Simulated interpretation",
          state: "thinking",
          duration: 1100,
        },
        {
          kind: "memory",
          label: "Retrieving relevant memory",
          detail: "Simulated retrieval",
          state: "thinking",
          duration: 900,
        },
        {
          kind: "model",
          label: "Selecting an appropriate model",
          detail: "Simulated routing",
          state: "thinking",
          duration: 700,
        },
        {
          kind: "tool",
          label: "Executing a tool",
          detail: "Simulated tool call — nothing was run",
          state: "executing",
          duration: 1400,
        },
        {
          kind: "composing",
          label: "Preparing a response",
          detail: "Simulated response",
          state: "thinking",
          duration: 800,
        },
        {
          kind: "speaking",
          label: "Speaking response",
          detail: "Simulated speech",
          state: "speaking",
          duration: 1200,
        },
      ];

      let cursor = 0;
      if (request) {
        stages[0].detail = "Simulated input: \u201c" + request.slice(0, 64) + (request.length > 64 ? "\u2026" : "") + "\u201d";
      }

      emitState("listening");

      for (const stage of stages) {
        const startAt = cursor;
        const id = nextId("demo");
        steps.push({
          delay: startAt,
          run: () => {
            emitState(stage.state);
            emitItem({
              id,
              kind: stage.kind,
              label: stage.label,
              detail: stage.detail,
              status: "active",
              startedAt: now + startAt,
            });
          },
        });
        steps.push({
          delay: startAt + stage.duration,
          run: () => {
            emitItem({
              id,
              kind: stage.kind,
              label: stage.label,
              detail: stage.detail,
              status: "done",
              startedAt: now + startAt,
              endedAt: now + startAt + stage.duration,
            });
          },
        });
        cursor += stage.duration;
      }

      steps.push({
        delay: cursor,
        run: () => emitState("idle"),
      });

      for (const step of steps) later(step.delay, step.run);
    },
    cancel() {
      stopAll();
      emitState("idle");
    },
    dispose() {
      cancelled = true;
      stopAll();
      emitter.clear();
    },
  };
}
