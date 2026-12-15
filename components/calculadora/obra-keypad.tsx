"use client";

import { createPortal } from "react-dom";
import { Delete } from "lucide-react";
import { cn } from "@/lib/utils";

interface ObraKeypadProps {
  /** Nombre del campo, para el lector de pantalla y la cabecera del teclado. */
  label: string;
  value: string;
  unit: string;
  /** Pulsa una tecla: dígito, coma, borrar o vaciar. */
  onKey: (key: KeypadKey) => void;
  onDone: () => void;
}

export type KeypadKey = "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "," | "back" | "clear";

/**
 * Aplica una tecla al texto del campo. Si `replace` es `true` (el campo
 * acaba de recibir el foco y su texto está seleccionado), la primera cifra
 * sustituye lo que había, como hace el teclado del móvil.
 */
export function applyKey(text: string, key: KeypadKey, replace: boolean): string {
  if (key === "clear") return "";
  if (key === "back") return replace ? "" : text.slice(0, -1);
  const base = replace ? "" : text;
  if (key === ",") {
    if (base.includes(",") || base.includes(".")) return base;
    return base === "" ? "0," : `${base},`;
  }
  // Sin ceros de relleno a la izquierda: "0" + "5" = "5"
  if (base === "0") return key;
  return `${base}${key}`;
}

const keyRows: ReadonlyArray<ReadonlyArray<KeypadKey>> = [
  ["7", "8", "9"],
  ["4", "5", "6"],
  ["1", "2", "3"],
  [",", "0", "back"],
];

/**
 * Teclado numérico grande del modo obra, pegado abajo y por encima de la
 * barra del resultado, para escribir con el pulgar (o con guantes). Las
 * teclas no le quitan el foco al campo.
 */
export function ObraKeypad({ label, value, unit, onKey, onDone }: ObraKeypadProps) {
  const keep = (event: React.PointerEvent | React.MouseEvent) => event.preventDefault();
  const keyClass =
    "flex h-[3.75rem] items-center justify-center rounded-control bg-card font-mono text-[1.75rem] font-semibold text-foreground shadow-[inset_0_0_0_2px_var(--input)] active:bg-muted active:scale-[0.97]";
  return createPortal(
    <div
      role="group"
      aria-label={`Teclado numérico para ${label.toLowerCase()}`}
      onPointerDown={keep}
      onMouseDown={keep}
      className="fixed inset-x-0 bottom-[calc(5.25rem+env(safe-area-inset-bottom))] z-40 border-t-2 border-foreground bg-background px-3 pt-2 pb-3 lg:hidden"
    >
      <div className="mx-auto max-w-md">
        <div className="mb-2 flex items-baseline justify-between gap-3 px-1">
          <span className="truncate text-sm font-semibold text-foreground">{label}</span>
          <span className="font-mono text-lg font-bold text-foreground">
            {value || "—"} <span className="text-sm text-muted-foreground">{unit}</span>
          </span>
        </div>
        <div className="grid grid-cols-[repeat(3,minmax(0,1fr))_minmax(0,1.1fr)] gap-2">
          {keyRows.map((row, rowIndex) =>
            row.map((key) => (
              <button
                key={key}
                type="button"
                tabIndex={-1}
                onClick={() => onKey(key)}
                className={cn(keyClass, "col-start-auto")}
                style={{ gridRow: rowIndex + 1 }}
                aria-label={key === "back" ? "Borrar la última cifra" : key === "," ? "Coma decimal" : key}
              >
                {key === "back" ? <Delete aria-hidden className="size-7" /> : key}
              </button>
            )),
          )}
          <button
            type="button"
            tabIndex={-1}
            onClick={() => onKey("clear")}
            className={cn(keyClass, "col-start-4 row-start-1 text-base font-bold")}
          >
            Vaciar
          </button>
          <button
            type="button"
            tabIndex={-1}
            onClick={onDone}
            className="col-start-4 row-span-3 row-start-2 flex items-center justify-center rounded-control bg-accent text-xl font-extrabold text-accent-foreground active:scale-[0.97]"
          >
            Listo
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
