"use client";

import { useEffect, useRef, useState } from "react";
import { BUBBLE_PATH, WAVE_PATH } from "@/components/brand/logo";

/**
 * Should this device get the live 3D scene? No for reduced motion, data saver,
 * no WebGL, or a weak device (few cores or little memory). Exported for tests.
 */
export function canRun3d(env: {
  reducedMotion: boolean;
  saveData?: boolean;
  cores?: number;
  memoryGb?: number;
  webgl: boolean;
}): boolean {
  if (env.reducedMotion || env.saveData || !env.webgl) return false;
  if (env.cores !== undefined && env.cores < 4) return false;
  if (env.memoryGb !== undefined && env.memoryGb < 4) return false;
  return true;
}

function hasWebgl(): boolean {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") ?? c.getContext("webgl"));
  } catch {
    return false;
  }
}

/** The still picture: shown first, and kept on devices that skip the 3D scene. */
function Poster() {
  return (
    <svg viewBox="0 0 400 400" className="h-full w-full" aria-hidden="true">
      <defs>
        <radialGradient id="rb-orb" cx="50%" cy="50%" r="50%">
          <stop offset="0" stopColor="#eafff8" />
          <stop offset="0.3" stopColor="#14d3a8" stopOpacity="0.8" />
          <stop offset="1" stopColor="#14d3a8" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="rb-glass" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#12c2e9" stopOpacity="0.55" />
          <stop offset="1" stopColor="#3ee07a" stopOpacity="0.25" />
        </linearGradient>
      </defs>
      <ellipse cx="200" cy="215" rx="170" ry="52" fill="none" stroke="#14d3a8" strokeOpacity="0.35" transform="rotate(-12 200 215)" />
      <g transform="translate(70 70) scale(3)" opacity="0.95">
        <path d={BUBBLE_PATH} fill="url(#rb-glass)" stroke="#bff7e6" strokeOpacity="0.5" strokeWidth="0.6" />
        <path d={WAVE_PATH} fill="none" stroke="#eafff8" strokeWidth="2.5" strokeLinecap="round" />
      </g>
      <g transform="translate(250 220) scale(1.6) scale(-1 1) translate(-64 0)" opacity="0.8">
        <path d={BUBBLE_PATH} fill="url(#rb-glass)" stroke="#bff7e6" strokeOpacity="0.4" strokeWidth="0.8" />
      </g>
      <circle cx="330" cy="90" r="34" fill="url(#rb-orb)" />
      <circle cx="60" cy="230" r="26" fill="url(#rb-orb)" />
      <circle cx="210" cy="345" r="20" fill="url(#rb-orb)" />
    </svg>
  );
}

export function HeroScene() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [live, setLive] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
    const ok = canRun3d({
      reducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
      saveData: nav.connection?.saveData,
      cores: nav.hardwareConcurrency,
      memoryGb: nav.deviceMemory,
      webgl: hasWebgl(),
    });
    if (!ok) return;

    let cancelled = false;
    let cleanup: (() => void) | undefined;
    // Start after the page is idle (Safari has no requestIdleCallback).
    const idle = (cb: () => void) =>
      typeof window.requestIdleCallback === "function" ? window.requestIdleCallback(cb, { timeout: 2500 }) : setTimeout(cb, 600);

    idle(async () => {
      try {
        const { createHeroScene } = await import("./scene3d");
        if (cancelled) return;
        const handle = createHeroScene(canvas, { dpr: window.devicePixelRatio || 1 });
        handle.resize();
        const ro = new ResizeObserver(() => handle.resize());
        ro.observe(canvas);
        // Only animate while the hero is on screen and the tab is visible.
        let onScreen = true;
        const sync = () => (onScreen && !document.hidden ? handle.start() : handle.stop());
        const io = new IntersectionObserver(([e]) => {
          onScreen = e.isIntersecting;
          sync();
        });
        io.observe(canvas);
        document.addEventListener("visibilitychange", sync);
        sync();
        setLive(true);
        cleanup = () => {
          io.disconnect();
          ro.disconnect();
          document.removeEventListener("visibilitychange", sync);
          handle.dispose();
        };
      } catch {
        // WebGL failed to start: the still picture stays.
      }
    });

    return () => {
      cancelled = true;
      cleanup?.();
    };
  }, []);

  return (
    <div className="relative aspect-square w-full max-w-[34rem]">
      <div className="pointer-events-none absolute inset-[12%] rounded-full bg-rb-teal/25 blur-3xl rb-pulse" />
      <div className={`absolute inset-0 transition-opacity duration-700 ${live ? "opacity-0" : "opacity-100"}`}>
        <Poster />
      </div>
      <canvas ref={canvasRef} className={`absolute inset-0 h-full w-full ${live ? "rb-scene-in" : "opacity-0"}`} aria-hidden="true" />
    </div>
  );
}
