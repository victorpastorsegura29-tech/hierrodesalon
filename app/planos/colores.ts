// Colores de los circuitos en el visor y en la leyenda. Se reparten por el
// código del circuito, así C1 siempre es del mismo color aunque falte alguno,
// y los de locales y oficinas toman el color de su familia (A como C1...).

import type { ConductorRole } from "@/lib/normativa/conductores";
import type { PointKind } from "@/lib/planos/clasificar";
import { PREMISES_CIRCUITS } from "@/lib/planos/parametros";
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

/** Gris de lo que no tiene color propio. */
const NO_CIRCUIT_COLOR = "#64748b";

/**
 * El alumbrado de emergencia de locales y oficinas va aparte: se parece al
 * alumbrado (C1) en la tabla, pero en el plano tiene que verse distinto.
 */
const EMERGENCY_COLOR = "#65a30d";

/**
 * Familia de los circuitos de locales y oficinas («A1», «T2», «AE1»...): el
 * circuito de vivienda que les sirve de base en `PREMISES_CIRCUITS`. Así el
 * alumbrado de un local se ve del color de C1 y sus tomas del de C2.
 */
const PREMISES_FAMILY = new Map<string, string>(Object.values(PREMISES_CIRCUITS).map((spec) => [spec.prefix, spec.prefix === "AE" ? EMERGENCY_COLOR : (CIRCUIT_COLORS[spec.basis] ?? NO_CIRCUIT_COLOR)]));

/** Prefijos de más largo a más corto, para que «AE1» no se lea como «A». */
const PREMISES_PREFIX = new RegExp(`^(${[...PREMISES_FAMILY.keys()].sort((a, b) => b.length - a.length).join("|")})(\\d+)$`);

/** Mezcla un color con negro (`amount` < 0) o con blanco (`amount` > 0). */
function shade(hex: string, amount: number): string {
  const value = Number.parseInt(hex.slice(1), 16);
  const target = amount < 0 ? 0 : 255;
  const mix = (channel: number) => Math.round(channel + (target - channel) * Math.abs(amount));
  const [r, g, b] = [mix((value >> 16) & 255), mix((value >> 8) & 255), mix(value & 255)];
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, "0")}`;
}

/** Tono de la línea número `number` de una familia: la 1 tal cual, luego más oscura, más clara... */
function toneOf(base: string, number: number): string {
  if (number <= 1) return base;
  const step = Math.min(3, Math.ceil((number - 1) / 2));
  return shade(base, (number % 2 === 0 ? -1 : 1) * 0.2 * step);
}

/** Color de un circuito a partir de su código ("C2", "A1", "AE2", "T3"...). */
export function circuitColor(code: string): string {
  const dwelling = CIRCUIT_COLORS[code];
  if (dwelling) return dwelling;
  const premises = PREMISES_PREFIX.exec(code);
  if (premises) return toneOf(PREMISES_FAMILY.get(premises[1])!, Number(premises[2]));
  // Códigos escritos en el plano con algo más («C2.1», «C7 bis»): el color de su base.
  const base = /^C(\d+)/.exec(code);
  return (base && CIRCUIT_COLORS[`C${base[1]}`]) ?? NO_CIRCUIT_COLOR;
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
