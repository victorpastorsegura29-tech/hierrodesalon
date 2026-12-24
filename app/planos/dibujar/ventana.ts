"use client";

import { useEffect, useSyncExternalStore, type RefObject } from "react";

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

/** Lo que se deja encima y debajo del campo en el que se escribe, en píxeles. Encima va su nombre. */
const FIELD_ROOM = { above: 30, below: 12 };

/** Con el teclado fuera queda poco panel: el campo en el que se escribe se trae a lo que se ve. Al irse, el panel vuelve a donde estaba. */
export function useFieldInView(panelRef: RefObject<HTMLElement | null>, { keyboard, height }: VisibleArea): void {
  useEffect(() => {
    const panel = panelRef.current;
    if (!keyboard || !panel) return;
    const before = panel.scrollTop;
    return () => {
      panel.scrollTop = before;
    };
  }, [panelRef, keyboard]);
  useEffect(() => {
    const [panel, field] = [panelRef.current, document.activeElement];
    if (!keyboard || !panel || !field?.matches("input, textarea") || !panel.contains(field)) return;
    const [frame, box] = [panel.getBoundingClientRect(), field.getBoundingClientRect()];
    const [over, under] = [frame.top + FIELD_ROOM.above - box.top, box.bottom - frame.bottom + FIELD_ROOM.below];
    if (under > 0) panel.scrollTop += under;
    else if (over > 0) panel.scrollTop -= over;
  }, [panelRef, keyboard, height]);
}
