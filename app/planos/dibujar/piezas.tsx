"use client";

// Piezas sueltas de los paneles del editor: botones, campos de medida y dibujos
// pequeños de lo que se puede poner.

import { useId, useState, type ButtonHTMLAttributes, type ReactNode, type Ref } from "react";
import { Bath, BedDouble, Car, CookingPot, DoorOpen, LampDesk, MoveHorizontal, Package, Shirt, Sofa, Square, Sun, Toilet, Trees, WashingMachine, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { blockSvg, findLibraryBlock } from "@/lib/planos/bloques";
import type { DrawnOpeningKind, DrawnRoomKind } from "@/lib/planos/dibujo/modelo";
import { formatNumber, parseDecimal } from "@/lib/formato";
import { cn } from "@/lib/utils";
import { symbolPath } from "./capas";
import type { Grip } from "./llevar";

export const ROOM_ICONS: Record<DrawnRoomKind, LucideIcon> = {
  living: Sofa,
  kitchen: CookingPot,
  bedroom: BedDouble,
  bathroom: Bath,
  toilet: Toilet,
  hall: DoorOpen,
  corridor: MoveHorizontal,
  study: LampDesk,
  dressing: Shirt,
  laundry: WashingMachine,
  storage: Package,
  terrace: Sun,
  patio: Trees,
  garage: Car,
  other: Square,
};

// ---------------------------------------------------------------------------
// Botones
// ---------------------------------------------------------------------------

export function IconButton({ label, className, children, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cn(
        "inline-flex size-11 shrink-0 items-center justify-center rounded-control text-foreground transition-colors duration-[120ms] hover:bg-muted active:bg-border disabled:pointer-events-none disabled:opacity-35 [&_svg]:size-5",
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}

/** Acción con su nombre debajo del dibujo, para las filas de herramientas. */
export function ActionButton({ label, icon, tone = "plain", pressed, className, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; icon: ReactNode; tone?: "plain" | "bad"; pressed?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      className={cn(
        "inline-flex min-h-14 min-w-[4.5rem] flex-1 flex-col items-center justify-center gap-1 rounded-control border-[1.5px] px-1.5 text-center text-xs leading-tight font-medium transition-colors duration-[120ms] active:scale-[0.97] disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-5",
        pressed ? "border-primary bg-primary text-primary-foreground" : tone === "bad" ? "border-border bg-card text-bad-text hover:border-bad" : "border-border bg-card text-foreground hover:border-input",
        className,
      )}
      {...props}
    >
      {icon}
      {label}
    </button>
  );
}

/** Lo que se puede poner en el plano. `grip`: se lleva arrastrando. `mode`: no pone nada, cambia cómo se pone (va con el borde a trazos). */
export function PaletteButton({ label, icon, pressed, grip, mode = false, className, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; icon: ReactNode; pressed?: boolean; grip?: Grip; mode?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      {...grip}
      className={cn(
        "inline-flex min-h-[3.75rem] w-19 shrink-0 flex-col items-center justify-center gap-1 rounded-control border-[1.5px] px-1 py-1 text-center text-xs leading-[1.15] font-medium transition-colors duration-[120ms] active:scale-[0.97] disabled:pointer-events-none disabled:opacity-40 lg:w-auto [&_svg]:size-[1.375rem]",
        pressed ? "border-primary bg-primary text-primary-foreground" : cn("text-foreground hover:border-foreground", mode ? "border-dashed border-input bg-transparent" : "border-border bg-card"),
        // Lo que no deja deslizar el navegador es hacia donde se coge: hacia arriba en la fila, hacia el lado en la rejilla.
        grip && "select-none [-webkit-touch-callout:none] max-lg:touch-pan-x lg:touch-pan-y",
        className,
      )}
      {...props}
    >
      {icon}
      {label}
    </button>
  );
}

/** Fila que se desliza con el dedo en el móvil y rejilla en el ordenador. */
export function Palette({ label, children, ref }: { label: string; children: ReactNode; ref?: Ref<HTMLDivElement> }) {
  return (
    <div ref={ref} role="group" aria-label={label} className="-mx-4 flex gap-1.5 overflow-x-auto overscroll-x-contain px-4 [scrollbar-width:none] lg:mx-0 lg:grid lg:grid-cols-4 lg:overflow-visible lg:px-0 in-data-typing:hidden [&::-webkit-scrollbar]:hidden">
      {children}
    </div>
  );
}

/** Lo que se dice en los pasos en los que hace falta alguna estancia. */
export function BlankPlan({ onStart }: { onStart: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <p className="text-sm text-muted-foreground">El plano está en blanco.</p>
      <Button variant="outline" size="compact" onClick={onStart}>
        Dibujar las estancias
      </Button>
    </div>
  );
}

export function PanelHeading({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="flex min-h-8 items-center justify-between gap-3">
      <h2 className="label-instrument text-muted-foreground">{children}</h2>
      {aside}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Campos
// ---------------------------------------------------------------------------

const fieldClass = "h-12 w-full rounded-control border-[1.5px] border-input bg-card text-foreground transition-[border-color,box-shadow] duration-150 focus:border-primary focus:outline-none focus:ring-3 focus:ring-accent";

interface MeasureInputProps {
  label: string;
  hideLabel?: boolean;
  /** En metros. */
  value: number;
  /** Pone la medida. Devuelve por qué no se puede, o `null` si ya está puesta. */
  onCommit: (value: number) => string | null;
  /** Lo que suben y bajan las flechas del teclado, en metros. */
  step?: number;
  autoFocus?: boolean;
  onDone?: () => void;
  className?: string;
}

/** Medida en metros: se escribe entera y se pone al acabar (Intro o salir del campo). */
export function MeasureInput({ label, hideLabel = false, value, onCommit, step = 0.05, autoFocus, onDone, className }: MeasureInputProps) {
  const id = useId();
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const put = (wanted: number | null): string | null => {
    const problem = wanted === null || !(wanted > 0) ? "Escribe una medida en metros, por ejemplo 3,45" : Math.abs(wanted - value) < 0.0005 ? null : onCommit(wanted);
    setError(problem);
    if (!problem) setText(null);
    return problem;
  };

  return (
    <div className={className}>
      <label htmlFor={id} className={hideLabel ? "sr-only" : "mb-1 block text-sm font-medium text-foreground"}>
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          enterKeyHint="done"
          autoFocus={autoFocus}
          data-measure
          data-untouched={text === null || undefined}
          value={text ?? formatNumber(value, 2)}
          aria-invalid={error !== null || undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          onFocus={(event) => event.target.select()}
          onChange={(event) => {
            setText(event.target.value.replace(/[^\d.,\s]/g, ""));
            setError(null);
          }}
          onBlur={() => {
            if (text === null) return;
            // Al salir, lo que no vale se deja como estaba: el aviso dice por qué.
            put(parseDecimal(text));
            setText(null);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              if (text !== null && put(parseDecimal(text))) return;
              if (onDone) return onDone();
              // A la medida siguiente del mismo grupo; en la última, fuera el teclado.
              const group = [...(event.currentTarget.closest("[data-measures]")?.querySelectorAll<HTMLInputElement>("input[data-measure]") ?? [])];
              const next = group[group.indexOf(event.currentTarget) + 1];
              if (next) next.focus();
              else event.currentTarget.blur();
            } else if (event.key === "Escape" && text !== null) {
              event.stopPropagation();
              setText(null);
              setError(null);
            } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
              event.preventDefault();
              const from = (text !== null && parseDecimal(text)) || value;
              put(Math.round((from + (event.key === "ArrowUp" ? step : -step)) * 1000) / 1000);
            }
          }}
          className={cn(fieldClass, "pr-9 pl-3 font-mono text-base font-medium", error && "border-bad focus:border-bad focus:ring-bad/25")}
        />
        <span aria-hidden className="pointer-events-none absolute inset-y-0 right-3 flex items-center font-mono text-sm text-muted-foreground">
          m
        </span>
      </div>
      {error ? (
        <p id={`${id}-error`} role="alert" className="mt-1 text-xs leading-snug font-medium text-bad-text">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function TextInput({ label, value, onChange, onDone, placeholder, maxLength, type = "text" }: { label: string; value: string; onChange: (value: string) => void; onDone?: () => void; placeholder?: string; maxLength?: number; type?: "text" | "date" }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium text-foreground">
        {label}
      </label>
      <input
        id={id}
        type={type}
        autoComplete="off"
        enterKeyHint="done"
        value={value}
        placeholder={placeholder}
        maxLength={maxLength}
        onChange={(event) => onChange(event.target.value)}
        onBlur={onDone}
        onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
        className={cn(fieldClass, "px-3 text-base")}
      />
    </div>
  );
}

export function Choice({ label, value, options, onChange }: { label: string; value: string; options: ReadonlyArray<{ value: string; label: string }>; onChange: (value: string) => void }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium text-foreground">
        {label}
      </label>
      <select id={id} value={value} onChange={(event) => onChange(event.target.value)} className={cn(fieldClass, "px-2.5 text-base")}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}

/** Valores de un toque: grosores, anchos de puerta... */
export function QuickPick({ label, options, value, onPick }: { label: string; options: ReadonlyArray<{ value: number; label: string }>; value: number; onPick: (value: number) => void }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map((option) => {
        const chosen = Math.abs(option.value - value) < 0.0005;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={chosen}
            onClick={() => onPick(option.value)}
            className={cn(
              "min-h-11 min-w-12 rounded-control border-[1.5px] px-2.5 font-mono text-sm font-semibold transition-colors duration-150 active:scale-95",
              chosen ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-foreground hover:border-input",
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Dibujos
// ---------------------------------------------------------------------------

/** Cómo se ve cada hueco en el plano: el muro, en grueso, y lo que hay en él. */
const OPENING_ART: Record<DrawnOpeningKind, { wall: string; lines: string; dashed?: string }> = {
  door: { wall: "M1 18.5H5M19 18.5H23", lines: "M5 18.5V4.5M5 4.5A14 14 0 0 1 19 18.5" },
  entrance: { wall: "M1 18.5H5M19 18.5H23", lines: "M5 18.5V4.5M5 4.5A14 14 0 0 1 19 18.5M10 23L12 20.5L14 23" },
  double: { wall: "M1 18.5H4M20 18.5H23", lines: "M4 18.5V10.5M4 10.5A8 8 0 0 1 12 18.5M20 18.5V10.5M20 10.5A8 8 0 0 0 12 18.5" },
  sliding: { wall: "M1 12H7M17 12H23", lines: "M9 16H19M16.5 14L19 16L16.5 18" },
  passage: { wall: "M1 12H6M18 12H23", lines: "M6 9.5V14.5M18 9.5V14.5" },
  open: { wall: "M1 12H3M21 12H23", lines: "", dashed: "M4 12H20" },
  window: { wall: "M1 12H5M19 12H23", lines: "M5 9.5H19V14.5H5ZM5 12H19" },
  balcony: { wall: "M1 8.5H4M20 8.5H23", lines: "M4 6H20V11H4ZM4 8.5H20M8 15.5V20M12 15.5V20M16 15.5V20" },
  garage: { wall: "M1 7H4M20 7H23", lines: "M4 4.5V9.5M20 4.5V9.5", dashed: "M4 9.5V20H20V9.5" },
};

export function OpeningGlyph({ kind }: { kind: DrawnOpeningKind }) {
  const { wall, lines, dashed } = OPENING_ART[kind];
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden focusable="false">
      <path d={wall} strokeWidth={4} />
      {lines ? <path d={lines} strokeWidth={1.5} strokeLinejoin="round" /> : null}
      {dashed ? <path d={dashed} strokeWidth={1.5} strokeDasharray="2.5 2.5" /> : null}
    </svg>
  );
}

/** Símbolo de un mecanismo, encajado en un cuadrado. */
export function PointGlyph({ block, stroke = "currentColor" }: { block: string; stroke?: string }) {
  const found = findLibraryBlock(block);
  if (!found) return null;
  const { box } = blockSvg(found);
  const side = Math.max(box.width, box.height) + 0.04;
  return (
    <svg viewBox={`${box.x + box.width / 2 - side / 2} ${box.y + box.height / 2 - side / 2} ${side} ${side}`} fill="none" aria-hidden focusable="false">
      <path d={symbolPath(block)} stroke={stroke} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
