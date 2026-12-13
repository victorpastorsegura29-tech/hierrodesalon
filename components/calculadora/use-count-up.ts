"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Hace que una cifra "cuente" hasta su nuevo valor en lugar de saltar.
 * Con el movimiento reducido en el sistema, el valor cambia de golpe.
 */
export function useCountUp(target: number, durationMs = 320): number {
  const [display, setDisplay] = useState(target);
  const currentRef = useRef(target);

  useEffect(() => {
    const from = currentRef.current;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const duration = reduceMotion || !Number.isFinite(from) || !Number.isFinite(target) ? 0 : durationMs;
    const start = performance.now();
    let frame = 0;

    const tick = (now: number) => {
      const progress = duration === 0 ? 1 : Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3); // frena al llegar
      const value = progress === 1 ? target : from + (target - from) * eased;
      currentRef.current = value;
      setDisplay(value);
      if (progress < 1) frame = requestAnimationFrame(tick);
    };

    if (from !== target) frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, durationMs]);

  return display;
}
