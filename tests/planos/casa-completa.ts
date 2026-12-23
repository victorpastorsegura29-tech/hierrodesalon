// Vivienda inventada con las estancias que no tienen los ejemplos de la web:
// garaje, lavadero, despacho, trastero, vestidor, terraza y salón con cocina.

import { writeDxf } from "@/lib/planos/escribir-dxf";
import { generatePlan, NAMING_STYLES, type OpeningSpec, type PlanSpec, type PointSpec } from "@/lib/planos/generador";

const door = (vertical: boolean, line: number, start: number, width: number, side: 1 | -1): OpeningSpec => ({ vertical, line, start, width, symbol: "arc", side, hingeAtEnd: false });
const hole = (vertical: boolean, line: number, start: number, width: number): OpeningSpec => ({ vertical, line, start, width, symbol: "gap-lines" });
const point = (kind: PointSpec["kind"], x: number, y: number, angleDeg = 90): PointSpec => ({ kind, x, y, angleDeg });

const LIGHTS: Array<[number, number]> = [[3, 2.8], [7.5, 2.8], [10.7, 2.8], [13.7, 2.8], [16.7, 2.8], [20.2, 2.8], [5, 6.2], [15, 6.2], [2, 8.7], [6.5, 8.7], [10.7, 8.7], [13.7, 8.7], [16.7, 8.7], [20.2, 8.7]];

const SPEC: PlanSpec = {
  xs: [0, 6, 9, 12.5, 15, 18.5, 22],
  ys: [0, 5.6, 6.8, 10.6],
  cells: [
    [0, 1, 2, 3, 4, 5],
    [6, 6, 6, 6, 6, 6],
    [7, 7, 8, 9, 10, 11],
  ],
  rooms: [
    { label: "GARAJE", type: "other" },
    { label: "LAVADERO", type: "other" },
    { label: "DESPACHO", type: "other" },
    { label: "TRASTERO", type: "other" },
    { label: "VESTIDOR", type: "other" },
    { label: "TERRAZA", type: "other" },
    { label: "PASILLO", type: "hall" },
    { label: "SALÓN-COCINA", type: "kitchen" },
    { label: "ASEO", type: "bathroom" },
    { label: "BAÑO", type: "bathroom" },
    { label: "DORMITORIO 1", type: "bedroom" },
    { label: "ESTUDIO", type: "other" },
  ],
  wallM: 0.15,
  wallStyle: "polylines",
  doors: [door(true, 0, 5.75, 0.9, 1), ...[4.6, 7, 10.2, 13.2, 16.2, 19.6].map((x) => door(false, 1, x, 0.8, -1)), ...[3.5, 10, 13, 16, 19.5].map((x) => door(false, 2, x, 0.8, 1))],
  // El primero es la puerta del garaje.
  windows: [hole(false, 0, 1.6, 2.6), hole(false, 0, 7, 1), hole(false, 0, 10.2, 1.2), hole(false, 3, 1.2, 1.2), hole(false, 3, 6, 1.8), hole(false, 3, 10.4, 0.6), hole(false, 3, 13.5, 0.6), hole(false, 3, 16.2, 1.2), hole(false, 3, 19.6, 1.2)],
  points: [
    point("panel", 0.6, 5.675),
    ...LIGHTS.map(([x, y]) => point("light", x, y)),
    point("washer", 6.075, 3.2, 0),
    point("dryer", 6.075, 2.4, 0),
    point("heating", 8.925, 0.6, 180),
    point("socket", 9.075, 2.6, 0),
    point("socket", 12.425, 1.5, 180),
    point("cooker", 0.075, 8.6, 0),
    point("socket", 0.075, 9.6, 0),
    point("socket", 2.8, 10.525, 270),
    point("socket", 5.6, 10.525, 270),
    point("telecom", 8.925, 8.6, 180),
    point("socket", 8.925, 9.2, 180),
    point("airConditioning", 8.925, 7.8, 180),
    point("socket", 12.425, 8.2, 180),
    point("socket", 14.925, 8.2, 180),
    point("socket", 18.425, 9.8, 180),
    point("socket", 18.425, 8, 180),
    point("socket", 21.925, 9, 180),
    point("airConditioning", 16.7, 10.525, 270),
    point("heating", 12.575, 7.6, 0),
  ],
  naming: NAMING_STYLES[0],
  unit: "mm",
  declareUnit: true,
  origin: { x: 0, y: 0 },
  extras: { furniture: false, dimensions: false, frame: false, legend: false, hiddenLayer: false, areaTexts: false, mtext: false, centeredText: true },
};

export const fullHouseDxf = (): string => writeDxf(generatePlan(SPEC).drawing);
