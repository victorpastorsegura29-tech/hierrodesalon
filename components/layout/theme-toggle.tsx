"use client";

import { useCallback, useEffect, useLayoutEffect, type MouseEvent } from "react";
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

  const toggle = useCallback((event: MouseEvent<HTMLButtonElement>) => {
    const root = document.documentElement;
    const current = root.getAttribute("data-theme") === "dark" ? "dark" : "light";
    const next: Theme = current === "dark" ? "light" : "dark";
    const save = () => {
      try {
        localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch {
        // Sin almacenamiento (modo privado estricto): el cambio vale para esta visita.
      }
    };

    // El tema nuevo se abre en círculo desde el botón (480 ms). Sin la API o
    // con el movimiento reducido, cambia al instante.
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (typeof document.startViewTransition !== "function" || reduceMotion) {
      applyTheme(next);
      save();
      return;
    }

    const rect = event.currentTarget.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));

    // Mientras dura, la cabecera entra en el círculo con el resto de la página
    root.setAttribute("data-theme-switching", "");
    const transition = document.startViewTransition(() => applyTheme(next));
    save();
    transition.ready
      .then(() => {
        root.animate(
          { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
          { duration: 480, easing: "cubic-bezier(0.65, 0, 0.35, 1)", pseudoElement: "::view-transition-new(root)" },
        );
      })
      .catch(() => undefined);
    transition.finished.finally(() => root.removeAttribute("data-theme-switching"));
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
