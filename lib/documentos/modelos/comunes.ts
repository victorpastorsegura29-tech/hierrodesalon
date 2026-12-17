// Ayudas comunes a los impresos oficiales de las comunidades: números,
// potencias, conductores y siglas como se escriben en las memorias.

import { protectiveConductorSection } from "@/lib/calc/seccion-cable";
import { formatCompact } from "@/lib/formato";
import type { LineType } from "@/lib/normativa/rebt";
import { powerFromCurrent, type CircuitResult, type DossierResult, type LineResult } from "../calculo";
import type { Circuit, Line, LinkLine, OtherInstallationType, SpecialPremisesType } from "../tipos";

export function num(value: number | null | undefined, maxDecimals = 2): string {
  return value === null || value === undefined ? "" : formatCompact(value, maxDecimals);
}

export function kw(powerW: number | null | undefined): string {
  return powerW === null || powerW === undefined ? "" : formatCompact(powerW / 1000, 3);
}

/** Potencia máxima admisible en kW, con dos decimales como mucho (√3 · 400 · 25 A = 17,32 kW). */
export function kw2(powerW: number | null | undefined): string {
  return powerW === null || powerW === undefined ? "" : formatCompact(powerW / 1000, 2);
}

export function material(line: Pick<Line, "material">): string {
  return line.material === "copper" ? "Cu" : "Al";
}

export function activeConductors(lineType: LineType): number {
  return lineType === "singlePhase" ? 2 : 4;
}

/** Fases de la línea (columna «Fases / Sección» de la página 3). */
export function phases(lineType: LineType): string {
  return lineType === "singlePhase" ? "1" : "3";
}

/** «2×10+T10»: conductores activos y de protección. */
export function conductorsText(line: Pick<Line, "sectionMm2">, lineType: LineType): string {
  if (line.sectionMm2 === null) return "";
  return `${activeConductors(lineType)}×${formatCompact(line.sectionMm2)}+T${formatCompact(protectiveConductorSection(line.sectionMm2))}`;
}

/** Tensión asignada del cable según su designación: H07, ES07... 450/750 V; RZ1, RV, 0,6/1 kV... 0,6/1 kV. */
export function cableRatedKv(cable: string): string {
  const name = cable.toUpperCase();
  if (/0[,.]6\s*\/\s*1|\bR[VZ]|\bXZ|\bVV|\bDZ1|\bRZ1/.test(name)) return "0,6/1";
  if (/450\s*\/\s*750|\b(H|ES|H0)?07/.test(name)) return "0,45/0,75";
  return "";
}

/** Aislamiento con el nombre corto que se usa en las memorias. */
export function insulationText(line: Pick<Line, "insulation">): string {
  return line.insulation === "XLPE" ? "XLPE" : "PVC";
}

/**
 * Tipo de instalación con las siglas de la ITC-BT-20 que da el impreso (nota
 * 1 de la página 3). Se deduce del sistema que escribió el usuario y, si no
 * lo dice, de la forma de instalación de la tabla 1 de la ITC-BT-19. Si no se
 * puede saber, se deja en blanco.
 */
export function bt20Code(line: Pick<LinkLine, "system" | "method">): string {
  const system = line.system.toLowerCase();
  if (/prefabricad/.test(system)) return "C.E.P.";
  if (/bandeja/.test(system)) return "BANDJ.";
  if (/moldura/.test(system)) return "MOLD.";
  if (/canal/.test(system)) return "C.P.";
  if (/enterrad|subterr/.test(system)) return "ENTR.";
  if (/hueco/.test(system)) return "I.H.C.";
  if (/a[eé]re|posad|tensad/.test(system)) return "AERO";
  if (/directamente|sobre (la )?pared|grapad/.test(system)) return "F.D.P.";
  if (/tubo/.test(system)) return "T.P.";
  if (!system.trim()) {
    if (line.method === "A" || line.method === "A2" || line.method === "B") return "T.P.";
    if (line.method === "C") return "F.D.P.";
  }
  return "";
}

/** Potencia máxima que admite una línea: la de la menor intensidad entre su protección y su cable, con cos φ = 1. */
export function admissiblePowerW(line: Pick<Line, "lineType" | "protectionA">, result: LineResult | null): number | null {
  const limits = [line.protectionA, result?.ampacityA ?? null].filter((value): value is number => value !== null && value > 0);
  return limits.length > 0 ? powerFromCurrent(Math.min(...limits), line.lineType) : null;
}

/** Nombre de cada local de características especiales (ITC-BT-30). */
export const SPECIAL_NAMES: Record<SpecialPremisesType, string> = {
  humid: "Húmedo",
  wet: "Mojado",
  highTemperature: "Temperatura elevada",
  lowTemperature: "Muy baja temperatura",
  corrosion: "Riesgo de corrosión",
  dusty: "Polvoriento",
  batteries: "Baterías de acumuladores",
  electricService: "Afecto a un servicio eléctrico",
};

/** Orden de las «otras instalaciones» en las memorias de Valencia y Andalucía (del 1 al 13). */
export const OTHER_ORDER: OtherInstallationType[] = [
  "outdoorLighting",
  "extraLowVoltage",
  "luminousSigns",
  "fairs",
  "agricultural",
  "generating",
  "caravans",
  "marinas",
  "heatingCables",
  "waterPumps",
  "saunas",
  "homeAutomation",
  "evCharging",
];

/** Partes de una dirección: «Calle Mayor, 12, 2.º A» → calle, número, piso y puerta. */
export function splitAddress(address: string): { street: string; number: string; floor: string; door: string } {
  const parts = address.split(",").map((part) => part.trim()).filter(Boolean);
  // Solo se separa si el segundo trozo es claramente un número de portal: «12», «12 B», «s/n»
  if (parts.length >= 2 && /^(\d+\s?[a-zA-Z]?|s\/n)$/i.test(parts[1])) {
    const rest = parts.slice(2).join(", ");
    const floorDoor = /^(\S+)\s+(\S{1,4})$/.exec(rest);
    return { street: parts[0], number: parts[1], floor: floorDoor ? floorDoor[1] : rest, door: floorDoor ? floorDoor[2] : "" };
  }
  return { street: address.trim(), number: "", floor: "", door: "" };
}

/** Nombre del circuito en las tablas de receptores: «C1 Alumbrado (8 puntos)». */
export function circuitWithPoints(circuit: Pick<Circuit, "code" | "name" | "points" | "use">): string {
  const points =
    circuit.points !== null ? ` (${circuit.points} ${circuit.use === "lighting" ? (circuit.points === 1 ? "punto" : "puntos") : circuit.points === 1 ? "toma" : "tomas"})` : "";
  return `${[circuit.code.trim(), circuit.name.trim()].filter(Boolean).join(" ")}${points}`;
}

/**
 * Los `count` circuitos más significativos por su carga y su caída de tensión
 * (lo que piden los cuadros resumen que solo tienen sitio para «los circuitos
 * principales»): primero los de mayor caída de alumbrado y de fuerza y,
 * después, los de más potencia. Se devuelven en el orden del cuadro eléctrico.
 */
export function mostSignificant(entries: CircuitResult[], count: number, result: Pick<DossierResult, "worstLightingId" | "worstPowerId">): { shown: CircuitResult[]; rest: CircuitResult[] } {
  const worst = (entry: CircuitResult) => (entry.circuit.id === result.worstLightingId || entry.circuit.id === result.worstPowerId ? 1 : 0);
  const ranked = [...entries].sort((a, b) => worst(b) - worst(a) || (b.circuit.powerW ?? 0) - (a.circuit.powerW ?? 0));
  const chosen = new Set(ranked.slice(0, Math.max(0, count)));
  return { shown: entries.filter((entry) => chosen.has(entry)), rest: entries.filter((entry) => !chosen.has(entry)) };
}
