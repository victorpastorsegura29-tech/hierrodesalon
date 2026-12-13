"use client";

import { useState } from "react";
import { formatCompact, parseDecimal } from "@/lib/formato";

export type PowerUnit = "W" | "kW";

export const POWER_UNITS: ReadonlyArray<PowerUnit> = ["W", "kW"];

/**
 * Estado de un campo de potencia que se puede escribir en W o en kW.
 * Al cambiar de unidad se conserva la potencia, no la cifra (3000 W → 3 kW).
 */
export function usePowerField(initialText: string, initialUnit: PowerUnit = "W") {
  const [text, setText] = useState(initialText);
  const [unit, setUnit] = useState<PowerUnit>(initialUnit);

  const value = parseDecimal(text);
  /** Potencia en vatios, o `null` si el campo está vacío o no es un número. */
  const watts = value === null ? null : value * (unit === "kW" ? 1000 : 1);

  const changeUnit = (next: string) => {
    if (next !== "W" && next !== "kW") return;
    if (next === unit) return;
    if (value !== null) {
      // Sin separador de miles, para que el campo lo vuelva a leer igual
      setText(formatCompact(next === "kW" ? value / 1000 : value * 1000, 6).replace(/\./g, ""));
    }
    setUnit(next);
  };

  return { text, setText, unit, changeUnit, value, watts };
}
