"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { toSpeakableText } from "@/lib/voice/speech-text";
import { appURL } from "@/lib/voice/url";

export type SpeechOutputStatus =
  | "idle"
  | "preparing"
  | "speaking"
  | "blocked"
  | "error";

interface SpeechRun {
  id: number;
  turnId: string;
  cancelled: boolean;
  /** Audio waiting to play, keyed by sentence order. */
  ready: Map<number, Blob>;
  nextIndex: number;
  /** True once no further audio can arrive for this reply. */
  complete: boolean;
  /** Resolves whoever is waiting for the next piece of audio. */
  wake: (() => void) | null;
  /** Sentences whose audio still has to be fetched, in order. */
  queued: Array<{ index: number; text: string }>;
  /** True while one sentence is being fetched. */
  fetching: boolean;
  /** Sentence positions that could not be voiced, so playback can skip them. */
  skipped: Set<number>;
  /** True once the reply text is finished and no more sentences will arrive. */
  textDone: boolean;
}

interface SpeechOutputOptions {
  /** Called whenever the spoken-reply state changes. */
  onStatusChange?: (status: SpeechOutputStatus) => void;
  /** Called the first time audio for a reply actually starts playing. */
  onFirstPlayback?: () => void;
}

export interface StreamAudioChunk {
  index: number;
  mime: string;
  base64: string;
}

export interface SpeechOutput {
  status: SpeechOutputStatus;
  activeTurnId: string | null;
  error: string | null;
  /** Speaks a finished reply from text. Used for replay. */
  speak: (text: string, turnId: string) => void;
  /** Opens an ordered audio queue for a reply that is still being written. */
  beginStream: (turnId: string) => void;
  /** Adds one synthesized audio chunk of the reply; it plays in turn. */
  pushStreamAudio: (chunk: StreamAudioChunk) => void;
  /** Marks the stream finished so playback can end cleanly. */
  endStream: () => void;
  /** Continues playback after the browser blocked automatic audio. */
  resume: () => void;
  stop: () => void;
}

/** Documented per-request limit for voice-cloned speech, with a safety margin. */
const CHUNK_CHARS = 1800;
/** Bound the total work for one reply. */
const MAX_TEXT_CHARS = 6000;
const SENTENCE_END = /[.!?…।]/;
const TRAILING_MARKS = /["'”’)\]]/;
/** How long the queue waits for a missing sentence before re-checking. */
const IDLE_RECHECK_MS = 20_000;

function splitSentences(text: string): string[] {
  const parts: string[] = [];
  let start = 0;

  for (let index = 0; index < text.length; index += 1) {
    if (!SENTENCE_END.test(text[index])) continue;

    let end = index + 1;
    while (end < text.length && TRAILING_MARKS.test(text[end])) end += 1;

    const piece = text.slice(start, end).trim();
    if (piece) parts.push(piece);
    start = end;
    index = end - 1;
  }

  const tail = text.slice(start).trim();
  if (tail) parts.push(tail);

  return parts;
}

/**
 * Splits a finished reply into provider-legal pieces on sentence boundaries so
 * a long answer is still spoken completely, in order.
 */
export function splitForSpeech(text: string): string[] {
  const clean = toSpeakableText(text).slice(0, MAX_TEXT_CHARS);
  if (!clean) return [];
  if (clean.length <= CHUNK_CHARS) return [clean];

  const chunks: string[] = [];
  let current = "";

  const flush = () => {
    const trimmed = current.trim();
    if (trimmed) chunks.push(trimmed);
    current = "";
  };

  for (const sentence of splitSentences(clean)) {
    if (sentence.length > CHUNK_CHARS) {
      for (const word of sentence.split(" ")) {
        if (`${current} ${word}`.trim().length > CHUNK_CHARS) flush();
        current = current ? `${current} ${word}` : word;
      }
      continue;
    }

    if (`${current} ${sentence}`.trim().length > CHUNK_CHARS) flush();
    current = current ? `${current} ${sentence}` : sentence;
  }

  flush();
  return chunks;
}

function base64ToBlob(base64: string, mime: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  const buffer = new ArrayBuffer(bytes.length);
  new Uint8Array(buffer).set(bytes);
  return new Blob([buffer], { type: mime || "audio/wav" });
}

function waitForPlayback(
  audio: HTMLAudioElement,
): Promise<"ended" | "stopped" | "error"> {
  return new Promise((resolve) => {
    const finish = (outcome: "ended" | "stopped" | "error") => {
      audio.removeEventListener("ended", onEnded);
      audio.removeEventListener("error", onError);
      audio.removeEventListener("pause", onPause);
      resolve(outcome);
    };
    const onEnded = () => finish("ended");
    const onError = () => finish("error");
    const onPause = () => finish("stopped");

    audio.addEventListener("ended", onEnded);
    audio.addEventListener("error", onError);
    audio.addEventListener("pause", onPause);
  });
}

function wakeRun(run: SpeechRun): void {
  const wake = run.wake;
  run.wake = null;
  wake?.();
}

function waitForWork(run: SpeechRun): Promise<void> {
  return new Promise((resolve) => {
    let timer: ReturnType<typeof setTimeout> | null = null;

    const done = () => {
      if (timer) clearTimeout(timer);
      timer = null;
      resolve();
    };

    timer = setTimeout(() => {
      if (run.wake === done) run.wake = null;
      resolve();
    }, IDLE_RECHECK_MS);

    run.wake = done;
  });
}

/**
 * Plays ULTRON replies in the cloned voice.
 *
 * Audio arrives one sentence at a time while the model is still writing, and
 * is played in strict sentence order. Playback of sentence N overlaps the
 * synthesis of sentence N+1, so the first spoken word lands long before the
 * full reply exists. One reply at a time: starting a new reply stops the
 * previous one, no audio is stored between replies, and every resource is
 * released on stop or unmount.
 */
export function useSpeechOutput({
  onStatusChange,
  onFirstPlayback,
}: SpeechOutputOptions = {}): SpeechOutput {
  const [status, setStatus] = useState<SpeechOutputStatus>("idle");
  const [activeTurnId, setActiveTurnId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const objectUrlRef = useRef<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const runRef = useRef<SpeechRun | null>(null);
  const sequenceRef = useRef(0);
  const mountedRef = useRef(true);
  const onStatusChangeRef = useRef(onStatusChange);
  const onFirstPlaybackRef = useRef(onFirstPlayback);
  const firstPlaybackRef = useRef<number | null>(null);

  useEffect(() => {
    onStatusChangeRef.current = onStatusChange;
  }, [onStatusChange]);

  useEffect(() => {
    onFirstPlaybackRef.current = onFirstPlayback;
  }, [onFirstPlayback]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const updateStatus = useCallback((next: SpeechOutputStatus) => {
    if (!mountedRef.current) return;
    setStatus(next);
    onStatusChangeRef.current?.(next);
  }, []);

  const ensureAudio = useCallback((): HTMLAudioElement => {
    if (!audioRef.current) {
      const audio = new Audio();
      audio.preload = "auto";
      audioRef.current = audio;
    }
    return audioRef.current;
  }, []);

  const releaseUrl = useCallback(() => {
    const url = objectUrlRef.current;
    objectUrlRef.current = null;
    if (url) URL.revokeObjectURL(url);
  }, []);

  const isActive = useCallback(
    (run: SpeechRun) => runRef.current === run && !run.cancelled,
    [],
  );

  const failRun = useCallback(
    (run: SpeechRun, message: string) => {
      run.cancelled = true;
      wakeRun(run);
      if (runRef.current === run) runRef.current = null;
      if (mountedRef.current) {
        setError(message);
        setActiveTurnId(null);
      }
      updateStatus("error");
    },
    [updateStatus],
  );

  const requestAudio = useCallback(async (text: string): Promise<Blob> => {
    const controller = new AbortController();
    abortRef.current = controller;

    const response = await fetch(appURL("/api/voice/synthesize"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
      signal: controller.signal,
    });

    if (!response.ok) {
      const payload = (await response.json().catch(() => null)) as
        | { message?: string }
        | null;
      throw new Error(
        payload?.message ?? "ULTRON could not prepare its voice.",
      );
    }

    const blob = await response.blob();
    if (blob.size === 0 || !blob.type.startsWith("audio/")) {
      throw new Error("The voice service did not return audio.");
    }
    return blob;
  }, []);

  const startPlayback = useCallback(
    async (audio: HTMLAudioElement): Promise<"ok" | "blocked"> => {
      try {
        await audio.play();
        return "ok";
      } catch (playbackError) {
        if (
          playbackError instanceof Error &&
          playbackError.name === "NotAllowedError"
        ) {
          return "blocked";
        }
        throw playbackError;
      }
    },
    [],
  );

  /** Plays one blob and resolves once it has finished or the run stopped. */
  const playBlob = useCallback(
    async (run: SpeechRun, blob: Blob): Promise<boolean> => {
      const audio = ensureAudio();
      releaseUrl();

      const url = URL.createObjectURL(blob);
      objectUrlRef.current = url;
      audio.src = url;

      updateStatus("speaking");

      let started: "ok" | "blocked";
      try {
        started = await startPlayback(audio);
      } catch {
        if (!isActive(run)) return false;
        failRun(run, "This browser could not play the reply audio.");
        return false;
      }

      if (!isActive(run)) return false;

      if (started === "blocked") {
        if (mountedRef.current) {
          setError(
            "Your browser blocked automatic playback. Press Play on the reply to hear it.",
          );
        }
        updateStatus("blocked");
        return false;
      }

      if (firstPlaybackRef.current !== run.id) {
        firstPlaybackRef.current = run.id;
        onFirstPlaybackRef.current?.();
      }

      const outcome = await waitForPlayback(audio);
      if (!isActive(run)) return false;

      if (outcome === "error") {
        failRun(run, "The reply audio could not be played.");
        return false;
      }

      return true;
    },
    [ensureAudio, failRun, isActive, releaseUrl, startPlayback, updateStatus],
  );

  /** Drains the ordered queue, waiting for sentences that have not arrived. */
  const playRun = useCallback(
    async (run: SpeechRun) => {
      while (!run.cancelled) {
        const blob = run.ready.get(run.nextIndex);

        if (!blob) {
          if (run.complete) break;
          await waitForWork(run);
          continue;
        }

        run.ready.delete(run.nextIndex);
        run.nextIndex += 1;

        const played = await playBlob(run, blob);
        if (!played) return;
      }

      if (run.cancelled) return;

      releaseUrl();
      if (runRef.current === run) runRef.current = null;
      if (mountedRef.current) setActiveTurnId(null);
      updateStatus("idle");
    },
    [playBlob, releaseUrl, updateStatus],
  );

  const stop = useCallback(() => {
    const run = runRef.current;
    if (run) {
      run.cancelled = true;
      wakeRun(run);
    }
    runRef.current = null;

    abortRef.current?.abort();
    abortRef.current = null;

    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
    }

    releaseUrl();
    if (mountedRef.current) {
      setActiveTurnId(null);
      setError(null);
    }
    updateStatus("idle");
  }, [releaseUrl, updateStatus]);

  const newRun = useCallback((turnId: string): SpeechRun => {
    sequenceRef.current += 1;
    const run: SpeechRun = {
      id: sequenceRef.current,
      turnId,
      cancelled: false,
      ready: new Map(),
      nextIndex: 0,
      complete: false,
      wake: null,
      queued: [],
      fetching: false,
      skipped: new Set(),
      textDone: false,
    };
    runRef.current = run;
    firstPlaybackRef.current = null;

    if (mountedRef.current) {
      setError(null);
      setActiveTurnId(turnId);
    }
    updateStatus("preparing");

    return run;
  }, [updateStatus]);

  const beginStream = useCallback(
    (turnId: string) => {
      stop();
      const run = newRun(turnId);
      void playRun(run);
    },
    [newRun, playRun, stop],
  );

  const pushStreamAudio = useCallback((chunk: StreamAudioChunk) => {
    const run = runRef.current;
    if (!run || run.cancelled) return;

    // A sentence that already played is never replayed out of order.
    if (chunk.index < run.nextIndex) return;

    run.ready.set(chunk.index, base64ToBlob(chunk.base64, chunk.mime));
    wakeRun(run);
  }, []);

  const endStream = useCallback(() => {
    const run = runRef.current;
    if (!run) return;
    run.complete = true;
    wakeRun(run);
  }, []);

  const speak = useCallback(
    (text: string, turnId: string) => {
      const chunks = splitForSpeech(text);
      if (chunks.length === 0) return;

      const current = runRef.current;
      if (current && !current.cancelled && current.turnId === turnId) return;

      stop();

      const run = newRun(turnId);

      // Fetch sentence by sentence, without waiting for playback: sentence N+1
      // is already being prepared while sentence N is still being heard.
      void (async () => {
        try {
          for (let index = 0; index < chunks.length; index += 1) {
            if (run.cancelled) return;
            const blob = await requestAudio(chunks[index]);
            if (run.cancelled) return;
            run.ready.set(index, blob);
            wakeRun(run);
          }
          run.complete = true;
          wakeRun(run);
        } catch (requestError) {
          if (run.cancelled) return;
          if (
            requestError instanceof Error &&
            requestError.name === "AbortError"
          ) {
            return;
          }
          failRun(
            run,
            requestError instanceof Error && requestError.message
              ? requestError.message
              : "ULTRON could not prepare its voice.",
          );
        }
      })();

      void playRun(run);
    },
    [failRun, newRun, playRun, requestAudio, stop],
  );

  const resume = useCallback(() => {
    const run = runRef.current;
    const audio = audioRef.current;
    if (!run || run.cancelled || !audio || !audio.src) return;

    if (mountedRef.current) setError(null);
    updateStatus("speaking");

    void (async () => {
      try {
        const started = await startPlayback(audio);
        if (!isActive(run)) return;

        if (started === "blocked") {
          updateStatus("blocked");
          return;
        }

        if (firstPlaybackRef.current !== run.id) {
          firstPlaybackRef.current = run.id;
          onFirstPlaybackRef.current?.();
        }

        await waitForPlayback(audio);
        if (!isActive(run)) return;

        await playRun(run);
      } catch {
        if (!isActive(run)) return;
        failRun(run, "This browser could not play the reply audio.");
      }
    })();
  }, [failRun, isActive, playRun, startPlayback, updateStatus]);

  useEffect(
    () => () => {
      const run = runRef.current;
      if (run) {
        run.cancelled = true;
        wakeRun(run);
      }
      runRef.current = null;
      abortRef.current?.abort();
      abortRef.current = null;

      const audio = audioRef.current;
      if (audio) {
        audio.pause();
        audio.removeAttribute("src");
        audio.load();
      }

      const url = objectUrlRef.current;
      objectUrlRef.current = null;
      if (url) URL.revokeObjectURL(url);
    },
    [],
  );

  return {
    status,
    activeTurnId,
    error,
    speak,
    beginStream,
    pushStreamAudio,
    endStream,
    resume,
    stop,
  };
}
