"use client";

import { useCallback, useLayoutEffect, useRef } from "react";

/** La función memorizada captura la última edición. Devuelve false si hay que reintentar. */
export function usePendingSave(save: (() => boolean) | null) {
  const pending = useRef<(() => boolean) | null>(null);
  const discard = useCallback(() => { pending.current = null; }, []);
  const flush = useCallback(() => {
    const write = pending.current;
    if (!write) return true;
    if (!write()) return false;
    if (pending.current === write) pending.current = null;
    return true;
  }, []);

  useLayoutEffect(() => {
    pending.current = save;
    if (!save) return;
    const timer = window.setTimeout(flush, 400);
    return () => window.clearTimeout(timer);
  }, [save, flush]);

  // Separado del temporizador para no escribir en cada pulsación.
  useLayoutEffect(() => {
    const hide = () => {
      if (document.visibilityState === "hidden") flush();
    };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", flush);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, [flush]);
  return { flush, discard };
}
