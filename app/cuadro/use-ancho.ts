"use client";

import { useEffect, useState, type RefObject } from "react";

/**
 * Ancho de un elemento, al día cuando cambia (al girar el móvil o cambiar el
 * tamaño de la ventana). Mientras el elemento está escondido se queda con el
 * último ancho que tuvo; `initial` vale hasta que se mide por primera vez.
 */
export function useElementWidth(ref: RefObject<HTMLElement | null>, initial: number): number {
  const [width, setWidth] = useState(initial);
  useEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const next = Math.round(entries[entries.length - 1].contentRect.width);
      if (next > 0) setWidth(next);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}
