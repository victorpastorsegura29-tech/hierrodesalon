"use client";

import { useEffect, useLayoutEffect, useState, type RefObject } from "react";

/**
 * Ancho de un elemento, al día cuando cambia (al girar el móvil o cambiar el
 * tamaño de la ventana). Mientras el elemento está escondido se queda con el
 * último ancho que tuvo; `initial` vale hasta que se mide por primera vez.
 * `mounted` avisa de que el elemento, que no estaba al principio, ya está.
 */
export function useElementWidth(ref: RefObject<HTMLElement | null>, initial: number, mounted = true): number {
  const [width, setWidth] = useState(initial);
  // La primera medida, antes de pintar: si no, el dibujo saldría un instante con otro reparto
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const { paddingLeft, paddingRight } = getComputedStyle(element);
    const next = Math.round(element.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight));
    if (next > 0) setWidth(next);
  }, [ref, mounted]);
  useEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const next = Math.round(entries[entries.length - 1].contentRect.width);
      if (next > 0) setWidth(next);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref, mounted]);
  return width;
}
