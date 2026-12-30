"use client";

// Cómo se ve el cuadro: el esquema plano o el modelo en 3D. El 3D pesa
// (three.js), así que solo se descarga cuando alguien lo pide; después
// funciona también sin cobertura.

import { useEffect, useState, type ComponentType } from "react";
import type { Panel3DProps } from "./en-3d/cuadro-3d";
import { cn } from "@/lib/utils";

export type BoardView = "esquema" | "3d";

/** Clave del dispositivo con la vista elegida. */
export const BOARD_VIEW_KEY = "instalacalc.cuadro.vista";

/** Lo que se eligió la última vez en este dispositivo. */
export function readBoardView(): BoardView {
  try {
    return window.localStorage.getItem(BOARD_VIEW_KEY) === "3d" ? "3d" : "esquema";
  } catch {
    return "esquema";
  }
}

export function rememberBoardView(view: BoardView) {
  try {
    window.localStorage.setItem(BOARD_VIEW_KEY, view);
  } catch {
    // Sin sitio: la próxima vez se abre el esquema
  }
}

const CHOICES: ReadonlyArray<{ value: BoardView; label: string }> = [
  { value: "esquema", label: "Esquema" },
  { value: "3d", label: "En 3D" },
];

export function ViewSwitch({ value, onChange }: { value: BoardView; onChange: (view: BoardView) => void }) {
  return (
    <div role="radiogroup" aria-label="Cómo dibujar el cuadro" className="flex shrink-0 rounded-control border-[1.5px] border-foreground bg-card p-[3px]">
      {CHOICES.map((choice) => (
        <button
          key={choice.value}
          type="button"
          role="radio"
          aria-checked={value === choice.value}
          className={cn("inline-flex min-h-[2.375rem] items-center rounded-[6px] px-3.5 text-sm max-sm:min-h-11 max-sm:px-3 max-[24.25rem]:px-2 font-semibold whitespace-nowrap", value === choice.value ? "bg-primary text-primary-foreground" : "text-foreground hover:bg-muted")}
          onClick={() => onChange(choice.value)}
        >
          {choice.label}
        </button>
      ))}
    </div>
  );
}

let ready: ComponentType<Panel3DProps> | null = null;

/** Descarga el 3D la primera vez que hace falta. Si no se puede, avisa. */
export function LazyPanel3D(props: Panel3DProps) {
  const { onUnavailable } = props;
  const [Loaded, setLoaded] = useState<ComponentType<Panel3DProps> | null>(() => ready);
  useEffect(() => {
    if (Loaded) return;
    let alive = true;
    import("./en-3d/cuadro-3d").then(
      (module) => {
        ready = module.default;
        if (alive) setLoaded(() => module.default);
      },
      () => {
        if (alive) onUnavailable();
      },
    );
    return () => {
      alive = false;
    };
  }, [Loaded, onUnavailable]);
  if (!Loaded)
    return (
      <p role="status" className="grid h-[min(70svh,135vw)] min-h-[22rem] place-items-center rounded-[8px] border-[1.5px] border-foreground bg-stage text-sm text-muted-foreground sm:h-[clamp(30rem,72dvh,54rem)]">
        Cargando el cuadro en 3D…
      </p>
    );
  return <Loaded {...props} />;
}
