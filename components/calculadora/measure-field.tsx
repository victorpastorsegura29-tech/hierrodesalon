"use client";

import { useState } from "react";
import { formatCompact, parseDecimal } from "@/lib/formato";
import { NumberField } from "./number-field";

interface MeasureFieldProps {
  label: string;
  unit: string;
  /** Valor guardado (`null` = sin medir). */
  value: number | null;
  onValue: (value: number | null) => void;
  help: string;
  /** Por qué la medida no cumple, o `null` si cumple o falta. */
  failure?: string | null;
  suggestions?: ReadonlyArray<string>;
  className?: string;
}

/**
 * Campo numérico para datos que se guardan como número (mediciones del acta,
 * horas del parte): guarda el texto tal cual se escribe y avisa con el
 * número leído, o `null` si está vacío o no es válido.
 */
export function MeasureField({ label, unit, value, onValue, help, failure, suggestions, className }: MeasureFieldProps) {
  const [text, setText] = useState(value === null ? "" : formatCompact(value, 6).replace(/\./g, ""));
  return (
    <NumberField
      label={label}
      unit={unit}
      value={text}
      onChange={(next) => {
        setText(next);
        const parsed = parseDecimal(next);
        onValue(parsed !== null && parsed >= 0 ? parsed : null);
      }}
      help={help}
      warning={parseDecimal(text) !== null && (parseDecimal(text) ?? 0) < 0 ? "No puede ser negativo." : undefined}
      failure={failure}
      suggestions={suggestions}
      suggestionsLabel={`Valores habituales de ${label.toLowerCase()}`}
      className={className}
    />
  );
}
