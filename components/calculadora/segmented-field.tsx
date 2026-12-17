"use client";

import { useId } from "react";
import { cn } from "@/lib/utils";
import { reportField } from "./report-collect";

interface Option<T extends string> {
  value: T;
  label: string;
  /** Detalle corto bajo la etiqueta: "230 V". */
  detail?: string;
}

interface SegmentedFieldProps<T extends string> {
  label: string;
  options: ReadonlyArray<Option<T>>;
  value: T;
  onChange: (value: T) => void;
  className?: string;
}

/**
 * Selector de pocas opciones en forma de botones grandes (más cómodo que un
 * desplegable con una mano). Por dentro son botones de radio normales, así
 * funciona con teclado y lectores de pantalla.
 */
export function SegmentedField<T extends string>({ label, options, value, onChange, className }: SegmentedFieldProps<T>) {
  const name = useId();
  const selectedIndex = options.findIndex((option) => option.value === value);
  const selected = options[selectedIndex];
  const chosen = selected ? `${selected.label}${selected.detail ? ` (${selected.detail})` : ""}` : "";
  return (
    <fieldset className={cn("min-w-0", className)} {...reportField(label, chosen)}>
      <legend className="mb-1.5 text-[0.9375rem] font-medium text-foreground">{label}</legend>
      <div
        className="relative grid rounded-control border-[1.5px] border-input bg-card p-[3px]"
        style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
      >
        {/* Pastilla de tinta que se desliza hasta la opción elegida */}
        {selectedIndex >= 0 ? (
          <span
            aria-hidden
            className="pointer-events-none absolute top-[3px] bottom-[3px] left-[3px] rounded-thumb bg-primary transition-transform duration-200 ease-out"
            style={{
              width: `calc((100% - 6px) / ${options.length})`,
              transform: `translateX(${selectedIndex * 100}%)`,
            }}
          />
        ) : null}
        {options.map((option) => {
          const checked = option.value === value;
          return (
            <label
              key={option.value}
              className={cn(
                "relative z-10 flex min-h-11 cursor-pointer flex-col items-center justify-center rounded-thumb px-2 py-1 text-center text-[0.9375rem] leading-tight font-medium transition-colors duration-200 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring",
                checked ? "text-primary-foreground" : "text-foreground hover:bg-muted",
              )}
            >
              <input
                type="radio"
                name={name}
                value={option.value}
                checked={checked}
                onChange={() => onChange(option.value)}
                className="sr-only"
              />
              {option.label}
              {option.detail ? (
                <span className={cn("font-mono text-xs", checked ? "text-primary-foreground/85" : "text-muted-foreground")}>
                  {option.detail}
                </span>
              ) : null}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
