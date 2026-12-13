"use client";

import { useId, useState } from "react";
import { CircleHelp, TriangleAlert } from "lucide-react";
import { parseDecimal } from "@/lib/formato";
import { cn } from "@/lib/utils";

interface NumberFieldProps {
  label: string;
  /** Unidad visible dentro del campo: m, mm², A, kW, dB... */
  unit: string;
  /** Texto tal cual lo escribe el usuario (con coma o con punto). */
  value: string;
  onChange: (value: string) => void;
  /** Explicación de una línea que se abre con el icono de ayuda. */
  help: string;
  /** Aviso que no bloquea: dato fuera de lo razonable. */
  warning?: string;
  placeholder?: string;
  className?: string;
}

/**
 * Campo numérico de las calculadoras: 52 px de alto, teclado numérico en el
 * móvil, unidad a la vista y ayuda de una línea. Acepta coma y punto.
 */
export function NumberField({ label, unit, value, onChange, help, warning, placeholder, className }: NumberFieldProps) {
  const id = useId();
  const [helpOpen, setHelpOpen] = useState(false);
  const invalid = value.trim() !== "" && parseDecimal(value) === null;
  const describedBy =
    [helpOpen ? `${id}-help` : null, invalid ? `${id}-error` : null, warning ? `${id}-warning` : null]
      .filter(Boolean)
      .join(" ") || undefined;

  return (
    <div className={className}>
      {/* En el código el campo va antes que la ayuda, para que el tabulador
          pase de campo a campo; la rejilla coloca la ayuda junto a la etiqueta. */}
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center">
        <label htmlFor={id} className="col-start-1 row-start-1 text-[0.9375rem] font-medium text-foreground">
          {label}
        </label>

        <div className="relative col-span-2 row-start-2">
          <input
            id={id}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="done"
            value={value}
            placeholder={placeholder}
            aria-invalid={invalid || undefined}
            aria-describedby={describedBy}
            onChange={(event) => onChange(event.target.value.replace(/[^\d.,\s-]/g, ""))}
            onFocus={(event) => event.target.select()}
            className={cn(
              "h-[3.25rem] w-full rounded-control border-[1.5px] border-input bg-card pl-3.5 font-mono text-lg font-medium text-foreground transition-[border-color,box-shadow] duration-150 placeholder:text-muted-foreground/60",
              unit ? "pr-16" : "pr-3.5",
              "focus:border-primary focus:outline-none focus:ring-3 focus:ring-primary/25",
              invalid && "border-bad focus:border-bad focus:ring-bad/25",
            )}
          />
          {unit ? (
            <span
              aria-hidden
              className="pointer-events-none absolute inset-y-0 right-3.5 flex items-center font-mono text-sm font-medium text-muted-foreground"
            >
              {unit}
            </span>
          ) : null}
        </div>

        <button
          type="button"
          aria-expanded={helpOpen}
          aria-controls={`${id}-help`}
          aria-label={`Ayuda sobre ${label.toLowerCase()}`}
          onClick={() => setHelpOpen((open) => !open)}
          className="col-start-2 row-start-1 -my-1.5 -mr-3 inline-flex size-12 items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground active:scale-95 aria-expanded:text-primary-text"
        >
          <CircleHelp aria-hidden className="size-5" />
        </button>
      </div>

      <p id={`${id}-help`} hidden={!helpOpen} className="mt-1.5 text-sm leading-snug text-muted-foreground">
        {help}
      </p>
      {invalid ? (
        <p id={`${id}-error`} className="mt-1.5 text-sm leading-snug font-medium text-bad-text">
          Escribe un número, por ejemplo 2,5
        </p>
      ) : null}
      {warning && !invalid ? (
        <p id={`${id}-warning`} className="mt-1.5 flex items-start gap-1.5 text-sm leading-snug text-warn-text">
          <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
          {warning}
        </p>
      ) : null}
    </div>
  );
}
