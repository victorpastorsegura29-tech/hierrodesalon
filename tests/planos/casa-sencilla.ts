// Vivienda de prueba con todo lo normal: cinco estancias y un pasillo, puertas
// con su arco, rótulos y un punto de cada circuito básico. 9,3 × 7,2 m entre ejes.

import { writeDxf, type Drawing } from "@/lib/planos/escribir-dxf";
import { generatePlan, NAMING_STYLES, type OpeningSpec, type PlanSpec, type PointSpec } from "@/lib/planos/generador";

const door = (vertical: boolean, line: number, start: number, side: 1 | -1 = 1): OpeningSpec => ({ vertical, line, start, width: 0.8, symbol: "arc", side });
const point = (kind: PointSpec["kind"], x: number, y: number, angleDeg = 90): PointSpec => ({ kind, x, y, angleDeg });

export const HOME_POINTS: PointSpec[] = [
  point("panel", 0.6, 3.06),
  point("light", 2.6, 1.5), point("light", 7.2, 1.5), point("light", 4.6, 3.6), point("light", 1.5, 5.7), point("light", 4.1, 5.7), point("light", 7.2, 5.7),
  point("switch", 2.5, 2.94, 270), point("switch", 7.5, 2.94, 270), point("switch", 2.5, 4.26), point("switch", 4.8, 4.26), point("switch", 7.5, 4.26),
  point("socket", 0.06, 1.0, 0), point("socket", 5.14, 1.0, 180), point("socket", 9.24, 1.0, 180), point("socket", 9.24, 6.0, 180), point("socket", 5.26, 6.0, 0),
  point("socket", 0.06, 5.0, 0), point("socket", 0.06, 5.8, 0), point("socket", 3.16, 5.5, 0),
  point("cooker", 0.06, 6.6, 0), point("washer", 3.04, 6.6, 180),
];

export function homeSpec(overrides: Partial<PlanSpec> = {}): PlanSpec {
  return {
    xs: [0, 3.1, 5.2, 9.3],
    ys: [0, 3.0, 4.2, 7.2],
    cells: [
      [0, 0, 1],
      [2, 2, 2],
      [3, 4, 5],
    ],
    rooms: [
      { label: "SALON", type: "living" },
      { label: "DORMITORIO 1", type: "bedroom" },
      { label: "PASILLO", type: "hall" },
      { label: "COCINA", type: "kitchen" },
      { label: "BAÑO", type: "bathroom" },
      { label: "DORMITORIO 2", type: "bedroom" },
    ],
    wallM: 0.12,
    wallStyle: "lines",
    doors: [door(true, 0, 3.2), door(false, 1, 1.5, -1), door(false, 1, 6.5, -1), door(false, 2, 1.5), door(false, 2, 3.8), door(false, 2, 6.5)],
    windows: [],
    points: HOME_POINTS,
    naming: NAMING_STYLES[0],
    unit: "cm",
    declareUnit: false,
    origin: { x: 0, y: 0 },
    extras: { furniture: false, dimensions: false, frame: false, legend: false, hiddenLayer: false, areaTexts: false, mtext: false, centeredText: true },
    ...overrides,
  };
}

/** El dibujo de la vivienda; `insUnits` es la unidad que declara el archivo (código $INSUNITS). */
export function homeDrawing(spec: PlanSpec = homeSpec(), insUnits: number | null = null): Drawing {
  const drawing = generatePlan(spec).drawing;
  drawing.insUnits = insUnits;
  return drawing;
}

export function homeDxf(spec: PlanSpec = homeSpec(), insUnits: number | null = null): string {
  return writeDxf(homeDrawing(spec, insUnits));
}
