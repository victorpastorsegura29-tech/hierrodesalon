"use client";

import { useId } from "react";
import { cn } from "@/lib/utils";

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
  return (
    <fieldset className={cn("min-w-0", className)}>
      <legend className="mb-1.5 text-[0.9375rem] font-medium text-foreground">{label}</legend>
      <div
        className="grid gap-1 rounded-control border-[1.5px] border-input bg-card p-1"
        style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
      >
        {options.map((option) => {
          const checked = option.value === value;
          return (
            <label
              key={option.value}
              className={cn(
                "flex min-h-11 cursor-pointer flex-col items-center justify-center rounded-[7px] px-2 py-1 text-center text-[0.9375rem] leading-tight font-medium transition-colors duration-150 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring",
                checked ? "bg-primary text-primary-foreground" : "text-foreground hover:bg-muted",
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
