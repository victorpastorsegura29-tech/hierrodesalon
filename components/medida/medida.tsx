"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { countError, countUse, flushMetrics } from "@/lib/medida/cliente";

/** Páginas que son una herramienta: en ellas se cuenta si alguien llega a usarla. */
const TOOL = /^\/(electricidad|ict)\/.|^\/(planos|cuadro|documentos|presupuesto|partes|acta-pruebas|agenda)(\/|$)/;

/**
 * ¿Es un fallo de la web? No lo son los de fuera (extensiones, traductores, lo
 * que inyectan algunas apps al abrir un enlace) ni los avisos que no rompen nada.
 */
function isOurs(error: unknown, source = ""): boolean {
  const { name, message, stack } = (typeof error === "object" && error !== null ? error : {}) as { name?: unknown; message?: unknown; stack?: unknown };
  if (name === "AbortError" || name === "NotAllowedError") return false;
  if (typeof message === "string" && /ResizeObserver loop/.test(message)) return false;
  const trace = typeof stack === "string" ? stack : "";
  if (/(chrome|moz|safari-web)-extension:/.test(source + trace)) return false;
  return source.startsWith(window.location.origin) || trace.includes(window.location.origin);
}

/** Cuenta el uso de la web y recoge los fallos (lib/medida). Va en todas las páginas y no pinta nada. */
export function Medida() {
  const pathname = usePathname();

  useEffect(() => {
    countUse("ver", pathname);
    if (!TOOL.test(pathname)) return;
    const used = (event: Event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target?.closest("#contenido")) return;
      if (event.type === "click" && !target.closest("button, canvas, svg, label, summary, [role='button']")) return;
      countUse("usar", pathname);
      stop();
    };
    const stop = () => {
      for (const type of ["input", "change", "click"]) document.removeEventListener(type, used, true);
    };
    for (const type of ["input", "change", "click"]) document.addEventListener(type, used, { capture: true, passive: true });
    return stop;
  }, [pathname]);

  useEffect(() => {
    const onError = (event: ErrorEvent) => {
      if (event.error && isOurs(event.error, event.filename)) countError(event.error);
    };
    const onRejection = (event: PromiseRejectionEvent) => {
      // Sin traza no se sabe de dónde viene: suele ser una petición sin cobertura
      if (event.reason instanceof Error && !(event.reason instanceof TypeError && /fetch|network|load failed/i.test(event.reason.message)) && isOurs(event.reason)) {
        countError(event.reason);
      }
    };
    const onHidden = () => {
      if (document.visibilityState === "hidden") flushMetrics();
    };
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    window.addEventListener("online", flushMetrics);
    window.addEventListener("pagehide", flushMetrics);
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
      window.removeEventListener("online", flushMetrics);
      window.removeEventListener("pagehide", flushMetrics);
      document.removeEventListener("visibilitychange", onHidden);
    };
  }, []);

  return null;
}
