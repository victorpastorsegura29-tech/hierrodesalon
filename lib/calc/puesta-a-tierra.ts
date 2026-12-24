// E6 · Puesta a tierra (REBT, ITC-BT-18).
//
// Estima la resistencia de una toma de tierra a partir de la resistividad del
// terreno y de los electrodos, con las fórmulas de la tabla 5 de la ITC-BT-18:
//   Pica vertical         R = ρ / L
//   Conductor enterrado   R = 2 · ρ / L
//   Placa                 R = 0,8 · ρ / P (vertical) o 1,6 · ρ / P (horizontal, GUÍA-BT-18)
// Varios electrodos unidos se suman en paralelo: 1/R = Σ 1/Ri. Vale si las picas
// van separadas al menos el doble de su longitud; en un conductor corto, las que
// no caben con esa separación no se cuentan. Así sale también la tabla A de la
// GUÍA-BT-26, donde una pica de 2 m equivale a 4 m de conductor.
//
// Es una estimación: el reglamento obliga a medir la resistencia al acabar.

import { z } from "zod";
import { formatCompact, formatNumber } from "@/lib/formato";
import {
  EARTH_ELECTRODE_FACTORS,
  EARTH_ROD_MIN_SPACING_RATIO,
  EARTH_TARGETS,
  TERRAIN_MEANS,
  TERRAIN_RANGES,
  TRANSFORMER_EARTH_SEPARATION,
  type TerrainResistivity,
} from "@/lib/normativa/itc-bt-18";
import { TOUCH_VOLTAGE_LIMIT_V } from "@/lib/normativa/rebt";
import { NORMATIVE_VERSION } from "@/lib/normativa/version";
import { NEAR_LIMIT_RATIO } from "./caida-tension";
import { LIMIT_TOLERANCE, positiveNumber } from "./comun";
import type { CalcResult, CalcStep, CalcWarning, ComplianceStatus, NormativeLimit } from "./tipos";

// ---------------------------------------------------------------------------
// Datos de entrada
// ---------------------------------------------------------------------------

export type EarthTargetId = keyof typeof EARTH_TARGETS;
const targetIds = Object.keys(EARTH_TARGETS) as [EarthTargetId, ...EarthTargetId[]];

const count = z.number().int().min(1).max(500);

export const earthInputSchema = z
  .object({
    terrain: z.discriminatedUnion("kind", [
      /** Terreno de las tablas 3 o 4 de la ITC-BT-18. */
      z.object({ kind: z.literal("type"), id: z.string().max(24) }),
      /** Resistividad medida o conocida, en Ω·m. */
      z.object({ kind: z.literal("resistivity"), ohmM: positiveNumber }),
      /** Resistencia medida en una pica de prueba: ρ = R · L. */
      z.object({ kind: z.literal("testRod"), ohm: positiveNumber, lengthM: positiveNumber }),
    ]),
    rods: z.object({ count, lengthM: positiveNumber }).optional(),
    /** Conductor desnudo enterrado. En anillo cerrado o en línea recta. */
    conductor: z.object({ lengthM: positiveNumber, ring: z.boolean() }).optional(),
    plates: z.object({ count, widthM: positiveNumber, heightM: positiveNumber, position: z.enum(["vertical", "horizontal"]) }).optional(),
    target: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("reference"), id: z.enum(targetIds) }),
      /** RA · IΔn ≤ U (ITC-BT-24, apdo. 4.1.2). */
      z.object({ kind: z.literal("rcd"), sensitivityMa: positiveNumber, conductive: z.boolean() }),
      z.object({ kind: z.literal("custom"), ohm: positiveNumber }),
    ]),
    /** Distancia al centro de transformación (ITC-BT-18, apdo. 11). */
    transformer: z.object({ faultCurrentA: positiveNumber, slowClearing: z.boolean() }).optional(),
  })
  .refine((input) => input.rods !== undefined || input.conductor !== undefined || input.plates !== undefined, "Falta el electrodo");

export type EarthInput = z.infer<typeof earthInputSchema>;

// ---------------------------------------------------------------------------
// Resultado
// ---------------------------------------------------------------------------

/** Lo que habría que poner para llegar al valor pedido, cambiando un solo dato. */
export interface EarthSuggestion {
  field: "rods" | "conductor" | "plates";
  /** Número de picas o de placas, o metros de conductor. */
  value: number;
  /** Resistencia que quedaría, en ohmios. */
  ohm: number;
}

export interface EarthResult extends CalcResult {
  /** Resistencia estimada, en ohmios (igual que `value`). */
  resistanceOhm: number;
  /** Resistividad con la que se calcula, en Ω·m. */
  resistivityOhmM: number;
  /** Resistencia con el mejor y el peor terreno de la horquilla de la tabla 3. `null` si hay un solo valor. */
  rangeOhm: { min: number; max: number } | null;
  /** Picas que cuentan con su separación mínima. */
  effectiveRods: number;
  /** Separación mínima entre picas, en metros. `null` si no hay más de una. */
  rodSpacingM: number | null;
  limitOhm: number;
  /** IΔn máxima con esta resistencia: U / R, en miliamperios, a 50 V y a 24 V. */
  maxSensitivityMa: { normal: number; conductive: number };
  suggestion: EarthSuggestion | null;
  /** Distancia mínima a la tierra del centro de transformación, en metros. */
  transformerDistanceM: number | null;
}

// ---------------------------------------------------------------------------
// Piezas del cálculo
// ---------------------------------------------------------------------------

/** Más de estas picas o placas no es una solución razonable: hay que buscar otra (criterio de la herramienta). */
const MAX_SUGGESTED_UNITS = 60;
const MAX_SUGGESTED_CONDUCTOR_M = 2000;

export function findTerrain(id: string): TerrainResistivity | undefined {
  return [...TERRAIN_MEANS, ...TERRAIN_RANGES].find((terrain) => terrain.id === id);
}

/** Resistividad de cálculo y su horquilla. Con un terreno de la tabla 3 se toma el valor más alto, el desfavorable. */
export function resolveResistivity(terrain: EarthInput["terrain"]): { ohmM: number; min: number; max: number } | null {
  if (terrain.kind === "resistivity") return { ohmM: terrain.ohmM, min: terrain.ohmM, max: terrain.ohmM };
  if (terrain.kind === "testRod") {
    const ohmM = terrain.ohm * terrain.lengthM;
    return { ohmM, min: ohmM, max: ohmM };
  }
  const found = findTerrain(terrain.id);
  return found ? { ohmM: found.maxOhmM, min: found.minOhmM, max: found.maxOhmM } : null;
}

/** Picas que caben unidas al conductor con la separación mínima (el doble de su longitud). */
export function rodsThatFit(conductor: { lengthM: number; ring: boolean }, rodLengthM: number): number {
  const gaps = Math.floor((conductor.lengthM / (EARTH_ROD_MIN_SPACING_RATIO * rodLengthM)) * (1 + LIMIT_TOLERANCE));
  // En un anillo hay tantos huecos como picas; en línea recta cabe una más
  return conductor.ring ? Math.max(1, gaps) : gaps + 1;
}

type Electrodes = Pick<EarthInput, "rods" | "conductor" | "plates">;

function effectiveRodCount({ rods, conductor }: Electrodes): number {
  if (!rods) return 0;
  return conductor ? Math.min(rods.count, rodsThatFit(conductor, rods.lengthM)) : rods.count;
}

const platePerimeter = (plates: NonNullable<EarthInput["plates"]>) => 2 * (plates.widthM + plates.heightM);
const plateFactor = (plates: NonNullable<EarthInput["plates"]>) =>
  plates.position === "vertical" ? EARTH_ELECTRODE_FACTORS.plateVertical : EARTH_ELECTRODE_FACTORS.plateHorizontal;

/** Conductancia de los electrodos dividida entre la conductividad del terreno (1/m): R = ρ / geometría. */
function geometry(electrodes: Electrodes): number {
  const { rods, conductor, plates } = electrodes;
  return (
    (rods ? (effectiveRodCount(electrodes) * rods.lengthM) / EARTH_ELECTRODE_FACTORS.rod : 0) +
    (conductor ? conductor.lengthM / EARTH_ELECTRODE_FACTORS.conductor : 0) +
    (plates ? (plates.count * platePerimeter(plates)) / plateFactor(plates) : 0)
  );
}

/** Resistencia de tierra de los electrodos en paralelo, en ohmios. */
export function earthResistance(resistivityOhmM: number, electrodes: Electrodes): number {
  return resistivityOhmM / geometry(electrodes);
}

const within = (value: number, limit: number) => value <= limit * (1 + LIMIT_TOLERANCE);
const ceil = (value: number) => Math.ceil(value * (1 - LIMIT_TOLERANCE));

/** Qué cambiar para bajar hasta el valor pedido: más picas, más conductor o más placas. */
function suggest(input: EarthInput, resistivityOhmM: number, limitOhm: number): EarthSuggestion | null {
  const { rods, conductor, plates } = input;
  const needed = resistivityOhmM / limitOhm;
  const check = (electrodes: Electrodes, field: EarthSuggestion["field"], value: number): EarthSuggestion | null => {
    const ohm = earthResistance(resistivityOhmM, electrodes);
    return within(ohm, limitOhm) ? { field, value, ohm } : null;
  };
  if (rods) {
    const rest = geometry({ conductor, plates });
    const total = Math.max(1, ceil(((needed - rest) * EARTH_ELECTRODE_FACTORS.rod) / rods.lengthM));
    const fits = conductor ? total <= rodsThatFit(conductor, rods.lengthM) : true;
    if (fits && total <= MAX_SUGGESTED_UNITS) {
      const suggestion = check({ ...input, rods: { ...rods, count: total } }, "rods", total);
      if (suggestion) return suggestion;
    }
  }
  if (conductor) {
    const spacing = rods ? EARTH_ROD_MIN_SPACING_RATIO * rods.lengthM : 0;
    // Con las picas de ahora bien separadas, el conductor que falta
    const rodGeometry = rods ? (rods.count * rods.lengthM) / EARTH_ELECTRODE_FACTORS.rod : 0;
    const roomForRods = rods ? spacing * (conductor.ring ? rods.count : rods.count - 1) : 0;
    const lengthM = Math.ceil(Math.max((needed - rodGeometry - geometry({ plates })) * EARTH_ELECTRODE_FACTORS.conductor, roomForRods, conductor.lengthM));
    if (lengthM > MAX_SUGGESTED_CONDUCTOR_M) return null;
    return check({ ...input, conductor: { ...conductor, lengthM } }, "conductor", lengthM);
  }
  if (plates) {
    const total = Math.max(1, ceil(((needed - geometry({ rods })) * plateFactor(plates)) / platePerimeter(plates)));
    if (total <= MAX_SUGGESTED_UNITS) return check({ ...input, plates: { ...plates, count: total } }, "plates", total);
  }
  return null;
}

// ---------------------------------------------------------------------------
// Cálculo
// ---------------------------------------------------------------------------

/**
 * Resistencia de tierra estimada y comparación con el valor que se busca.
 * Los datos deben haber pasado antes por `earthInputSchema`. Devuelve `null` si
 * el terreno no está en las tablas.
 */
export function calculateEarth(input: EarthInput): EarthResult | null {
  const terrain = resolveResistivity(input.terrain);
  if (!terrain) return null;
  const { rods, conductor, plates, target, transformer } = input;
  const resistivityOhmM = terrain.ohmM;
  const rho = formatCompact(resistivityOhmM, 1);
  const effectiveRods = effectiveRodCount(input);
  const resistanceOhm = earthResistance(resistivityOhmM, input);
  const ohmText = (value: number) => `${formatNumber(value, value < 10 ? 2 : 1)} Ω`;

  // ----- Valor con el que se compara -----
  let limit: NormativeLimit;
  if (target.kind === "reference") {
    const { ohm, label, reference } = EARTH_TARGETS[target.id];
    limit = { value: ohm, unit: "Ω", label, reference };
  } else if (target.kind === "rcd") {
    const voltage = target.conductive ? TOUCH_VOLTAGE_LIMIT_V.conductive : TOUCH_VOLTAGE_LIMIT_V.normal;
    limit = {
      value: (1000 * voltage) / target.sensitivityMa,
      unit: "Ω",
      label: `Máximo con ${formatCompact(target.sensitivityMa)} mA y ${voltage} V`,
      reference: "ITC-BT-24, apdo. 4.1.2",
    };
  } else {
    limit = { value: target.ohm, unit: "Ω", label: "Valor que buscas", reference: "dato tuyo" };
  }
  const compliant = within(resistanceOhm, limit.value);
  const status: ComplianceStatus = !compliant ? "no-cumple" : resistanceOhm >= limit.value * NEAR_LIMIT_RATIO ? "limite" : "cumple";

  // ----- Paso a paso -----
  const steps: CalcStep[] = [];
  if (input.terrain.kind === "testRod") {
    steps.push({
      title: "Resistividad del terreno, con la pica de prueba",
      formula: "ρ = R · L (ITC-BT-18, tabla 5)",
      substitution: `ρ = ${formatCompact(input.terrain.ohm)} · ${formatCompact(input.terrain.lengthM)}`,
      result: `${rho} Ω·m`,
    });
  } else if (input.terrain.kind === "type") {
    const found = findTerrain(input.terrain.id)!;
    const isMean = TERRAIN_MEANS.some((candidate) => candidate.id === found.id);
    steps.push({
      title: `Resistividad del terreno (ITC-BT-18, tabla ${isMean ? 4 : 3})`,
      formula: found.minOhmM === found.maxOhmM ? found.name : `${found.name}: de ${formatCompact(found.minOhmM)} a ${formatCompact(found.maxOhmM)} Ω·m`,
      substitution: found.minOhmM === found.maxOhmM ? `ρ = ${rho}` : "Se toma el valor más alto, el desfavorable",
      result: `${rho} Ω·m`,
    });
  }
  const parts: number[] = [];
  if (conductor) {
    const ohm = (EARTH_ELECTRODE_FACTORS.conductor * resistivityOhmM) / conductor.lengthM;
    parts.push(ohm);
    steps.push({
      title: "Conductor enterrado (ITC-BT-18, tabla 5)",
      formula: "R = 2 · ρ / L",
      substitution: `R = 2 · ${rho} / ${formatCompact(conductor.lengthM)}`,
      result: ohmText(ohm),
    });
  }
  if (rods) {
    const one = resistivityOhmM / rods.lengthM;
    parts.push(one / effectiveRods);
    steps.push({
      title: rods.count === 1 ? "Pica vertical (ITC-BT-18, tabla 5)" : "Picas en paralelo (ITC-BT-18, tabla 5)",
      formula: rods.count === 1 ? "R = ρ / L" : "R = ρ / (n · L)",
      substitution: rods.count === 1 ? `R = ${rho} / ${formatCompact(rods.lengthM)}` : `R = ${rho} / (${effectiveRods} · ${formatCompact(rods.lengthM)})`,
      result: ohmText(one / effectiveRods),
    });
  }
  if (plates) {
    const factor = plateFactor(plates);
    const perimeterM = platePerimeter(plates);
    const ohm = (factor * resistivityOhmM) / (perimeterM * plates.count);
    parts.push(ohm);
    steps.push({
      title: `${plates.count === 1 ? "Placa" : "Placas en paralelo"} en posición ${plates.position} (${plates.position === "vertical" ? "ITC-BT-18, tabla 5" : "GUÍA-BT-18"})`,
      formula: `R = ${formatCompact(factor)} · ρ / ${plates.count === 1 ? "P" : "(n · P)"}`,
      substitution: `R = ${formatCompact(factor)} · ${rho} / ${plates.count === 1 ? formatCompact(perimeterM) : `(${plates.count} · ${formatCompact(perimeterM)})`}`,
      result: ohmText(ohm),
    });
  }
  if (parts.length > 1) {
    steps.push({
      title: "Todos los electrodos unidos, en paralelo",
      formula: "1 / R = 1 / R1 + 1 / R2",
      substitution: `1 / R = ${parts.map((part) => `1 / ${formatNumber(part, 2)}`).join(" + ")}`,
      result: ohmText(resistanceOhm),
    });
  }
  if (target.kind === "rcd") {
    steps.push({
      title: "Resistencia máxima con ese diferencial (esquema TT, ITC-BT-24)",
      formula: "RA · IΔn ≤ U",
      substitution: `RA ≤ ${target.conductive ? TOUCH_VOLTAGE_LIMIT_V.conductive : TOUCH_VOLTAGE_LIMIT_V.normal} / ${formatCompact(target.sensitivityMa / 1000)}`,
      result: ohmText(limit.value),
    });
  }
  steps.push({
    title: `Comparación (${limit.reference})`,
    formula: "R ≤ valor buscado",
    substitution: `${ohmText(resistanceOhm)} ${compliant ? "≤" : ">"} ${ohmText(limit.value)}`,
    result: compliant ? "CUMPLE" : "NO CUMPLE",
  });

  // ----- Distancia al centro de transformación -----
  let transformerDistanceM: number | null = null;
  if (transformer) {
    const { lowResistivityOhmM, minDistanceM, fastClearingV, slowClearingV, reference } = TRANSFORMER_EARTH_SEPARATION;
    const voltage = transformer.slowClearing ? slowClearingV : fastClearingV;
    const formulaM = (resistivityOhmM * transformer.faultCurrentA) / (2 * Math.PI * voltage);
    const low = resistivityOhmM < lowResistivityOhmM;
    transformerDistanceM = low ? minDistanceM : Math.max(minDistanceM, formulaM);
    steps.push({
      title: `Distancia a la tierra del centro de transformación (${reference})`,
      formula: low ? `Con menos de ${lowResistivityOhmM} Ω·m` : "D = ρ · Id / (2 · π · U), con un mínimo de 15 m",
      substitution: low ? "D = 15 m" : `D = ${rho} · ${formatCompact(transformer.faultCurrentA)} / (2 · π · ${formatCompact(voltage)})`,
      result: `${formatNumber(transformerDistanceM, 1)} m`,
    });
  }

  // ----- Avisos -----
  const warnings: CalcWarning[] = [];
  const rodSpacingM = rods && rods.count > 1 ? EARTH_ROD_MIN_SPACING_RATIO * rods.lengthM : null;
  if (rods && effectiveRods < rods.count) {
    warnings.push({
      code: "rods-too-close",
      message: `En ${formatCompact(conductor!.lengthM)} m de conductor caben ${effectiveRods} ${effectiveRods === 1 ? "pica" : "picas"} de ${formatCompact(rods.lengthM)} m separadas ${formatCompact(rodSpacingM ?? 0)} m, el doble de su longitud. Las demás apenas bajan la resistencia y no se cuentan.`,
    });
  }
  if (resistivityOhmM > 10_000) {
    warnings.push({ code: "resistivity-very-high", message: `${rho} Ω·m es más que cualquier terreno de la ITC-BT-18. Comprueba el dato.` });
  }
  if (rods && rods.lengthM > 30) {
    warnings.push({ code: "rod-very-long", message: "Una pica de más de 30 m es poco habitual. Comprueba que la longitud es la de una sola pica, en metros." });
  }
  const minM = input.terrain.kind === "type" && terrain.min !== terrain.max ? terrain : null;

  return {
    label: "Resistencia de tierra",
    value: resistanceOhm,
    unit: "Ω",
    decimals: resistanceOhm < 10 ? 2 : 1,
    status,
    limit,
    steps,
    warnings,
    normativeVersion: NORMATIVE_VERSION,
    resistanceOhm,
    resistivityOhmM,
    rangeOhm: minM ? { min: earthResistance(minM.min, input), max: earthResistance(minM.max, input) } : null,
    effectiveRods,
    rodSpacingM,
    limitOhm: limit.value,
    maxSensitivityMa: {
      normal: (1000 * TOUCH_VOLTAGE_LIMIT_V.normal) / resistanceOhm,
      conductive: (1000 * TOUCH_VOLTAGE_LIMIT_V.conductive) / resistanceOhm,
    },
    suggestion: compliant ? null : suggest(input, resistivityOhmM, limit.value),
    transformerDistanceM,
  };
}
