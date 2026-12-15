"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

type LoadState = "idle" | "loading" | "done";

/** Retraso antes de enseñar la línea: si la página llega antes, no se ve nada. */
const SHOW_AFTER_MS = 150;
/** Si la navegación no termina (error, se cancela), la línea se quita sola. */
const GIVE_UP_AFTER_MS = 10_000;

/** Enlace interno a otra página que Next abrirá sin recargar. Devuelve su ruta. */
function internalTarget(event: MouseEvent): string | null {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null;
  const anchor = (event.target as Element | null)?.closest?.("a[href]");
  if (!(anchor instanceof HTMLAnchorElement)) return null;
  if (anchor.target && anchor.target !== "_self") return null;
  if (anchor.hasAttribute("download")) return null;
  const url = new URL(anchor.href, window.location.href);
  if (url.origin !== window.location.origin) return null;
  if (url.pathname === window.location.pathname) return null; // misma página (anclas, filtros)
  return url.pathname;
}

/**
 * Línea de carga de 2 px en el color del foco que avanza bajo la cabecera
 * mientras llega la página nueva. Solo aparece si la carga pasa de 150 ms; al
 * llegar, se completa y se apaga.
 */
export function LoadLine({ compact = false }: { compact?: boolean }) {
  const pathname = usePathname();
  const [state, setState] = useState<LoadState>("idle");
  const [seenPath, setSeenPath] = useState(pathname);
  const showTimer = useRef<number | undefined>(undefined);
  const giveUpTimer = useRef<number | undefined>(undefined);

  // La página nueva ya está: la línea se completa (si llegó a verse).
  if (seenPath !== pathname) {
    setSeenPath(pathname);
    if (state === "loading") setState("done");
  }

  useEffect(() => {
    window.clearTimeout(showTimer.current);
    window.clearTimeout(giveUpTimer.current);
  }, [pathname]);

  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      const target = internalTarget(event);
      if (!target) return;
      window.clearTimeout(showTimer.current);
      window.clearTimeout(giveUpTimer.current);
      showTimer.current = window.setTimeout(() => {
        if (window.location.pathname === target) return; // ya ha llegado
        setState("loading");
        giveUpTimer.current = window.setTimeout(() => setState("idle"), GIVE_UP_AFTER_MS);
      }, SHOW_AFTER_MS);
    };
    document.addEventListener("click", onClick);
    return () => {
      document.removeEventListener("click", onClick);
      window.clearTimeout(showTimer.current);
      window.clearTimeout(giveUpTimer.current);
    };
  }, []);

  useEffect(() => {
    if (state !== "done") return;
    const timer = window.setTimeout(() => setState("idle"), 400);
    return () => window.clearTimeout(timer);
  }, [state]);

  return (
    <span
      aria-hidden
      data-state={state === "idle" ? undefined : state}
      className={cn(
        "load-line pointer-events-none absolute inset-x-0 top-[calc(4rem-2px)] z-10 h-0.5 bg-ring",
        compact && "-translate-y-3",
      )}
    />
  );
}
