// E11 · Diámetro mínimo del tubo (REBT, ITC-BT-21).
//
// Dos maneras:
//  - Por tabla: conductores unipolares iguales → diámetro exterior mínimo de
//    las tablas 2 (superficie), 5 (empotrado) o 9 (enterrado).
//  - Por sección ocupada: para más conductores, secciones distintas o cables
//    con cubierta, la sección interior del tubo debe ser como mínimo 2,5
//    (superficie), 3 (empotrado) o 4 (enterrado) veces la ocupada por los
//    cables. Da el diámetro INTERIOR mínimo: el exterior depende del fabricante.
//
// Los valores salen de /lib/normativa/itc-bt-21.ts (comprobados en el BOE).

import { z } from "zod";
import { formatCompact, formatNumber } from "@/lib/formato";
import { CONDUIT_TABLES, minimumConduitDiameter, type ConduitMounting } from "@/lib/normativa/itc-bt-21";
import { NORMATIVE_VERSION } from "@/lib/normativa/version";
import { positiveNumber } from "./comun";
import type { CalcResult, CalcStep, CalcWarning } from "./tipos";

const mountings = ["surface", "embedded", "buried"] as const satisfies ReadonlyArray<ConduitMounting>;

export const conduitByTableSchema = z.object({
  mode: z.literal("table"),
  mounting: z.enum(mountings),
  sectionMm2: positiveNumber,
  /** Conductores que van dentro del tubo, contando neutro y protección. */
  conductors: z.number().int().min(1).max(200),
});

export const conduitByFillSchema = z.object({
  mode: z.literal("fill"),
  mounting: z.enum(mountings),
  /** Grupos de cables iguales: diámetro exterior de cada cable y cuántos van. */
  cables: z
    .array(z.object({ outerDiameterMm: positiveNumber, count: z.number().int().min(1).max(200) }))
    .min(1)
    .max(20),
});

export const conduitInputSchema = z.discriminatedUnion("mode", [conduitByTableSchema, conduitByFillSchema]);
export type ConduitInput = z.infer<typeof conduitInputSchema>;

export interface ConduitResult extends CalcResult {
  /** Diámetro mínimo en mm: exterior (tabla) o interior (sección ocupada). `value` es el mismo. */
  diameterMm: number;
  kind: "outer" | "inner";
  /** Solo por sección ocupada: sección de los cables y sección interior mínima, en mm². */
  occupiedMm2?: number;
  requiredMm2?: number;
}

/** Resultado imposible con la tabla: dice por qué. */
export interface ConduitOutsideTable {
  ok: false;
  reason: "section-not-in-table" | "too-many-conductors" | "empty-cell";
  message: string;
}

export type ConduitOutcome = { ok: true; result: ConduitResult } | ConduitOutsideTable;

export function calculateConduit(input: ConduitInput): ConduitOutcome {
  const table = CONDUIT_TABLES[input.mounting];
  const warnings: CalcWarning[] = [];

  if (input.mode === "table") {
    const row = table.rows.find((candidate) => candidate.sectionMm2 === input.sectionMm2);
    if (!row) {
      return {
        ok: false,
        reason: "section-not-in-table",
        message: `La ${table.reference} no recoge ${formatCompact(input.sectionMm2)} mm². Usa «Por sección ocupada» con el diámetro del cable.`,
      };
    }
    const maxConductors = table.conductorCounts[table.conductorCounts.length - 1];
    if (input.conductors > maxConductors) {
      return {
        ok: false,
        reason: "too-many-conductors",
        message: `La ${table.reference} llega hasta ${maxConductors} conductores. Para ${input.conductors}, usa «Por sección ocupada»: la sección interior del tubo debe ser ${formatCompact(table.fillRatioBeyondTable)} veces la de los cables.`,
      };
    }
    const diameter = minimumConduitDiameter(input.mounting, input.sectionMm2, input.conductors);
    if (diameter === null) {
      return {
        ok: false,
        reason: "empty-cell",
        message: `La ${table.reference} no da diámetro para ${input.conductors} conductores de ${formatCompact(input.sectionMm2)} mm². Usa «Por sección ocupada».`,
      };
    }
    const column =
      input.mounting === "buried" && input.conductors <= table.conductorCounts[0]
        ? `${table.conductorCounts[0]} conductores o menos`
        : `${input.conductors} ${input.conductors === 1 ? "conductor" : "conductores"}`;
    const steps: CalcStep[] = [
      {
        title: `${table.name}: ${table.reference}`,
        formula: "Fila de la sección · columna del número de conductores",
        substitution: `${formatCompact(input.sectionMm2)} mm² · ${column}`,
        result: `Ø ${diameter} mm`,
      },
    ];
    if (input.conductors === 1) {
      warnings.push({ code: "single-conductor", message: "Un solo conductor por tubo es raro: comprueba que has contado fases, neutro y protección." });
    }
    return {
      ok: true,
      result: {
        label: "Diámetro exterior mínimo",
        value: diameter,
        unit: "mm",
        decimals: 0,
        status: "informativo",
        steps,
        warnings,
        normativeVersion: NORMATIVE_VERSION,
        diameterMm: diameter,
        kind: "outer",
      },
    };
  }

  // ----- Por sección ocupada -----
  const occupiedMm2 = input.cables.reduce((sum, cable) => sum + cable.count * Math.PI * (cable.outerDiameterMm / 2) ** 2, 0);
  const requiredMm2 = occupiedMm2 * table.fillRatioBeyondTable;
  const innerDiameter = Math.sqrt((4 * requiredMm2) / Math.PI);
  const ratio = formatCompact(table.fillRatioBeyondTable);
  const terms = input.cables.map((cable) => `${cable.count} · π · ${formatCompact(cable.outerDiameterMm)}² / 4`).join(" + ");
  const steps: CalcStep[] = [
    {
      title: "Sección que ocupan los cables",
      formula: "S cables = Σ n · π · d² / 4",
      substitution: `S cables = ${terms}`,
      result: `${formatNumber(occupiedMm2, 1)} mm²`,
    },
    {
      title: `Sección interior mínima del tubo (${table.name.toLowerCase()}, ${table.reference.replace(/, tabla \d+/, "")})`,
      formula: `S tubo ≥ ${ratio} · S cables`,
      substitution: `S tubo ≥ ${ratio} · ${formatNumber(occupiedMm2, 1)}`,
      result: `${formatNumber(requiredMm2, 1)} mm²`,
    },
    {
      title: "Diámetro interior mínimo",
      formula: "D = √(4 · S tubo / π)",
      substitution: `D = √(4 · ${formatNumber(requiredMm2, 1)} / π)`,
      result: `${formatNumber(innerDiameter, 1)} mm`,
    },
  ];
  warnings.push({
    code: "inner-diameter",
    message: "Es el diámetro INTERIOR. Elige en el catálogo del fabricante un tubo cuyo diámetro interior sea igual o mayor.",
  });
  return {
    ok: true,
    result: {
      label: "Diámetro interior mínimo",
      value: innerDiameter,
      unit: "mm",
      decimals: 1,
      status: "informativo",
      steps,
      warnings,
      normativeVersion: NORMATIVE_VERSION,
      diameterMm: innerDiameter,
      kind: "inner",
      occupiedMm2,
      requiredMm2,
    },
  };
}

/** Secciones de la tabla, para las sugerencias del formulario. */
export const CONDUIT_TABLE_SECTIONS = CONDUIT_TABLES.surface.rows.map((row) => row.sectionMm2);
