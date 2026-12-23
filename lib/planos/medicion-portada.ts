// Medición de los dos planos de ejemplo de la portada. Sale del mismo análisis
// que el modelo 3D (app/modelos/[archivo]/route.ts), así que las cifras de la
// tabla son las del dibujo. Se calcula al compilar: solo debe importarla una
// página de servidor, para no mandar el lector de planos al navegador.

import { circuitColor } from "@/app/planos/colores";
import { parseDxf } from "./dxf";
import { analyzeBuilding } from "./edificio";
import { EXAMPLE_BUILDINGS, exampleBuildingDxf } from "./ejemplo-edificio";
import { EXAMPLE_PLANS, exampleDxf } from "./ejemplos";

export interface TakeoffRow {
  label: string;
  /** Color del circuito en el modelo 3D. */
  color?: string;
  cableM: number;
  conduitM?: number;
}

export interface Takeoff {
  rows: TakeoffRow[];
  cableM: number;
  conduitM: number;
}

/**
 * Metros enteros que suman lo mismo que el total redondeado: se quitan los
 * decimales y los metros que faltan van a las filas que más han perdido.
 */
function wholeMetres(values: number[], total: number): number[] {
  const whole = values.map(Math.floor);
  const missing = Math.round(total) - whole.reduce((sum, value) => sum + value, 0);
  const byRemainder = values.map((value, index) => ({ index, rest: value - Math.floor(value) })).sort((a, b) => b.rest - a.rest);
  for (const { index } of byRemainder.slice(0, Math.max(0, missing))) whole[index] += 1;
  return whole;
}

export function exampleTakeoffs(): Record<"piso" | "edificio", Takeoff> {
  const plan = EXAMPLE_PLANS.find((item) => item.id === "piso")!;
  const block = EXAMPLE_BUILDINGS.find((item) => item.id === "edificio")!;
  const flat = analyzeBuilding([{ name: plan.fileName, source: parseDxf(exampleDxf(plan)) }]);
  const building = analyzeBuilding([{ name: block.fileName, source: parseDxf(exampleBuildingDxf(block)) }]);
  const flatCable = wholeMetres(flat.circuits.map((circuit) => circuit.cableOrderM), flat.totals.cableM);
  const flatConduit = wholeMetres(flat.circuits.map((circuit) => circuit.conduitOrderM), flat.totals.conduitM);
  const sections = building.totals.cableBySection;
  const sectionCable = wholeMetres(sections.map((row) => row.meters), building.totals.cableM);
  return {
    // En el piso, una fila por circuito: son pocos y llevan el color del modelo.
    piso: {
      rows: flat.circuits.map((circuit, index) => ({
        label: `${circuit.id} ${circuit.name}`,
        color: circuitColor(circuit.code),
        cableM: flatCable[index],
        conduitM: flatConduit[index],
      })),
      cableM: Math.round(flat.totals.cableM),
      conduitM: Math.round(flat.totals.conduitM),
    },
    // En el edificio hay decenas de circuitos: el cable, por secciones.
    edificio: {
      rows: sections.map(({ sectionMm2 }, index) => ({
        label: `Cable de ${String(sectionMm2).replace(".", ",")} mm²`,
        cableM: sectionCable[index],
      })),
      cableM: Math.round(building.totals.cableM),
      conduitM: Math.round(building.totals.conduitM),
    },
  };
}
