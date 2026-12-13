"use client";

import { useCallback, useEffect, useLayoutEffect } from "react";
import { Moon, Sun } from "lucide-react";
import { THEME_STORAGE_KEY } from "./theme-script";

type Theme = "light" | "dark";

function systemTheme(): Theme {
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function storedTheme(): Theme | null {
  try {
    const value = localStorage.getItem(THEME_STORAGE_KEY);
    return value === "light" || value === "dark" ? value : null;
  } catch {
    return null;
  }
}

function applyTheme(theme: Theme): void {
  const root = document.documentElement;
  root.setAttribute("data-theme", theme);
  root.setAttribute("data-js", "");
}

/**
 * Interruptor de modo claro / oscuro.
 * Sin elección guardada se sigue la preferencia del sistema (también si
 * cambia con la página abierta). Al pulsar, la elección se guarda.
 */
export function ThemeToggle() {
  // En desarrollo React vuelve a montar la página y borra los atributos que
  // puso el script inicial: se vuelven a aplicar antes de pintar.
  useLayoutEffect(() => {
    applyTheme(storedTheme() ?? systemTheme());
  }, []);

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => {
      if (storedTheme() === null) applyTheme(systemTheme());
    };
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  const toggle = useCallback(() => {
    const current = document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
    const next: Theme = current === "dark" ? "light" : "dark";
    applyTheme(next);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // Sin almacenamiento (modo privado estricto): el cambio vale para esta visita.
    }
  }, []);

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label="Cambiar entre modo claro y modo oscuro"
      title="Modo claro / oscuro"
      className="inline-flex size-12 items-center justify-center rounded-control text-muted-foreground transition-colors hover:bg-muted hover:text-foreground active:scale-95"
    >
      {/* Se enseña el modo al que se cambia: luna en claro, sol en oscuro. */}
      <Moon aria-hidden className="size-5 dark:hidden" />
      <Sun aria-hidden className="hidden size-5 dark:block" />
    </button>
  );
}
