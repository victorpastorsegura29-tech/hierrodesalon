// Variantes difíciles de los planos al azar: girados un ángulo cualquiera,
// reflejados, lejos del origen o metidos enteros en un bloque con otra escala.

import { analyzePlan } from "@/lib/planos/analizar";
import { writeDxf } from "@/lib/planos/escribir-dxf";
import { generatePlan, type PlanSpec } from "@/lib/planos/generador";
import { UNIT_FACTORS } from "@/lib/planos/parametros";
import { createRandom } from "./aleatorio";
import { checkAnalysis, STRICT, type CheckResult } from "./comprobar";
import { frameOf, placementMatrix, transformDrawing, wrapInBlock, type Placement } from "./transformar";

export interface Variant {
  kind: "rotated" | "wrapped";
  placement: Placement;
  /** Solo para «wrapped»: nombre del bloque y unidad del dibujo que lo contiene. */
  blockName: string;
  outerUnit: PlanSpec["unit"];
}

const ANGLES = [90, 180, 270, 30, 45, 60, -17.3, 1.5, -0.4, 123.456, 211.7, -88.2];
const BLOCK_NAMES = ["PLANTA_VIVIENDA", "XREF$0$PLANO", "A$C5E412F7", "Bloque1", "planta baja"];
const INSUNITS: Record<string, number> = { mm: 4, cm: 5, m: 6 };

/** Variante que le toca a cada semilla (siempre la misma). */
export function variantForSeed(seed: number, spec: PlanSpec): Variant {
  const random = createRandom(seed * 7919 + 13);
  const kind = random.chance(0.6) ? "rotated" : "wrapped";
  const rotationDeg = random.chance(0.75) ? random.pick(ANGLES) : Math.round(random.range(-180, 180, 0.001) * 1000) / 1000;
  const outerUnit = kind === "wrapped" && random.chance(0.5) ? random.pick(["mm", "cm", "m"] as const) : spec.unit;
  const reach = 30 / UNIT_FACTORS[outerUnit];
  return {
    kind,
    placement: {
      rotationDeg: kind === "wrapped" && random.chance(0.3) ? 0 : rotationDeg,
      mirror: random.chance(0.3),
      offset: random.chance(0.5) ? { x: 0, y: 0 } : { x: Math.round(random.range(-reach, reach, reach / 1000)), y: Math.round(random.range(-reach, reach, reach / 1000)) },
    },
    blockName: random.pick(BLOCK_NAMES),
    outerUnit,
  };
}

/** Genera el plano, le aplica la variante, lo analiza y lo comprueba contra la verdad original. */
export function checkVariant(spec: PlanSpec, variant: Variant): CheckResult {
  const generated = generatePlan(spec);
  const { placement } = variant;
  const inner = UNIT_FACTORS[spec.unit];
  let drawing = generated.drawing;
  let unit: PlanSpec["unit"] = spec.unit;
  if (variant.kind === "rotated") {
    drawing = transformDrawing(drawing, placement);
  } else {
    unit = variant.outerUnit;
    // Escala de la inserción: la que hace falta para que el bloque mida lo mismo en la unidad de fuera.
    drawing = wrapInBlock(drawing, variant.blockName, placement, inner / UNIT_FACTORS[unit], spec.declareUnit ? INSUNITS[unit] : null);
  }
  const outer = UNIT_FACTORS[unit];
  const drawnM = placementMatrix({ ...placement, offset: { x: placement.offset.x * outer, y: placement.offset.y * outer } });
  const dxf = writeDxf(drawing);
  const analysis = analyzePlan(dxf);
  return checkAnalysis({ ...spec, unit }, generated, analysis, dxf, { ...STRICT, frame: frameOf(drawnM, analysis.alignment) });
}
