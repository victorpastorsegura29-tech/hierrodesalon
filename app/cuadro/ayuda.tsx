"use client";

// La barra de debajo del dibujo, igual en el esquema que en 3D: qué está
// pasando y, al alcance del dedo, el botón que toca ahora.

import type { ReactNode } from "react";
import { Plug, Route, Trash2 } from "lucide-react";
import type { HelpLine } from "@/lib/cuadro/ayuda";
import { cn } from "@/lib/utils";
import { toolButton, toolButtonPrimary } from "./estilos";

const ACTIONS: Record<NonNullable<HelpLine["action"]>, { label: string; icon: ReactNode }> = {
  next: { label: "Siguiente cable", icon: <Route aria-hidden /> },
  place: { label: "Poner este cable", icon: <Plug aria-hidden /> },
  remove: { label: "Quitar cable", icon: <Trash2 aria-hidden /> },
};

const TONES: Record<HelpLine["tone"], string> = { plain: "text-foreground", ok: "font-medium text-ok-text", err: "font-medium text-bad-text" };

interface HelpBarProps {
  help: HelpLine;
  /** Pedir el siguiente cable, o poner el que se propone. */
  onNext: () => void;
  onRemoveWire: () => void;
  className?: string;
}

/** En los móviles estrechos el botón baja a otra línea para que la instrucción se lea entera. Repite lo que dice la pantalla de arriba, que en el móvil no se ve mientras se cablea; el lector de pantalla ya lo ha leído allí. */
export function HelpBar({ help, onNext, onRemoveWire, className }: HelpBarProps) {
  return (
    <div role="group" aria-label="Ayuda para cablear" className={cn("flex min-h-[3.875rem] flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2", className)}>
      <p aria-hidden className={cn("line-clamp-4 min-w-0 flex-[1_1_8rem] text-sm leading-snug", TONES[help.tone])}>
        {help.text}
      </p>
      {help.action ? (
        <button type="button" className={cn(toolButton, "max-sm:grow", help.action === "place" && toolButtonPrimary)} onClick={help.action === "remove" ? onRemoveWire : onNext}>
          {ACTIONS[help.action].icon}
          {ACTIONS[help.action].label}
        </button>
      ) : null}
    </div>
  );
}
