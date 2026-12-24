"use client";

import { useEffect } from "react";

/** Lo que tarda en volver a abrirse al levantar el dedo: así un toque corto también se ve. */
const REOPEN_MS = 450;

/**
 * Cierra el contacto que está debajo del dedo. Los contactos de los índices
 * están abiertos y con ratón o teclado se cierran solo con CSS; en una pantalla
 * táctil no hay «pasar por encima», así que aquí se marca con `data-touched` el
 * circuito que se toca o por el que pasa el dedo (app/globals.css).
 */
export function TouchContacts() {
  useEffect(() => {
    let current: Element | null = null;
    let timer = 0;

    const release = () => {
      window.clearTimeout(timer);
      current?.removeAttribute("data-touched");
      current = null;
    };
    const follow = (event: TouchEvent) => {
      const touch = event.touches[0];
      if (!touch) return;
      const circuit = document.elementFromPoint(touch.clientX, touch.clientY)?.closest(".circuit-link") ?? null;
      window.clearTimeout(timer);
      if (circuit === current) return;
      release();
      current = circuit;
      current?.setAttribute("data-touched", "");
    };
    const lift = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(release, REOPEN_MS);
    };

    const passive = { passive: true };
    document.addEventListener("touchstart", follow, passive);
    document.addEventListener("touchmove", follow, passive);
    document.addEventListener("touchend", lift, passive);
    document.addEventListener("touchcancel", lift, passive);
    // Al volver atrás, la página puede salir tal como se dejó
    window.addEventListener("pagehide", release);
    return () => {
      release();
      document.removeEventListener("touchstart", follow);
      document.removeEventListener("touchmove", follow);
      document.removeEventListener("touchend", lift);
      document.removeEventListener("touchcancel", lift);
      window.removeEventListener("pagehide", release);
    };
  }, []);
  return null;
}
