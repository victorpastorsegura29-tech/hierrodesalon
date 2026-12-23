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

export function exampleTakeoffs(): Record<"piso" | "edificio", Takeoff> {
  const plan = EXAMPLE_PLANS.find((item) => item.id === "piso")!;
  const block = EXAMPLE_BUILDINGS.find((item) => item.id === "edificio")!;
  const flat = analyzeBuilding([{ name: plan.fileName, source: parseDxf(exampleDxf(plan)) }]);
  const building = analyzeBuilding([{ name: block.fileName, source: parseDxf(exampleBuildingDxf(block)) }]);
  return {
    // En el piso, una fila por circuito: son pocos y llevan el color del modelo.
    piso: {
      rows: flat.circuits.map((circuit) => ({
        label: `${circuit.id} ${circuit.name}`,
        color: circuitColor(circuit.code),
        cableM: Math.round(circuit.cableOrderM),
        conduitM: Math.round(circuit.conduitOrderM),
      })),
      cableM: Math.round(flat.totals.cableM),
      conduitM: Math.round(flat.totals.conduitM),
    },
    // En el edificio hay decenas de circuitos: el cable, por secciones.
    edificio: {
      rows: building.totals.cableBySection.map(({ sectionMm2, meters }) => ({
        label: `Cable de ${String(sectionMm2).replace(".", ",")} mm²`,
        cableM: Math.round(meters),
      })),
      cableM: Math.round(building.totals.cableM),
      conduitM: Math.round(building.totals.conduitM),
    },
  };
}
