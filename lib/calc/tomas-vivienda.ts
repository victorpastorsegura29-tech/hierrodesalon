// T2 · Número de tomas y registros por vivienda (ICT, RD 346/2011).
//
// A partir del número de estancias (sin contar baños ni trasteros) devuelve
// las tomas mínimas de RTV, de cable de pares trenzados y de cable coaxial,
// los registros de toma y el registro de terminación de red.
//
// Las reglas de mínimos salen de /lib/normativa/ict.ts. Las de locales y
// oficinas no están cargadas: en ese caso el cálculo lo dice y no inventa nada.

import { z } from "zod";
import {
  DWELLING_OUTLET_RULES,
  PREMISES_OUTLET_RULES,
  type OutletRule,
} from "@/lib/normativa/ict";
import { NORMATIVE_VERSION } from "@/lib/normativa/version";
import { positiveNumber } from "./comun";
import type { CalcResult, CalcStep, CalcWarning } from "./tipos";

// ---------------------------------------------------------------------------
// Datos de entrada
// ---------------------------------------------------------------------------

const rooms = z.number().int().min(1).finite();

export const outletsInputSchema = z.discriminatedUnion("propertyType", [
  z.object({
    propertyType: z.literal("dwelling"),
    /** Estancias de la vivienda, sin contar baños ni trasteros. */
    rooms,
  }),
  z.object({
    propertyType: z.literal("premises"),
    rooms,
    /** Superficie útil del local, en m². */
    surfaceM2: positiveNumber,
  }),
  z.object({
    propertyType: z.literal("office"),
    rooms,
    surfaceM2: positiveNumber,
  }),
]);

export type OutletsInput = z.infer<typeof outletsInputSchema>;
export type PropertyType = OutletsInput["propertyType"];

export const PROPERTY_TYPE_NAMES: Record<PropertyType, string> = {
  dwelling: "Vivienda",
  premises: "Local",
  office: "Oficina",
};

// ---------------------------------------------------------------------------
// Resultado
// ---------------------------------------------------------------------------

export interface OutletsResult extends CalcResult {
  rooms: number;
  /** Tomas de RTV (radio y televisión). */
  rtvOutlets: number;
  /** Registros de toma de cable de pares trenzados. */
  twistedPairRegisters: number;
  /** De esos registros, cuántos llevan base doble (dos conectores RJ45). */
  twistedPairDoubleRegisters: number;
  /** Conectores RJ45 en total. */
  rj45Connectors: number;
  /** Tomas de cable coaxial de banda ancha. */
  coaxialOutlets: number;
  /** Registros de toma en total (igual que `value`). */
  outletRegisters: number;
  /** Registros de terminación de red (donde van los PAU). */
  networkTerminationRegisters: number;
}

/** Sin reglas cargadas para el tipo de inmueble no hay resultado. */
export type OutletsOutcome =
  | { ok: true; result: OutletsResult }
  | { ok: false; code: "rules-pending"; message: string };

// ---------------------------------------------------------------------------
// Cálculo
// ---------------------------------------------------------------------------

/** Aplica una regla "una toma por cada N estancias o fracción, con un mínimo". */
export function applyOutletRule(roomCount: number, rule: OutletRule): number {
  return Math.max(Math.ceil(roomCount / rule.roomsPerOutlet), rule.minimum);
}

function ruleFormula(rule: OutletRule): string {
  return rule.roomsPerOutlet === 1
    ? `máx(estancias; ${rule.minimum})`
    : `máx(⌈estancias / ${rule.roomsPerOutlet}⌉; ${rule.minimum})`;
}

function ruleSubstitution(roomCount: number, rule: OutletRule): string {
  return rule.roomsPerOutlet === 1
    ? `máx(${roomCount}; ${rule.minimum})`
    : `máx(⌈${roomCount} / ${rule.roomsPerOutlet}⌉; ${rule.minimum})`;
}

/**
 * Calcula las tomas y registros mínimos.
 * Los datos deben haber pasado antes por `outletsInputSchema`.
 */
export function calculateOutlets(input: OutletsInput): OutletsOutcome {
  const isDwelling = input.propertyType === "dwelling";
  const rtvRule = isDwelling ? DWELLING_OUTLET_RULES.rtv : PREMISES_OUTLET_RULES.rtv;
  const pairRule = isDwelling ? DWELLING_OUTLET_RULES.twistedPairRegisters : PREMISES_OUTLET_RULES.twistedPairRegisters;
  const coaxialRule = isDwelling ? DWELLING_OUTLET_RULES.coaxial : PREMISES_OUTLET_RULES.coaxial;

  if (!rtvRule || !pairRule || !coaxialRule) {
    return {
      ok: false,
      code: "rules-pending",
      message:
        "Las reglas de mínimos para locales y oficinas todavía no están cargadas: dependen de si la distribución interior está definida. De momento esta calculadora solo resuelve viviendas.",
    };
  }

  const roomCount = input.rooms;
  const rtvOutlets = applyOutletRule(roomCount, rtvRule);
  const twistedPairRegisters = applyOutletRule(roomCount, pairRule);
  const twistedPairDoubleRegisters = Math.min(DWELLING_OUTLET_RULES.twistedPairDoubleRegisters, twistedPairRegisters);
  const rj45Connectors = twistedPairRegisters + twistedPairDoubleRegisters;
  const coaxialOutlets = applyOutletRule(roomCount, coaxialRule);
  const spare = DWELLING_OUTLET_RULES.spareRegistersNearTermination ?? 0;
  const outletRegisters = rtvOutlets + twistedPairRegisters + coaxialOutlets + spare;
  const networkTerminationRegisters = DWELLING_OUTLET_RULES.networkTerminationRegisters;

  const steps: CalcStep[] = [
    {
      title: "Tomas de RTV (radio y televisión)",
      formula: ruleFormula(rtvRule),
      substitution: ruleSubstitution(roomCount, rtvRule),
      result: `${rtvOutlets} tomas`,
    },
    {
      title: "Registros de toma de cable de pares trenzados",
      formula: ruleFormula(pairRule),
      substitution: ruleSubstitution(roomCount, pairRule),
      result: `${twistedPairRegisters} registros`,
    },
    {
      title: "Conectores RJ45",
      formula: "registros + registros con base doble",
      substitution: `${twistedPairRegisters} + ${twistedPairDoubleRegisters}`,
      result: `${rj45Connectors} conectores`,
    },
    {
      title: "Tomas de cable coaxial (banda ancha)",
      formula: ruleFormula(coaxialRule),
      substitution: ruleSubstitution(roomCount, coaxialRule),
      result: `${coaxialOutlets} tomas`,
    },
    {
      title: "Registros de toma en total",
      formula: spare > 0 ? "RTV + pares trenzados + coaxial + configurables" : "RTV + pares trenzados + coaxial",
      substitution:
        spare > 0
          ? `${rtvOutlets} + ${twistedPairRegisters} + ${coaxialOutlets} + ${spare}`
          : `${rtvOutlets} + ${twistedPairRegisters} + ${coaxialOutlets}`,
      result: `${outletRegisters} registros`,
    },
  ];

  const warnings: CalcWarning[] = [];
  if (roomCount > 15) {
    warnings.push({
      code: "rooms-very-many",
      message: `${roomCount} estancias es muy poco habitual. Recuerda que no se cuentan los baños ni los trasteros.`,
    });
  }

  return {
    ok: true,
    result: {
      label: "Registros de toma",
      value: outletRegisters,
      unit: outletRegisters === 1 ? "registro" : "registros",
      decimals: 0,
      status: "informativo",
      steps,
      warnings,
      normativeVersion: NORMATIVE_VERSION,
      rooms: roomCount,
      rtvOutlets,
      twistedPairRegisters,
      twistedPairDoubleRegisters,
      rj45Connectors,
      coaxialOutlets,
      outletRegisters,
      networkTerminationRegisters,
    },
  };
}
