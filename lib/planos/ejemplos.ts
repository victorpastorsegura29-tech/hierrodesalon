// Planos de ejemplo que se pueden abrir desde la web sin subir ningún archivo.
// Están descritos a mano (retícula de estancias, huecos y mecanismos) y se
// convierten en un DXF de verdad con el mismo generador que usan los tests,
// así que pasan por el lector igual que un plano subido por el usuario.

import { writeDxf } from "./escribir-dxf";
import { generatePlan, NAMING_STYLES, type OpeningSpec, type PlanSpec, type PointSpec } from "./generador";

export interface ExamplePlan {
  id: string;
  name: string;
  description: string;
  fileName: string;
  spec: PlanSpec;
}

const NO_EXTRAS: PlanSpec["extras"] = {
  furniture: false,
  dimensions: false,
  frame: false,
  legend: false,
  hiddenLayer: false,
  areaTexts: false,
  mtext: false,
  centeredText: true,
};

/** Puerta con su hoja y su arco. */
function door(vertical: boolean, line: number, start: number, width: number, side: 1 | -1, hingeAtEnd = false): OpeningSpec {
  return { vertical, line, start, width, symbol: "arc", side, hingeAtEnd };
}

/** Ventana dibujada (hueco en el muro con sus líneas de carpintería). */
function window(vertical: boolean, line: number, start: number, width: number): OpeningSpec {
  return { vertical, line, start, width, symbol: "gap-lines" };
}

function point(kind: PointSpec["kind"], x: number, y: number, angleDeg = 90): PointSpec {
  return { kind, x, y, angleDeg };
}

// ---------------------------------------------------------------------------
// Piso de tres dormitorios, muros de doble línea, dibujado en milímetros
// ---------------------------------------------------------------------------
// Retícula (en metros). Abajo los tres dormitorios, en medio el pasillo y
// arriba cocina, baño y salón. Los muros tienen 15 cm: sus caras quedan a
// 7,5 cm de cada línea de la retícula, y ahí van los mecanismos.
const flat: PlanSpec = {
  xs: [0, 3.4, 5.6, 10.4],
  ys: [0, 3.4, 4.8, 8.6],
  cells: [
    [0, 1, 2],
    [3, 3, 3],
    [4, 5, 6],
  ],
  rooms: [
    { label: "DORMITORIO 1", type: "bedroom" },
    { label: "DORMITORIO 2", type: "bedroom" },
    { label: "DORMITORIO PRINCIPAL", type: "bedroom" },
    { label: "PASILLO", type: "hall" },
    { label: "COCINA", type: "kitchen" },
    { label: "BAÑO", type: "bathroom" },
    { label: "SALÓN", type: "living" },
  ],
  wallM: 0.15,
  wallStyle: "polylines",
  doors: [
    door(true, 0, 3.7, 0.9, 1), // entrada, al pasillo
    door(false, 1, 1.3, 0.8, -1),
    door(false, 1, 4.0, 0.8, -1),
    door(false, 1, 7.0, 0.8, -1),
    door(false, 2, 1.3, 0.8, 1),
    door(false, 2, 4.0, 0.8, 1),
    door(false, 2, 7.5, 0.8, 1),
  ],
  windows: [
    window(false, 0, 1.0, 1.2),
    window(false, 0, 3.9, 1.0),
    window(false, 0, 7.2, 1.4),
    window(false, 3, 1.0, 1.2),
    window(false, 3, 4.2, 0.6),
    window(false, 3, 7.2, 1.8),
  ],
  points: [
    point("panel", 0.5, 3.475, 90),
    // Puntos de luz
    point("light", 1.7, 1.7),
    point("light", 4.5, 1.7),
    point("light", 8.0, 1.7),
    point("light", 2.6, 4.1),
    point("light", 7.8, 4.1),
    point("light", 1.7, 6.7),
    point("light", 4.5, 6.7),
    point("light", 8.0, 6.0),
    point("light", 8.0, 7.6),
    // Interruptores, junto a cada puerta
    point("switch", 2.4, 3.325, 270),
    point("switch", 5.05, 3.325, 270),
    point("switch", 8.1, 3.325, 270),
    point("switch", 1.0, 4.725, 270),
    point("switch", 2.4, 4.875, 90),
    point("switch", 5.05, 4.875, 90),
    point("switch", 8.6, 4.875, 90),
    // Tomas de uso general
    point("socket", 0.075, 1.0, 0),
    point("socket", 0.075, 2.4, 0),
    point("socket", 3.325, 1.2, 180),
    point("socket", 3.475, 2.0, 0),
    point("socket", 5.525, 1.0, 180),
    point("socket", 5.675, 1.2, 0),
    point("socket", 10.325, 1.0, 180),
    point("socket", 10.325, 2.4, 180),
    point("socket", 5.0, 3.475, 90),
    point("socket", 5.675, 6.0, 0),
    point("socket", 5.675, 7.6, 0),
    point("socket", 10.325, 5.6, 180),
    point("socket", 10.325, 7.4, 180),
    point("socket", 9.6, 8.525, 270),
    point("telecom", 10.325, 6.5, 180),
    point("airConditioning", 6.6, 8.525, 270),
    // Cocina y baño
    point("socket", 0.075, 5.6, 0),
    point("socket", 0.075, 6.4, 0),
    point("socket", 0.075, 7.2, 0),
    point("cooker", 0.075, 7.9, 0),
    point("washer", 3.325, 7.8, 180),
    point("washer", 3.325, 7.0, 180),
    point("socket", 5.525, 6.2, 180),
  ],
  naming: NAMING_STYLES[0],
  unit: "mm",
  declareUnit: true,
  origin: { x: 0, y: 0 },
  extras: { ...NO_EXTRAS, furniture: true, areaTexts: true },
};

// ---------------------------------------------------------------------------
// Apartamento pequeño, muros de una sola línea, dibujado en metros
// ---------------------------------------------------------------------------
const studio: PlanSpec = {
  xs: [0, 4.4, 6.8],
  ys: [0, 2.6, 5.6],
  cells: [
    [0, 1],
    [0, 2],
  ],
  rooms: [
    { label: "Salón", type: "living" },
    { label: "Baño", type: "bathroom" },
    { label: "Cocina", type: "kitchen" },
  ],
  wallM: 0,
  wallStyle: "lines",
  doors: [door(false, 0, 0.6, 0.9, 1), door(true, 1, 1.0, 0.7, 1), door(true, 1, 3.4, 0.8, 1)],
  windows: [window(true, 0, 2.2, 1.6), window(false, 2, 5.0, 1.0), window(true, 2, 1.0, 0.6)],
  points: [
    point("panel", 0.3, 0, 90),
    point("light", 2.2, 1.5),
    point("light", 2.2, 4.0),
    point("light", 5.6, 1.3),
    point("light", 5.6, 4.1),
    point("switch", 1.8, 0, 90),
    point("switch", 4.4, 2.0, 0),
    point("switch", 4.4, 4.5, 0),
    point("socket", 0, 0.8, 0),
    point("socket", 0, 4.6, 0),
    point("socket", 2.0, 5.6, 270),
    point("socket", 3.4, 5.6, 270),
    point("telecom", 2.7, 5.6, 270),
    point("socket", 6.8, 0.5, 180),
    point("socket", 6.8, 3.2, 180),
    point("socket", 6.8, 4.0, 180),
    point("cooker", 6.8, 4.8, 180),
    point("washer", 5.8, 2.6, 90),
  ],
  naming: NAMING_STYLES[1],
  unit: "m",
  declareUnit: true,
  origin: { x: 0, y: 0 },
  extras: NO_EXTRAS,
};

export const EXAMPLE_PLANS: ExamplePlan[] = [
  {
    id: "piso",
    name: "Piso de 3 dormitorios",
    description: "Muros de doble línea, puertas con su hoja, dibujado en milímetros.",
    fileName: "ejemplo-piso-3-dormitorios.dxf",
    spec: flat,
  },
  {
    id: "apartamento",
    name: "Apartamento pequeño",
    description: "Muros de una sola línea y capas con nombres abreviados, dibujado en metros.",
    fileName: "ejemplo-apartamento.dxf",
    spec: studio,
  },
];

/** Texto DXF de un plano de ejemplo. */
export function exampleDxf(example: ExamplePlan): string {
  return writeDxf(generatePlan(example.spec).drawing);
}
