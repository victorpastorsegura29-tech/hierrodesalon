// Formas de instalación que admite una línea de la memoria y la intensidad
// admisible que les da el reglamento: las filas de la tabla 1 de la ITC-BT-19 y,
// además, los cables enterrados, que son lo normal en la derivación individual
// de una vivienda unifamiliar.

import { AMPACITY_TABLES } from "@/lib/normativa/intensidades";
import { BT19_METHODS, bt19Ampacity } from "@/lib/normativa/itc-bt-19";
import type { ConductorMaterial, Insulation } from "@/lib/normativa/rebt";
import type { LineMethod } from "./tipos";

export const LINE_METHODS: Record<LineMethod, { name: string; short: string }> = {
  ...BT19_METHODS,
  D1: { name: "Cables enterrados bajo tubo", short: "Enterrado bajo tubo" },
  D2: { name: "Cables enterrados directamente en el terreno", short: "Enterrado sin tubo" },
};

export const LINE_METHOD_IDS = ["A", "A2", "B", "B2", "C", "E", "F", "G", "D1", "D2"] as const satisfies ReadonlyArray<LineMethod>;

export const isBuriedMethod = (method: LineMethod): method is "D1" | "D2" => method === "D1" || method === "D2";

export interface TableAmpacity {
  ampacityA: number;
  /** Tabla de la que sale: "ITC-BT-19, tabla 1". */
  reference: string;
}

export const METHOD_REFERENCES = {
  air: "ITC-BT-19, tabla 1",
  D1: "GUÍA-BT-19, tabla D",
  D2: "ITC-BT-07, tablas 4 y 5",
} as const;

/** Intensidad admisible de la tabla que corresponde a la forma de instalación, o `null` si no la trae. */
export function lineTableAmpacity(
  line: { method: LineMethod; insulation: Insulation; material: ConductorMaterial },
  loadedConductors: 2 | 3,
  sectionMm2: number,
): TableAmpacity | null {
  const { method, insulation, material } = line;
  if (!isBuriedMethod(method)) {
    const ampacityA = material === "copper" ? bt19Ampacity(method, insulation, loadedConductors, sectionMm2) : null;
    return ampacityA === null ? null : { ampacityA, reference: METHOD_REFERENCES.air };
  }
  // Enterrado sin tubo hay una tabla para unipolares y otra para mangueras: sin saber cuál es, se toma la menor
  const values = AMPACITY_TABLES.filter(
    (table) => table.method === method && table.material === material && table.insulation === insulation && table.loadedConductors === loadedConductors,
  ).flatMap((table) => table.rows.filter((row) => row.sectionMm2 === sectionMm2).map((row) => row.ampacityA));
  return values.length === 0 ? null : { ampacityA: Math.min(...values), reference: METHOD_REFERENCES[method] };
}
