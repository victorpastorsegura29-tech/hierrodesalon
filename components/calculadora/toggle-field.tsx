"use client";

import { useId } from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { reportField } from "./report-collect";

interface ToggleFieldProps {
  label: string;
  /** Detalle de una línea bajo la etiqueta. */
  detail?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** No se puede cambiar (por ejemplo, porque el plan no lo incluye). */
  disabled?: boolean;
  className?: string;
}

/**
 * Casilla de "sí / no" en forma de fila grande (48 px o más), cómoda con una
 * mano. Por dentro es una casilla de verificación normal.
 */
export function ToggleField({ label, detail, checked, onChange, disabled = false, className }: ToggleFieldProps) {
  const id = useId();
  return (
    <label
      htmlFor={id}
      {...reportField(detail ? `${label} (${detail})` : label, checked ? "Sí" : "No")}
      className={cn(
        "flex min-h-12 items-center gap-3 rounded-control border-[1.5px] px-3.5 py-2.5 transition-colors duration-150 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring",
        disabled ? "cursor-not-allowed opacity-75" : "cursor-pointer",
        checked ? "border-primary bg-primary-soft" : cn("border-input bg-card", !disabled && "hover:border-muted-foreground/50"),
        className,
      )}
    >
      <input
        id={id}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        className="sr-only"
      />
      <span
        aria-hidden
        className={cn(
          "flex size-6 shrink-0 items-center justify-center rounded-thumb border-[1.5px] transition-colors duration-150",
          checked ? "border-primary bg-primary text-primary-foreground" : "border-input bg-card text-transparent",
        )}
      >
        <Check className="size-4" strokeWidth={3} />
      </span>
      <span className="min-w-0">
        <span className="block text-[0.9375rem] leading-snug font-medium text-foreground">{label}</span>
        {detail ? <span className="block text-sm leading-snug text-muted-foreground">{detail}</span> : null}
      </span>
    </label>
  );
}

/** Grupo de casillas con su título. */
export function ToggleGroup({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <fieldset className={cn("min-w-0", className)} data-report-heading={label}>
      <legend className="mb-1.5 text-[0.9375rem] font-medium text-foreground">{label}</legend>
      <div className="grid gap-2 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}
