"use client";

// Leyenda de mecanismos: el símbolo de cada tipo que hay en el modelo, su
// nombre y cuántos hay. Tocar uno lo oculta (o lo vuelve a enseñar) en el 3D
// y en la planta. Los tubos se siguen filtrando por circuito o por red.

import { cn } from "@/lib/utils";
import { GLYPH_STROKE, SYMBOL_OUTLINE, SYMBOLS, shapePath, symbolPaths, type SymbolKey } from "./simbolos-mecanismos";

/** El símbolo de un tipo de mecanismo, para ponerlo junto a un texto. */
export function SymbolIcon({ symbol, className }: { symbol: SymbolKey; className?: string }) {
  const spec = SYMBOLS[symbol];
  const paths = symbolPaths(symbol, 0, 0, 1);
  return (
    <svg aria-hidden viewBox="-1.45 -1.45 2.9 2.9" className={cn("size-5 shrink-0", className)}>
      <path d={shapePath(spec.shape, 0, 0, 1, SYMBOL_OUTLINE)} fill="var(--card)" />
      <path d={paths.shape} fill={spec.fill} />
      {paths.stroke ? <path d={paths.stroke} fill="none" stroke={spec.ink} strokeWidth={GLYPH_STROKE} strokeLinecap="round" strokeLinejoin="round" /> : null}
      {paths.fill ? <path d={paths.fill} fill={spec.ink} /> : null}
    </svg>
  );
}

interface SymbolLegendProps {
  items: ReadonlyArray<{ symbol: SymbolKey; count: number }>;
  hidden: ReadonlySet<string>;
  onToggle: (symbol: SymbolKey) => void;
  /** Nombre de la lista para los lectores de pantalla. */
  label?: string;
  /** A pantalla completa en el móvil: una fila que se desliza. */
  compact?: boolean;
  className?: string;
}

export function SymbolLegend({ items, hidden, onToggle, label = "Mecanismos que se dibujan", compact = false, className }: SymbolLegendProps) {
  if (items.length === 0) return null;
  return (
    <ul className={cn("flex flex-wrap gap-2", compact && "max-sm:flex-nowrap max-sm:overflow-x-auto", className)} aria-label={label}>
      {items.map(({ symbol, count }) => {
        const shown = !hidden.has(symbol);
        const spec = SYMBOLS[symbol];
        return (
          <li key={symbol}>
            <button
              type="button"
              aria-pressed={shown}
              title={`${spec.name}: ${shown ? "toca para ocultarlos" : "toca para enseñarlos"}`}
              onClick={() => onToggle(symbol)}
              data-symbol={symbol}
              className={cn(
                "inline-flex min-h-10 items-center gap-2 rounded-control border pr-3 pl-2 text-sm font-medium whitespace-nowrap transition-colors",
                shown ? "border-input bg-card text-foreground hover:bg-muted" : "border-border bg-muted text-muted-foreground line-through",
              )}
            >
              <SymbolIcon symbol={symbol} className={cn("transition-opacity", !shown && "opacity-35 grayscale")} />
              {spec.label}
              <span className="font-mono text-xs text-muted-foreground">{count}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** Conjunto con un tipo más o uno menos (para el estado de la leyenda). */
export function toggleSymbol(hidden: ReadonlySet<string>, symbol: SymbolKey): ReadonlySet<string> {
  const next = new Set(hidden);
  if (next.has(symbol)) next.delete(symbol);
  else next.add(symbol);
  return next;
}
