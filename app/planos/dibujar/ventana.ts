"use client";

import { useSyncExternalStore } from "react";

// Alto que queda a la vista. En el móvil, el teclado tapa media pantalla sin
// que la página se entere: esto dice cuánto queda y dónde empieza.

export interface VisibleArea {
  top: number;
  height: number;
  /** El teclado está fuera. */
  keyboard: boolean;
}

let last: VisibleArea = { top: 0, height: 0, keyboard: false };

function measure(): VisibleArea {
  const visual = window.visualViewport;
  const zoomed = visual !== null && Math.abs(visual.scale - 1) > 0.01;
  const height = Math.round(visual && !zoomed ? visual.height : window.innerHeight);
  const top = Math.round(visual && !zoomed ? visual.offsetTop : 0);
  const keyboard = height < window.innerHeight * 0.78;
  if (last.height !== height || last.top !== top || last.keyboard !== keyboard) last = { top, height, keyboard };
  return last;
}

function subscribe(listener: () => void): () => void {
  const visual = window.visualViewport;
  window.addEventListener("resize", listener);
  visual?.addEventListener("resize", listener);
  visual?.addEventListener("scroll", listener);
  return () => {
    window.removeEventListener("resize", listener);
    visual?.removeEventListener("resize", listener);
    visual?.removeEventListener("scroll", listener);
  };
}

const SERVER: VisibleArea = { top: 0, height: 0, keyboard: false };

export const useVisibleArea = (): VisibleArea => useSyncExternalStore(subscribe, measure, () => SERVER);
