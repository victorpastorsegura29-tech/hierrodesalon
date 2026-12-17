"use client";

import { useId } from "react";
import { ChevronDown } from "lucide-react";
import { reportField } from "./report-collect";

interface SelectOption<T extends string> {
  value: T;
  label: string;
}

interface SelectGroup<T extends string> {
  label: string;
  options: ReadonlyArray<SelectOption<T>>;
}

interface SelectFieldProps<T extends string> {
  label: string;
  /** Opciones agrupadas por bloques con título... */
  groups?: ReadonlyArray<SelectGroup<T>>;
  /** ...o una lista sencilla de opciones, sin grupos. */
  options?: ReadonlyArray<SelectOption<T>>;
  value: T;
  onChange: (value: T) => void;
  /** Texto de ayuda siempre visible bajo el desplegable. */
  hint?: string;
  className?: string;
}

/**
 * Desplegable nativo (el del propio móvil, que es el más cómodo con una
 * mano), con el mismo aspecto que el resto de campos: 52 px de alto.
 */
export function SelectField<T extends string>({ label, groups, options, value, onChange, hint, className }: SelectFieldProps<T>) {
  const id = useId();
  // Lo que se lee en el desplegable, para el informe (la opción vacía no sale)
  const chosen = value === "" ? "" : ([...(options ?? []), ...(groups ?? []).flatMap((group) => group.options)].find((option) => option.value === value)?.label ?? "");
  return (
    <div className={className} {...reportField(label, chosen)}>
      <label htmlFor={id} className="mb-1.5 block text-[0.9375rem] font-medium text-foreground">
        {label}
      </label>
      <div className="relative">
        <select
          id={id}
          value={value}
          aria-describedby={hint ? `${id}-hint` : undefined}
          onChange={(event) => onChange(event.target.value as T)}
          className="h-[3.25rem] w-full appearance-none truncate rounded-control border-[1.5px] border-input bg-card pr-11 pl-3.5 text-base font-medium text-foreground transition-[border-color,box-shadow] duration-150 focus:border-primary focus:ring-3 focus:ring-accent focus:outline-none"
        >
          {options?.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
          {groups?.map((group) => (
            <optgroup key={group.label} label={group.label}>
              {group.options.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        <ChevronDown aria-hidden className="pointer-events-none absolute top-1/2 right-3.5 size-5 -translate-y-1/2 text-muted-foreground" />
      </div>
      {hint ? (
        <p id={`${id}-hint`} className="mt-1.5 text-sm leading-snug text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
