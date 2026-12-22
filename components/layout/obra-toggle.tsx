"use client";

import { useLayoutEffect } from "react";
import { HardHat } from "lucide-react";
import { cn } from "@/lib/utils";
import { OBRA_STORAGE_KEY, setObraMode, useObraMode } from "./obra-mode";

/** Botón de la cabecera para poner o quitar el modo obra. */
export function ObraToggle({ className, labeled = false }: { className?: string; labeled?: boolean }) {
  const on = useObraMode();
  // En desarrollo React vuelve a montar la página y puede borrar el atributo del script inicial
  useLayoutEffect(() => {
    try {
      if (localStorage.getItem(OBRA_STORAGE_KEY) === "1") document.documentElement.setAttribute("data-obra", "");
    } catch {
      // Sin almacenamiento: nada que recuperar
    }
  }, []);
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={on ? "Quitar el modo obra" : "Poner el modo obra: más contraste y botones grandes"}
      title={on ? "Quitar el modo obra" : "Modo obra: más contraste y botones grandes"}
      onClick={() => setObraMode(!on)}
      className={cn(
        "inline-flex size-12 items-center justify-center rounded-control text-foreground transition-colors hover:bg-muted active:scale-95",
        labeled && "h-auto min-h-14 w-full justify-start gap-3 border border-border px-3 py-2 text-left",
        on && "bg-accent text-accent-foreground hover:bg-accent-hover",
        className,
      )}
    >
      <HardHat aria-hidden className="size-5 shrink-0" />
      {labeled && (
        <span className="flex flex-1 flex-col items-start">
          <span className="font-semibold">Modo obra · {on ? "Activado" : "Desactivado"}</span>
          <span className="text-xs">Más contraste y controles grandes</span>
        </span>
      )}
    </button>
  );
}

