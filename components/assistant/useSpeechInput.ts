"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

import { appURL } from "@/lib/voice/url";

export type VoiceConnectionStatus =
  | "idle"
  | "connecting"
  | "listening"
  | "processing"
  | "finalizing";

interface VoiceServerEvent {
  type?: string;
  text?: string;
  message?: string;
  code?: string;
  [key: string]: unknown;
}

interface AudioResources {
  stream: MediaStream | null;
  context: AudioContext | null;
  source: MediaStreamAudioSourceNode | null;
  processor: AudioWorkletNode | null;
  analyser: AnalyserNode | null;
  mute: GainNode | null;
}

const FRAME_BYTES = 1024;
const FLUSH_INTERVAL_MS = 160;
const MAX_BUFFERED_BYTES = FRAME_BYTES * 12;
const READY_TIMEOUT_MS = 15000;

function createEmptyAudioResources(): AudioResources {
  return {
    stream: null,
    context: null,
    source: null,
    processor: null,
    analyser: null,
    mute: null,
  };
}

function concatChunks(chunks: Uint8Array[]): Blob {
  let total = 0;
  for (const chunk of chunks) total += chunk.byteLength;
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new Blob([merged]);
}

const noopSubscribe = () => () => undefined;

function getMicSupportedSnapshot(): boolean {
  return (
    typeof window !== "undefined" &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    "AudioWorkletNode" in window
  );
}

/**
 * Streams browser microphone PCM to the website's own voice routes, which hold
 * the Gnani connection and the API key on the server. The browser never sees
 * the provider key, and no local service has to be installed.
 */
export function useSpeechInput({
  onTranscript,
  onError,
  onStatus,
  onAudioLevel,
}: {
  onTranscript: (text: string) => void;
  onError: (message: string) => void;
  onStatus?: (status: VoiceConnectionStatus) => void;
  onAudioLevel?: (level: number) => void;
}) {
  const supported = useSyncExternalStore(
    noopSubscribe,
    getMicSupportedSnapshot,
    () => false,
  );
  const [status, setStatus] = useState<VoiceConnectionStatus>("idle");

  const sessionIdRef = useRef<string | null>(null);
  const sourceRef = useRef<EventSource | null>(null);
  const resourcesRef = useRef<AudioResources>(createEmptyAudioResources());
  const activeRef = useRef(false);
  const stopRequestedRef = useRef(false);
  const pendingRef = useRef<Uint8Array[]>([]);
  const pendingBytesRef = useRef(0);
  const flushTimerRef = useRef<number | null>(null);
  const meterRafRef = useRef<number | null>(null);
  const sendingRef = useRef(false);
  const handlersRef = useRef({ onTranscript, onError, onStatus, onAudioLevel });

  useEffect(() => {
    handlersRef.current = { onTranscript, onError, onStatus, onAudioLevel };
  }, [onTranscript, onError, onStatus, onAudioLevel]);

  const updateStatus = useCallback((next: VoiceConnectionStatus) => {
    setStatus(next);
    handlersRef.current.onStatus?.(next);
  }, []);

  const stopMeter = useCallback(() => {
    if (meterRafRef.current !== null) {
      window.cancelAnimationFrame(meterRafRef.current);
      meterRafRef.current = null;
    }
    handlersRef.current.onAudioLevel?.(0);
  }, []);

  const releaseAudio = useCallback(async () => {
    stopMeter();
    const resources = resourcesRef.current;
    resourcesRef.current = createEmptyAudioResources();

    resources.processor?.port.close();
    resources.source?.disconnect();
    resources.processor?.disconnect();
    resources.analyser?.disconnect();
    resources.mute?.disconnect();
    resources.stream?.getTracks().forEach((track) => track.stop());

    if (resources.context && resources.context.state !== "closed") {
      await resources.context.close().catch(() => undefined);
    }
  }, [stopMeter]);

  const stopFlushing = useCallback(() => {
    if (flushTimerRef.current !== null) {
      window.clearInterval(flushTimerRef.current);
      flushTimerRef.current = null;
    }
  }, []);

  const flushPending = useCallback(async () => {
    const sessionId = sessionIdRef.current;
    if (!sessionId || sendingRef.current) return;
    if (pendingBytesRef.current === 0) return;

    const chunks = pendingRef.current;
    pendingRef.current = [];
    pendingBytesRef.current = 0;

    sendingRef.current = true;
    try {
      const response = await fetch(appURL(`/api/voice/sessions/${sessionId}/messages`), {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream" },
        body: concatChunks(chunks),
      });

      if (!response.ok && response.status !== 409) {
        const payload = (await response.json().catch(() => null)) as
          | { message?: string }
          | null;
        handlersRef.current.onError(
          payload?.message ?? "The voice stream could not accept your audio.",
        );
      }
    } catch {
      handlersRef.current.onError(
        "Your audio could not reach the voice service. Check your connection.",
      );
    } finally {
      sendingRef.current = false;
    }
  }, []);

  const teardown = useCallback(
    async ({ closeSource }: { closeSource: boolean }) => {
      activeRef.current = false;
      stopRequestedRef.current = false;
      stopFlushing();
      pendingRef.current = [];
      pendingBytesRef.current = 0;

      await releaseAudio();

      if (closeSource) {
        const source = sourceRef.current;
        sourceRef.current = null;
        source?.close();
      }

      updateStatus("idle");
    },
    [releaseAudio, stopFlushing, updateStatus],
  );

  useEffect(() => {
    return () => {
      activeRef.current = false;
      stopFlushing();
      sourceRef.current?.close();
      sourceRef.current = null;
      const sessionId = sessionIdRef.current;
      sessionIdRef.current = null;
      if (sessionId) {
        void fetch(appURL(`/api/voice/sessions/${sessionId}/messages`), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ type: "stop" }),
          keepalive: true,
        }).catch(() => undefined);
      }
      void releaseAudio();
    };
  }, [releaseAudio, stopFlushing]);

  const start = useCallback(async () => {
    if (activeRef.current) return;
    activeRef.current = true;
    stopRequestedRef.current = false;
    updateStatus("connecting");

    try {
      const response = await fetch(appURL("/api/voice/sessions"), { method: "POST" });
      const payload = (await response.json().catch(() => null)) as
        | { id?: string; message?: string }
        | null;

      if (!response.ok || !payload?.id) {
        throw new Error(
          payload?.message ?? "The voice service is not available right now.",
        );
      }

      const sessionId = payload.id;
      sessionIdRef.current = sessionId;

      const source = new EventSource(appURL(`/api/voice/sessions/${sessionId}/events`));
      sourceRef.current = source;

      let resolveReady!: () => void;
      let rejectReady!: (error: Error) => void;
      const ready = new Promise<void>((resolve, reject) => {
        resolveReady = resolve;
        rejectReady = reject;
      });

      const handleEvent = (event: VoiceServerEvent) => {
        if (event.type === "ready") {
          resolveReady();
          if (!stopRequestedRef.current) updateStatus("listening");
        } else if (event.type === "processing") {
          if (!stopRequestedRef.current) updateStatus("processing");
        } else if (event.type === "transcript") {
          const text = typeof event.text === "string" ? event.text.trim() : "";
          if (text) handlersRef.current.onTranscript(text);
          if (!stopRequestedRef.current) updateStatus("listening");
        } else if (event.type === "error") {
          const messageText =
            typeof event.message === "string"
              ? event.message
              : "Gnani voice input failed.";
          handlersRef.current.onError(messageText);
          rejectReady(new Error(messageText));
          void teardown({ closeSource: true });
        } else if (event.type === "stopped") {
          void teardown({ closeSource: true });
        }
      };

      // The server sends each frame both named and unnamed, so any SSE reader
      // picks it up. The browser listens on the default message channel.
      source.onmessage = (message: MessageEvent<string>) => {
        try {
          handleEvent(JSON.parse(message.data) as VoiceServerEvent);
        } catch {
          // A malformed frame is ignored rather than ending the session.
        }
      };

      source.onerror = () => {
        if (source.readyState === EventSource.CLOSED) return;
        rejectReady(new Error("The voice connection dropped. Please try again."));
        if (activeRef.current && !stopRequestedRef.current) {
          handlersRef.current.onError("The voice connection dropped. Please try again.");
        }
        void teardown({ closeSource: true });
      };

      const readyTimeout = window.setTimeout(
        () => rejectReady(new Error("Gnani did not become ready. Please try again.")),
        READY_TIMEOUT_MS,
      );

      try {
        await ready;
      } finally {
        window.clearTimeout(readyTimeout);
      }

      if (!activeRef.current) return;

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      const context = new AudioContext({ latencyHint: "interactive" });
      await context.audioWorklet.addModule("/pcm-capture.worklet.js");
      await context.resume();

      const mediaSource = context.createMediaStreamSource(stream);
      const analyser = context.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.72;

      const processor = new AudioWorkletNode(context, "ultron-pcm-capture", {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [1],
        processorOptions: { targetSampleRate: 16000 },
      });
      const mute = context.createGain();
      mute.gain.value = 0;

      processor.port.onmessage = (event: MessageEvent<ArrayBuffer>) => {
        if (!activeRef.current || stopRequestedRef.current) return;
        const chunk = new Uint8Array(event.data);
        pendingRef.current.push(chunk);
        pendingBytesRef.current += chunk.byteLength;
        if (pendingBytesRef.current >= MAX_BUFFERED_BYTES) void flushPending();
      };

      mediaSource.connect(analyser);
      mediaSource.connect(processor);
      processor.connect(mute);
      mute.connect(context.destination);
      resourcesRef.current = {
        stream,
        context,
        source: mediaSource,
        processor,
        analyser,
        mute,
      };

      // Sample real microphone amplitude for the waveform visual.
      const samples = new Uint8Array(analyser.fftSize);
      const tick = () => {
        if (!activeRef.current || stopRequestedRef.current) return;
        analyser.getByteTimeDomainData(samples);
        let sum = 0;
        for (let i = 0; i < samples.length; i += 1) {
          const centered = (samples[i] - 128) / 128;
          sum += centered * centered;
        }
        const rms = Math.sqrt(sum / samples.length);
        const normalized = Math.min(1, rms * 4.2);
        handlersRef.current.onAudioLevel?.(normalized);
        meterRafRef.current = window.requestAnimationFrame(tick);
      };
      meterRafRef.current = window.requestAnimationFrame(tick);

      stopFlushing();
      flushTimerRef.current = window.setInterval(() => {
        void flushPending();
      }, FLUSH_INTERVAL_MS);

      updateStatus("listening");
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Voice input could not start.";
      if (activeRef.current) handlersRef.current.onError(message);
      await teardown({ closeSource: true });
    }
  }, [flushPending, stopFlushing, teardown, updateStatus]);

  const stop = useCallback(async () => {
    const sessionId = sessionIdRef.current;
    if (!activeRef.current || !sessionId) return;

    stopRequestedRef.current = true;
    updateStatus("finalizing");

    stopFlushing();
    await releaseAudio();
    await flushPending();

    try {
      await fetch(appURL(`/api/voice/sessions/${sessionId}/messages`), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "stop" }),
      });
    } catch {
      handlersRef.current.onError("Could not close the voice stream cleanly.");
      await teardown({ closeSource: true });
    }
  }, [flushPending, releaseAudio, stopFlushing, teardown, updateStatus]);

  return {
    supported,
    listening: status === "listening" || status === "processing",
    connecting: status === "connecting",
    finalizing: status === "finalizing",
    status,
    start,
    stop,
  };
}
