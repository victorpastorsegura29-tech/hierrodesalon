// Colores de los circuitos en el visor y en la leyenda. Se reparten por el
// código del circuito, así C1 siempre es del mismo color aunque falte alguno.

import type { ConductorRole } from "@/lib/normativa/conductores";
import type { PointKind } from "@/lib/planos/clasificar";
import type { UnitType } from "@/lib/planos/unidades";

const CIRCUIT_COLORS: Record<string, string> = {
  C1: "#e11d48",
  C2: "#16a34a",
  C3: "#2563eb",
  C4: "#ea580c",
  C5: "#9333ea",
  C6: "#f43f5e",
  C7: "#22c55e",
  C8: "#0891b2",
  C9: "#0ea5e9",
  C10: "#c026d3",
  C11: "#ca8a04",
  C12: "#7c3aed",
};

/** Color de un circuito a partir de su nombre ("C2", "C7 (2)", "Cuadro 2 · C1"...). */
export function circuitColor(code: string): string {
  return CIRCUIT_COLORS[code] ?? "#64748b";
}

/** Color de cada tipo de punto. */
export function pointColor(kind: PointKind): string {
  switch (kind) {
    case "panel":
      return "#0f172a";
    case "light":
      return "#f59e0b";
    case "switch":
      return "#e11d48";
    case "telecom":
      return "#64748b";
    default:
      return "#2563eb";
  }
}

/**
 * Colores con los que se dibujan los conductores. Son los que fija la
 * ITC-BT-19 (ver /lib/normativa/conductores.ts): aquí solo se elige el tono.
 */
export const CONDUCTOR_DRAW_COLORS: Record<ConductorRole, string> = {
  phase: "#7a4a21",
  neutral: "#4f9fe0",
  protection: "#1f9d4b",
};

/** Segundo color del conductor de protección, que va a franjas verdes y amarillas. */
export const PROTECTION_STRIPE_COLOR = "#f5d21a";

/** Color del suelo de cada tipo de unidad en el modelo del edificio (y en su leyenda). */
export const UNIT_TYPE_COLORS: Record<UnitType, string> = {
  dwelling: "#60a5fa",
  premises: "#f59e0b",
  office: "#a78bfa",
  garage: "#94a3b8",
  common: "#cbd5e1",
};

/** Colores de la parte común de la instalación eléctrica del edificio. */
export const LINK_COLORS = {
  /** Derivaciones individuales. */
  individual: "#b45309",
  /** Línea general de alimentación. */
  general: "#b91c1c",
};

/** Colores del modelo de telecomunicaciones: un color por tipo de cable y por canalización. */
export const TELECOM_COLORS = {
  utp: "#2563eb",
  coax: "#ea580c",
  fiber: "#16a34a",
  other: "#64748b",
  pau: "#0f766e",
  secondary: "#7c3aed",
  principal: "#4c1d95",
};
