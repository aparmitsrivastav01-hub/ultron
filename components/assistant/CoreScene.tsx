"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";

import type { AssistantState } from "@/lib/assistant/types";

interface CoreSceneProps {
  /** The visible 2D canvas the offscreen WebGL frame is copied into. */
  target: HTMLCanvasElement | null;
  state: AssistantState;
  reducedMotion: boolean;
  /** Optional real-time normalized microphone amplitude (0..1). */
  audioLevel?: number;
}

/** Deterministic pseudo-random source so the sculpture is identical every load. */
function makeRandom(seed: number) {
  let value = seed >>> 0;
  return () => {
    value += 0x6d2b79f5;
    let t = value;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A sculpted fibonacci sphere shell designed for a dark obsidian surface.
 * Uses neutral brightness vertex colors so state tinting can blend cleanly
 * through the material color without re-building geometry per frame.
 */
function buildShell(count: number, radius: number): THREE.BufferGeometry {
  const random = makeRandom(20260121);
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);

  const golden = Math.PI * (3 - Math.sqrt(5));
  const shadow = new THREE.Color("#131316");
  const mid = new THREE.Color("#5a5a60");
  const highlight = new THREE.Color("#bdbdb8");
  const scratch = new THREE.Color();

  for (let i = 0; i < count; i += 1) {
    const t = (i + 0.5) / count;
    const y = 1 - 2 * t;
    const planar = Math.sqrt(Math.max(0, 1 - y * y));
    const angle = i * golden;

    const swell = 1 + 0.026 * Math.sin(angle * 3.1) + (random() - 0.5) * 0.018;
    const r = radius * swell;

    const x = Math.cos(angle) * planar * r;
    const z = Math.sin(angle) * planar * r;
    const yy = y * r;

    positions[i * 3] = x;
    positions[i * 3 + 1] = yy;
    positions[i * 3 + 2] = z;

    const front = (z / radius + 1) / 2;
    const crown = (yy / radius + 1) / 2;
    const shade = THREE.MathUtils.clamp(
      0.22 + crown * 0.42 + front * 0.36 + (random() - 0.5) * 0.14,
      0,
      1,
    );

    if (shade < 0.5) scratch.copy(shadow).lerp(mid, shade / 0.5);
    else scratch.copy(mid).lerp(highlight, (shade - 0.5) / 0.5);

    colors[i * 3] = scratch.r;
    colors[i * 3 + 1] = scratch.g;
    colors[i * 3 + 2] = scratch.b;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return geometry;
}

/** A single ring of beads sitting on an orbit. */
function buildOrbitBeads(
  radius: number,
  count: number,
  seed: number,
): THREE.BufferGeometry {
  const random = makeRandom(seed);
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const dim = new THREE.Color("#2b2b2f");
  const bright = new THREE.Color("#a8a8a4");
  const scratch = new THREE.Color();

  for (let i = 0; i < count; i += 1) {
    const angle = (i / count) * Math.PI * 2;
    positions[i * 3] = Math.cos(angle) * radius;
    positions[i * 3 + 1] = (random() - 0.5) * 0.015;
    positions[i * 3 + 2] = Math.sin(angle) * radius;

    scratch.copy(dim).lerp(bright, Math.pow(random(), 0.7));
    colors[i * 3] = scratch.r;
    colors[i * 3 + 1] = scratch.g;
    colors[i * 3 + 2] = scratch.b;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return geometry;
}

interface Orbit {
  group: THREE.Group;
  speed: number;
  phase: number;
  ringMat: THREE.MeshBasicMaterial;
  beadMat: THREE.PointsMaterial;
}

interface Assembly {
  root: THREE.Group;
  shell: THREE.Points;
  shellMat: THREE.PointsMaterial;
  inner: THREE.Points;
  innerMat: THREE.PointsMaterial;
  lattice: THREE.LineSegments;
  latticeMat: THREE.LineBasicMaterial;
  coreSphere: THREE.Mesh;
  coreMat: THREE.MeshBasicMaterial;
  orbits: Orbit[];
  disposables: Array<{ dispose: () => void }>;
}

/** Builds the sculpture once, imperatively, so nothing re-creates per frame. */
function buildAssembly(): Assembly {
  const disposables: Array<{ dispose: () => void }> = [];
  const root = new THREE.Group();

  // Soft translucent inner core giving depth without harsh glow.
  const coreGeom = new THREE.SphereGeometry(0.62, 32, 32);
  const coreMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color("#0b0b0c"),
    transparent: true,
    opacity: 0.08,
    depthWrite: false,
  });
  const coreSphere = new THREE.Mesh(coreGeom, coreMat);
  root.add(coreSphere);
  disposables.push(coreGeom, coreMat);

  const shellGeometry = buildShell(2600, 1.36);
  const shellMat = new THREE.PointsMaterial({
    color: new THREE.Color("#3a3a40"),
    size: 0.022,
    sizeAttenuation: true,
    vertexColors: true,
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
  });
  const shell = new THREE.Points(shellGeometry, shellMat);
  root.add(shell);
  disposables.push(shellGeometry, shellMat);

  // Counter-rotating inner shell for volumetric parallax.
  const innerGeometry = buildShell(950, 0.92);
  const innerMat = new THREE.PointsMaterial({
    color: new THREE.Color("#2b2b2f"),
    size: 0.017,
    sizeAttenuation: true,
    vertexColors: true,
    transparent: true,
    opacity: 0.5,
    depthWrite: false,
  });
  const inner = new THREE.Points(innerGeometry, innerMat);
  root.add(inner);
  disposables.push(innerGeometry, innerMat);

  // Fine geodesic lattice.
  const latticeGeometry = new THREE.WireframeGeometry(
    new THREE.IcosahedronGeometry(1.08, 1),
  );
  const latticeMat = new THREE.LineBasicMaterial({
    color: new THREE.Color("#cfcfca"),
    transparent: true,
    opacity: 0.6,
  });
  const lattice = new THREE.LineSegments(latticeGeometry, latticeMat);
  root.add(lattice);
  disposables.push(latticeGeometry, latticeMat);

  const orbitSpecs = [
    { radius: 1.94, tiltX: Math.PI / 2.65, tiltZ: 0.24, speed: 0.17, tube: 0.004, beads: 84 },
    { radius: 2.28, tiltX: Math.PI / 2.08, tiltZ: -0.48, speed: -0.11, tube: 0.0032, beads: 112 },
    { radius: 2.62, tiltX: Math.PI / 3.15, tiltZ: 0.7, speed: 0.075, tube: 0.0028, beads: 140 },
  ];

  const orbits: Orbit[] = orbitSpecs.map((spec, index) => {
    const group = new THREE.Group();
    group.rotation.x = spec.tiltX;
    group.rotation.z = spec.tiltZ;

    const ringGeometry = new THREE.TorusGeometry(spec.radius, spec.tube, 6, 220);
    const ringMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(index === 0 ? "#2b2b2f" : index === 1 ? "#8f8f8b" : "#bdbdb8"),
      transparent: true,
      opacity: index === 0 ? 0.58 : index === 1 ? 0.42 : 0.3,
    });
    const ring = new THREE.Mesh(ringGeometry, ringMat);
    ring.rotation.x = Math.PI / 2;
    group.add(ring);
    disposables.push(ringGeometry, ringMat);

    const beadGeometry = buildOrbitBeads(spec.radius, spec.beads, 991 + index * 37);
    const beadMat = new THREE.PointsMaterial({
      color: new THREE.Color("#5a5a60"),
      size: 0.025,
      sizeAttenuation: true,
      vertexColors: true,
      transparent: true,
      opacity: index === 0 ? 0.88 : 0.6,
      depthWrite: false,
    });
    const beads = new THREE.Points(beadGeometry, beadMat);
    group.add(beads);
    disposables.push(beadGeometry, beadMat);

    root.add(group);
    return { group, speed: spec.speed, phase: index * 1.7, ringMat, beadMat };
  });

  return {
    root,
    shell,
    shellMat,
    inner,
    innerMat,
    lattice,
    latticeMat,
    coreSphere,
    coreMat,
    orbits,
    disposables,
  };
}

interface StateProfile {
  energy: number;
  shellTint: string;
  accentTint: string;
  latticeOpacity: number;
  coreOpacity: number;
  ringScale: number;
}

const PROFILES: Record<AssistantState, StateProfile> = {
  idle: {
    energy: 0.32,
    shellTint: "#3a3a40",
    accentTint: "#6c6c72",
    latticeOpacity: 0.52,
    coreOpacity: 0.05,
    ringScale: 0.45,
  },
  listening: {
    energy: 1.05,
    shellTint: "#0b0b0c",
    accentTint: "#2b2b2f",
    latticeOpacity: 0.72,
    coreOpacity: 0.11,
    ringScale: 0.72,
  },
  thinking: {
    energy: 1.4,
    shellTint: "#131316",
    accentTint: "#2b2b2f",
    latticeOpacity: 0.78,
    coreOpacity: 0.09,
    ringScale: 0.76,
  },
  searching: {
    energy: 1.55,
    shellTint: "#0b0b0c",
    accentTint: "#3a3a40",
    latticeOpacity: 0.74,
    coreOpacity: 0.1,
    ringScale: 0.78,
  },
  reading: {
    energy: 0.95,
    shellTint: "#2b2b2f",
    accentTint: "#5a5a60",
    latticeOpacity: 0.68,
    coreOpacity: 0.08,
    ringScale: 0.64,
  },
  executing: {
    energy: 1.3,
    shellTint: "#0b0b0c",
    accentTint: "#2b2b2f",
    latticeOpacity: 0.72,
    coreOpacity: 0.1,
    ringScale: 0.7,
  },
  speaking: {
    energy: 0.92,
    shellTint: "#0b0b0c",
    accentTint: "#1f1f23",
    latticeOpacity: 0.66,
    coreOpacity: 0.12,
    ringScale: 0.68,
  },
  error: {
    energy: 0.22,
    shellTint: "#6c6c72",
    accentTint: "#8f8f8b",
    latticeOpacity: 0.42,
    coreOpacity: 0.06,
    ringScale: 0.34,
  },
};

function advanceAssembly(
  anim: Assembly,
  state: AssistantState,
  dt: number,
  t: number,
  energy: number,
  levelBoost: number,
  audioLevel: number,
  smooth: number,
  shellColor: THREE.Color,
  accentColor: THREE.Color,
  profile: StateProfile,
) {
  anim.root.rotation.y += dt * (0.12 + energy * 0.24);
  anim.root.rotation.x = Math.sin(t * 0.2) * 0.085;

  const breathAmp =
    state === "speaking"
      ? 0.035 + Math.sin(t * 6.5) * 0.015
      : state === "listening"
        ? 0.025 + audioLevel * 0.065
        : 0.015;
  const breath =
    1 + Math.sin(t * (1.05 + energy * 1.4)) * breathAmp * Math.min(1.4, energy);

  anim.shell.scale.setScalar(breath);
  anim.shellMat.color.copy(shellColor);
  anim.shellMat.size =
    0.022 + Math.sin(t * 2.2) * 0.0028 * Math.min(1.5, energy) + levelBoost * 0.008;

  anim.inner.rotation.y -= dt * (0.18 + energy * 0.48);
  anim.inner.rotation.z += dt * 0.05;
  anim.innerMat.color.copy(accentColor);

  anim.coreSphere.scale.setScalar(
    0.95 + Math.sin(t * (1.6 + energy)) * 0.09 + levelBoost * 0.25,
  );
  anim.coreMat.color.copy(accentColor);
  anim.coreMat.opacity += (profile.coreOpacity - anim.coreMat.opacity) * smooth;

  anim.lattice.rotation.y -= dt * (0.09 + energy * 0.28);
  anim.lattice.rotation.x = Math.cos(t * 0.18) * 0.12;
  anim.latticeMat.color.copy(accentColor);
  anim.latticeMat.opacity +=
    (profile.latticeOpacity - anim.latticeMat.opacity) * smooth;

  for (let i = 0; i < anim.orbits.length; i += 1) {
    const orbit = anim.orbits[i];
    orbit.group.rotation.y += dt * orbit.speed * (1 + energy * 2.1);
    orbit.group.rotation.x += Math.sin(t * 0.28 + orbit.phase) * dt * 0.04;
    orbit.ringMat.color.copy(accentColor);
    const targetRingOpacity =
      profile.ringScale * (i === 0 ? 1 : i === 1 ? 0.68 : 0.42);
    orbit.ringMat.opacity += (targetRingOpacity - orbit.ringMat.opacity) * smooth;
    orbit.beadMat.color.copy(shellColor);
  }
}

function blitCanvas(
  source: HTMLCanvasElement,
  destination: HTMLCanvasElement | null,
  contextRef: { current: { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null },
) {
  if (!destination) return;
  if (!contextRef.current || contextRef.current.canvas !== destination) {
    const ctx = destination.getContext("2d");
    if (!ctx) return;
    contextRef.current = { canvas: destination, ctx };
  }
  if (destination.width !== source.width || destination.height !== source.height) {
    destination.width = source.width;
    destination.height = source.height;
  }
  const { ctx } = contextRef.current;
  ctx.clearRect(0, 0, destination.width, destination.height);
  ctx.drawImage(source, 0, 0);
}

export default function CoreScene({
  target,
  state,
  reducedMotion,
  audioLevel = 0,
}: CoreSceneProps) {
  const { gl, scene, camera } = useThree();

  const assembly = useMemo(() => buildAssembly(), []);
  const assemblyRef = useRef<Assembly>(assembly);
  const targetRef = useRef<HTMLCanvasElement | null>(target);
  const clockRef = useRef(0);
  const energyRef = useRef(PROFILES.idle.energy);
  const shellColorRef = useRef(new THREE.Color(PROFILES.idle.shellTint));
  const accentColorRef = useRef(new THREE.Color(PROFILES.idle.accentTint));
  const targetShellColor = useRef(new THREE.Color(PROFILES.idle.shellTint));
  const targetAccentColor = useRef(new THREE.Color(PROFILES.idle.accentTint));
  const contextRef = useRef<{
    canvas: HTMLCanvasElement;
    ctx: CanvasRenderingContext2D;
  } | null>(null);
  const stateRef = useRef<AssistantState>(state);
  const motionRef = useRef(reducedMotion);
  const levelRef = useRef(audioLevel);

  useEffect(() => {
    assemblyRef.current = assembly;
    targetRef.current = target;
    stateRef.current = state;
    motionRef.current = reducedMotion;
    levelRef.current = audioLevel;
  }, [assembly, target, state, reducedMotion, audioLevel]);

  useEffect(() => {
    return () => {
      for (const item of assembly.disposables) item.dispose();
    };
  }, [assembly]);

  useFrame((_, delta) => {
    const isReduced = motionRef.current;
    const dt = isReduced ? 0 : Math.min(delta, 0.05);
    const activeState = stateRef.current;
    const profile = PROFILES[activeState];
    const smooth = Math.min(1, isReduced ? 1 : dt * 3.8);

    const levelBoost = activeState === "listening" ? levelRef.current * 0.65 : 0;

    energyRef.current +=
      (profile.energy + levelBoost - energyRef.current) * smooth;

    targetShellColor.current.set(profile.shellTint);
    targetAccentColor.current.set(profile.accentTint);
    shellColorRef.current.lerp(targetShellColor.current, smooth);
    accentColorRef.current.lerp(targetAccentColor.current, smooth);

    clockRef.current += dt;

    advanceAssembly(
      assemblyRef.current,
      activeState,
      dt,
      clockRef.current,
      energyRef.current,
      levelBoost,
      levelRef.current,
      smooth,
      shellColorRef.current,
      accentColorRef.current,
      profile,
    );

    gl.render(scene, camera);
    blitCanvas(gl.domElement, targetRef.current, contextRef);
  }, 1);

  return <primitive object={assembly.root} />;
}
