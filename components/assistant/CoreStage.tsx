"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createRoot, extend, type ReconcilerRoot } from "@react-three/fiber";
import type { CameraProps, RenderProps } from "@react-three/fiber";
import * as THREE from "three";

import type { AssistantState } from "@/lib/assistant/types";
import CoreScene from "./CoreScene";

extend(THREE as unknown as Parameters<typeof extend>[0]);

const DPR: [number, number] = [1, 1.75];

const CAMERA: CameraProps = {
  position: [0, 0, 7.6],
  fov: 40,
  near: 0.1,
  far: 40,
};

const CONTEXT_ATTRIBUTES: WebGLContextAttributes = {
  antialias: true,
  alpha: true,
  depth: true,
  stencil: false,
  powerPreference: "high-performance",
};

const HALO_BY_STATE: Record<AssistantState, string> = {
  idle: "rgba(11, 11, 12, 0.055)",
  listening: "rgba(11, 11, 12, 0.11)",
  thinking: "rgba(11, 11, 12, 0.1)",
  searching: "rgba(11, 11, 12, 0.1)",
  reading: "rgba(11, 11, 12, 0.08)",
  executing: "rgba(11, 11, 12, 0.095)",
  speaking: "rgba(11, 11, 12, 0.115)",
  error: "rgba(11, 11, 12, 0.06)",
};

interface CoreStageProps {
  state: AssistantState;
  reducedMotion: boolean;
  audioLevel?: number;
  compact?: boolean;
}

function createRenderer(attempts = 3): {
  source: HTMLCanvasElement;
  renderer: THREE.WebGLRenderer;
} | null {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const source = document.createElement("canvas");

    try {
      const context = source.getContext("webgl2", CONTEXT_ATTRIBUTES);
      if (!context) continue;
      const renderer = new THREE.WebGLRenderer({
        canvas: source,
        context,
        antialias: true,
        alpha: true,
      });
      return { source, renderer };
    } catch {
      continue;
    }
  }

  return null;
}

/**
 * Offscreen WebGL2 -> 2D canvas wrapper for the animated 3D assistant core.
 * Scales seamlessly between the centered idle stage and the compact active dock.
 */
export default function CoreStage({
  state,
  reducedMotion,
  audioLevel = 0,
  compact = false,
}: CoreStageProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<ReconcilerRoot<HTMLCanvasElement> | null>(null);
  const latest = useRef<CoreStageProps>({ state, reducedMotion, audioLevel });
  const [unavailable, setUnavailable] = useState(false);

  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const built = createRenderer();
    if (!built) {
      queueMicrotask(() => setUnavailable(true));
      return;
    }

    const view = document.createElement("canvas");
    view.style.display = "block";
    view.style.width = "100%";
    view.style.height = "100%";
    view.setAttribute("aria-hidden", "true");

    const viewContext = view.getContext("2d");
    if (!viewContext) {
      built.renderer.dispose();
      queueMicrotask(() => setUnavailable(true));
      return;
    }

    host.appendChild(view);

    const root = createRoot(view);
    rootRef.current = root;

    const configure = (size?: RenderProps<HTMLCanvasElement>["size"]) => {
      root.configure({
        gl: built.renderer,
        camera: CAMERA,
        dpr: DPR,
        frameloop: "always",
        events: undefined,
        ...(size ? { size } : {}),
      });
    };

    configure();
    root.render(<CoreScene target={view} {...latest.current} />);

    const resize = () => {
      const rect = host.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      configure({
        width: rect.width,
        height: rect.height,
        top: rect.top,
        left: rect.left,
      });
    };

    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(host);

    return () => {
      observer.disconnect();
      root.unmount();
      rootRef.current = null;
      view.remove();
      built.renderer.dispose();
    };
  }, []);

  useEffect(() => {
    latest.current = { state, reducedMotion, audioLevel };
    rootRef.current?.render(
      <CoreScene
        target={hostRef.current?.querySelector("canvas") ?? null}
        state={state}
        reducedMotion={reducedMotion}
        audioLevel={audioLevel}
      />,
    );
  }, [state, reducedMotion, audioLevel]);

  const halo = HALO_BY_STATE[state];

  return (
    <div
      aria-hidden="true"
      className={[
        "pointer-events-none relative aspect-square transition-[width,height] duration-500 ease-out",
        compact
          ? "shrink-0 w-16 h-16 sm:w-[74px] sm:h-[74px]"
          : "min-h-[88px] max-h-[min(70vw,34dvh,300px)] flex-1 basis-[300px] max-w-[min(70vw,34dvh,300px)]",
      ].join(" ")}
    >
      {/* Tasteful ambient glow tied directly to the active assistant state */}
      <div
        className={[
          "absolute inset-[8%] rounded-full blur-3xl transition-colors duration-700",
          !reducedMotion && state !== "idle" ? "animate-jarvis-breathe" : "",
        ].join(" ")}
        style={{
          background: `radial-gradient(circle at 50% 50%, ${halo} 0%, rgba(255,255,255,0) 70%)`,
        }}
      />
      <div ref={hostRef} className="relative h-full w-full" />
      {unavailable ? (
        <div className="absolute inset-0 grid place-items-center">
          <div
            className="h-[54%] w-[54%] rounded-full border border-[#E5E5E2] transition-colors duration-500"
            style={{
              background: `radial-gradient(circle at 38% 35%, ${halo}, rgba(247,247,245,0.95))`,
            }}
          />
        </div>
      ) : null}
    </div>
  );
}
