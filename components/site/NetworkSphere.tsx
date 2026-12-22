"use client";

import { useEffect, useRef } from "react";

/**
 * A restrained, monochrome particle sphere.
 * Points sit on a Fibonacci-distributed sphere, are projected with a little
 * perspective, and are joined to their nearest neighbours by thin lines.
 */

type Node = { x: number; y: number; z: number; hub: boolean };
type Edge = [number, number];

const POINT_COUNT = 260;
const NEIGHBOUR_DISTANCE = 0.3;
const TILT = -0.32;
const PERSPECTIVE = 2.4;
const SPIN_SPEED = 0.0021; // radians per 16.7ms
const EDGE_RGB = "11, 11, 12";
const DOT_RGB = "17, 17, 19";

function buildNodes(count: number): Node[] {
  const nodes: Node[] = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i += 1) {
    const y = 1 - (i / (count - 1)) * 2;
    const radius = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = golden * i;
    nodes.push({
      x: Math.cos(theta) * radius,
      y,
      z: Math.sin(theta) * radius,
      hub: i % 19 === 0,
    });
  }
  return nodes;
}

function buildEdges(nodes: Node[], maxDistance: number): Edge[] {
  const edges: Edge[] = [];
  const maxSquared = maxDistance * maxDistance;
  for (let i = 0; i < nodes.length; i += 1) {
    for (let j = i + 1; j < nodes.length; j += 1) {
      const dx = nodes[i].x - nodes[j].x;
      const dy = nodes[i].y - nodes[j].y;
      const dz = nodes[i].z - nodes[j].z;
      if (dx * dx + dy * dy + dz * dz <= maxSquared) edges.push([i, j]);
    }
  }
  return edges;
}

const NODES = buildNodes(POINT_COUNT);
const EDGES = buildEdges(NODES, NEIGHBOUR_DISTANCE);

export default function NetworkSphere({ className }: { className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext("2d");
    if (!context) return;

    const reduceMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;

    let width = 0;
    let height = 0;
    let angle = -0.6;
    let frame = 0;
    let visible = true;
    let lastTime = 0;

    const projected = new Float32Array(NODES.length * 3); // x, y, depth

    const resize = () => {
      const bounds = canvas.getBoundingClientRect();
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      width = Math.max(1, Math.round(bounds.width));
      height = Math.max(1, Math.round(bounds.height));
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
    };

    const draw = () => {
      const centreX = width / 2;
      const centreY = height / 2;
      const radius = Math.min(width, height) * 0.46;

      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      const cosB = Math.cos(TILT);
      const sinB = Math.sin(TILT);

      context.clearRect(0, 0, width, height);

      for (let i = 0; i < NODES.length; i += 1) {
        const node = NODES[i];
        const xr = node.x * cosA - node.z * sinA;
        const zr = node.x * sinA + node.z * cosA;
        const yr = node.y * cosB - zr * sinB;
        const zrr = node.y * sinB + zr * cosB;
        const scale = PERSPECTIVE / (PERSPECTIVE - zrr);
        projected[i * 3] = centreX + xr * radius * scale;
        projected[i * 3 + 1] = centreY + yr * radius * scale;
        projected[i * 3 + 2] = (zrr + 1) / 2;
      }

      context.lineCap = "round";
      for (let e = 0; e < EDGES.length; e += 1) {
        const a = EDGES[e][0];
        const b = EDGES[e][1];
        const depth = (projected[a * 3 + 2] + projected[b * 3 + 2]) / 2;
        const alpha = 0.035 + 0.16 * depth * depth;
        context.strokeStyle = `rgba(${EDGE_RGB}, ${alpha.toFixed(3)})`;
        context.lineWidth = 0.5 + 0.45 * depth;
        context.beginPath();
        context.moveTo(projected[a * 3], projected[a * 3 + 1]);
        context.lineTo(projected[b * 3], projected[b * 3 + 1]);
        context.stroke();
      }

      for (let i = 0; i < NODES.length; i += 1) {
        const depth = projected[i * 3 + 2];
        const alpha = 0.14 + 0.66 * depth * depth;
        const size = (NODES[i].hub ? 1.75 : 1) * (0.75 + 1.5 * depth);
        context.fillStyle = `rgba(${DOT_RGB}, ${alpha.toFixed(3)})`;
        context.beginPath();
        context.arc(
          projected[i * 3],
          projected[i * 3 + 1],
          size,
          0,
          Math.PI * 2,
        );
        context.fill();
      }
    };

    const tick = (time: number) => {
      if (lastTime === 0) lastTime = time;
      const elapsed = Math.min(time - lastTime, 64);
      lastTime = time;
      angle += SPIN_SPEED * (elapsed / 16.667);
      draw();
      frame = window.requestAnimationFrame(tick);
    };

    const start = () => {
      if (frame || reduceMotion) return;
      lastTime = 0;
      frame = window.requestAnimationFrame(tick);
    };

    const stop = () => {
      if (!frame) return;
      window.cancelAnimationFrame(frame);
      frame = 0;
    };

    resize();
    draw();
    if (!reduceMotion) start();

    const resizeObserver = new ResizeObserver(() => {
      resize();
      draw();
    });
    resizeObserver.observe(canvas);

    const intersectionObserver = new IntersectionObserver(
      (entries) => {
        visible = entries[0]?.isIntersecting ?? true;
        if (visible && !document.hidden) start();
        else stop();
      },
      { threshold: 0.01 },
    );
    intersectionObserver.observe(canvas);

    const onVisibilityChange = () => {
      if (document.hidden) stop();
      else if (visible) start();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      stop();
      resizeObserver.disconnect();
      intersectionObserver.disconnect();
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      role="presentation"
      className={className ?? "block h-full w-full"}
    />
  );
}
