// Colores del visor y de la leyenda. Los de los circuitos están en /lib, porque
// también los usa la lámina en papel.

import type { ConductorRole } from "@/lib/normativa/conductores";
import type { PointKind } from "@/lib/planos/clasificar";
import type { UnitType } from "@/lib/planos/unidades";

export { circuitColor } from "@/lib/planos/colores-circuito";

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
