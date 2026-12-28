"use client";

import { useId, useRef, useState } from "react";
import { CircleHelp, CircleX, TriangleAlert } from "lucide-react";
import { parseDecimal, thousandsNotice } from "@/lib/formato";
import { useObraMode, useTouchScreen } from "@/components/layout/obra-mode";
import { cn } from "@/lib/utils";
import { applyKey, ObraKeypad } from "./obra-keypad";
import { reportField } from "./report-collect";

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
  /** Por qué el dato no cumple. Con `null` todavía no hay nada que decir, pero el campo queda preparado para anunciarlo. */
  failure?: string | null;
  placeholder?: string;
  className?: string;
  /** Valores habituales que se eligen con un toque (por ejemplo, secciones normalizadas). */
  suggestions?: ReadonlyArray<string>;
  /** Título accesible del grupo de sugerencias: "Secciones habituales". */
  suggestionsLabel?: string;
  /** Si el dato admite varias unidades (W / kW), las opciones para cambiar entre ellas. */
  unitOptions?: ReadonlyArray<string>;
  onUnitChange?: (unit: string) => void;
  /** El dato puede ser negativo: botón para cambiar el signo, que el teclado de números del iPhone no tiene. */
  signed?: boolean;
}

/**
 * Campo numérico de las calculadoras: 52 px de alto, teclado numérico en el
 * móvil, unidad a la vista y ayuda de una línea. Acepta coma y punto.
 */
export function NumberField({
  label,
  unit,
  value,
  onChange,
  help,
  warning,
  failure,
  placeholder,
  className,
  suggestions,
  suggestionsLabel,
  unitOptions,
  onUnitChange,
  signed = false,
}: NumberFieldProps) {
  const id = useId();
  const [helpOpen, setHelpOpen] = useState(false);
  // Modo obra en pantalla táctil: teclado grande propio en vez del del móvil
  const obra = useObraMode();
  const touch = useTouchScreen();
  const ownKeypad = obra && touch;
  const [keypadOpen, setKeypadOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  // Justo al entrar en el campo, la primera cifra sustituye lo que había
  const replaceNext = useRef(false);
  // Las siete secciones habituales caben en una fila de 44 px desde 360 px de ancho
  const inOneRow = suggestions?.length === 7;
  const invalid = value.trim() !== "" && !(signed && value.trim() === "-") && parseDecimal(value) === null;
  // En grados, tres decimales son lo normal: las coordenadas se copian del mapa («40.416»)
  const thousands = unit === "°" ? null : thousandsNotice(value);
  const describedBy =
    [helpOpen ? `${id}-help` : null, invalid ? `${id}-error` : null, thousands ? `${id}-thousands` : null, warning ? `${id}-warning` : null, failure ? `${id}-failure` : null]
      .filter(Boolean)
      .join(" ") || undefined;

  return (
    <div className={className} {...reportField(label, invalid ? "" : value.trim(), unit)}>
      {/* En el código el campo va antes que la ayuda, para que el tabulador
          pase de campo a campo; la rejilla coloca la ayuda junto a la etiqueta. */}
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center">
        <label htmlFor={id} className="col-start-1 row-start-1 text-[0.9375rem] font-medium text-foreground">
          {label}
        </label>

        <div className="relative col-span-2 row-start-2">
          <input
            ref={inputRef}
            id={id}
            type="text"
            // Sin caja y en grande en los formularios del móvil (.line-form, en app/globals.css)
            data-number-input={signed ? undefined : ""}
            inputMode={ownKeypad ? "none" : "decimal"}
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="done"
            value={value}
            placeholder={placeholder}
            aria-invalid={invalid || undefined}
            aria-describedby={describedBy}
            onChange={(event) => onChange(event.target.value.replace(/[^\d.,\s-]/g, ""))}
            onFocus={(event) => {
              event.target.select();
              if (ownKeypad) {
                replaceNext.current = true;
                setKeypadOpen(true);
                // Que el campo quede a la vista por encima del teclado
                event.target.scrollIntoView({ block: "start", behavior: "smooth" });
              }
            }}
            onBlur={() => setKeypadOpen(false)}
            className={cn(
              "h-[3.25rem] w-full rounded-control border-[1.5px] border-input bg-card font-mono text-lg font-medium text-foreground transition-[border-color,box-shadow] duration-150 placeholder:text-muted-foreground/60",
              signed ? "pl-15" : "pl-3.5",
              // Las unidades largas (dB/100 m) necesitan más sitio a la derecha
              unitOptions ? "pr-[6.75rem]" : unit.length > 4 ? "pr-[6.25rem]" : unit ? "pr-16" : "pr-3.5",
              "focus:border-primary focus:outline-none focus:ring-3 focus:ring-accent",
              invalid && "border-bad focus:border-bad focus:ring-bad/25",
            )}
          />
          {signed ? (
            <button
              type="button"
              aria-label={`Cambiar el signo de ${label.toLowerCase()}`}
              // Sin quitarle el foco al campo, para seguir escribiendo
              onPointerDown={(event) => event.preventDefault()}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                replaceNext.current = false;
                onChange(value.trim().startsWith("-") ? value.trim().slice(1) : `-${value.trim()}`);
              }}
              className="absolute inset-y-1 left-1 flex w-11 items-center justify-center rounded-[6px] bg-muted font-mono text-lg font-semibold text-foreground transition-colors duration-150 before:absolute before:-inset-1 before:content-[''] active:bg-border"
            >
              ±
            </button>
          ) : null}
          {unitOptions && onUnitChange ? (
            // Cambio de unidad dentro del propio campo
            <div
              role="radiogroup"
              aria-label={`Unidad de ${label.toLowerCase()}`}
              className="absolute inset-y-1 right-1 flex gap-0.5 rounded-[6px] bg-muted p-0.5"
            >
              {unitOptions.map((option) => (
                <button
                  key={option}
                  type="button"
                  role="radio"
                  aria-checked={option === unit}
                  onClick={() => onUnitChange(option)}
                  className={cn(
                    // El botón mide 40 px, pero su zona de toque ocupa toda la altura del campo
                    "relative min-w-11 rounded-[4px] px-2 font-mono text-sm font-semibold transition-colors duration-150 before:absolute before:inset-x-0 before:-inset-y-1.5 before:content-['']",
                    option === unit ? "bg-primary-soft font-bold text-foreground ring-2 ring-primary ring-inset" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {option}
                </button>
              ))}
            </div>
          ) : unit ? (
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

      {ownKeypad && keypadOpen ? (
        <ObraKeypad
          label={label}
          value={value}
          unit={unit}
          onKey={(key) => {
            onChange(applyKey(value, key, replaceNext.current));
            replaceNext.current = false;
          }}
          onDone={() => inputRef.current?.blur()}
        />
      ) : null}

      {suggestions && suggestions.length > 0 ? (
        <div role="group" aria-label={suggestionsLabel ?? "Valores habituales"} className={cn("mt-2 flex flex-wrap gap-1.5", inOneRow && "max-sm:grid max-sm:grid-cols-4 max-sm:gap-[3px] min-[22.5rem]:max-sm:grid-cols-7")}>
          {suggestions.map((suggestion) => {
            const selected = suggestion === value.trim();
            return (
              <button
                key={suggestion}
                type="button"
                aria-pressed={selected}
                onClick={() => onChange(suggestion)}
                className={cn(
                  "min-h-11 min-w-12 rounded-control border-[1.5px] px-2.5 font-mono text-sm font-semibold transition-colors duration-150 active:scale-95",
                  inOneRow && "max-sm:min-w-0 max-sm:px-0",
                  selected
                    ? "border-primary bg-primary-soft text-primary-text"
                    : "border-border bg-card text-foreground hover:border-input",
                )}
              >
                {suggestion}
              </button>
            );
          })}
        </div>
      ) : null}

      <p id={`${id}-help`} hidden={!helpOpen} className="mt-1.5 text-sm leading-snug text-muted-foreground">
        {help}
      </p>
      {failure === undefined ? null : (
        // Siempre en la página: un lector de pantalla solo anuncia lo que cambia dentro de una zona que ya estaba
        <div aria-live="polite">
          {failure && !invalid ? (
            <p id={`${id}-failure`} className="mt-1.5 flex items-start gap-1.5 text-sm leading-snug font-medium text-bad-text">
              <CircleX aria-hidden className="mt-0.5 size-4 shrink-0" />
              {failure}
            </p>
          ) : null}
        </div>
      )}
      {invalid ? (
        <p id={`${id}-error`} className="mt-1.5 text-sm leading-snug font-medium text-bad-text">
          Escribe un número, por ejemplo 2,5
        </p>
      ) : null}
      {thousands ? (
        <p id={`${id}-thousands`} role="status" className="mt-1.5 flex items-start gap-1.5 text-sm leading-snug text-warn-text">
          <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
          {thousands}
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
