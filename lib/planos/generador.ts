// Generador de planos de vivienda en DXF.
//
// A partir de una descripción sencilla (una retícula de estancias, puertas,
// ventanas y puntos eléctricos) dibuja el plano como lo haría un delineante:
// muros de doble línea con sus jambas, hojas de puerta, rótulos, bloques para
// los mecanismos... y con distintas «manías» de dibujo (nombres de capa,
// unidades, estilos de puerta) para comprobar que el lector las entiende todas.
//
// Junto al dibujo devuelve la «verdad» del plano (superficies exactas, puntos
// y la planta), que es contra lo que se comparan los tests.
//
// Se usa en dos sitios: los planos de ejemplo de la web y la batería de tests.

import type { PointKind, RoomType } from "./clasificar";
import type { Point2 } from "./dxf";
import type { DrawBlock, DrawItem, Drawing } from "./escribir-dxf";
import { UNIT_FACTORS } from "./parametros";

// ---------------------------------------------------------------------------
// Descripción del plano
// ---------------------------------------------------------------------------

/** Tipos de punto que sabe dibujar el generador. */
export type SpecKind = Extract<
  PointKind,
  "panel" | "light" | "switch" | "socket" | "cooker" | "washer" | "dryer" | "heating" | "airConditioning" | "telecom"
>;

export interface NamingStyle {
  id: string;
  layers: {
    wall: string;
    door: string;
    window: string;
    text: string;
    furniture: string;
    dimensions: string;
    /** Capa de cada tipo de punto. */
    points: Record<SpecKind, string>;
  };
  /** Nombre del bloque de cada tipo de punto. */
  blocks: Record<SpecKind, string>;
  /** Atributos que lleva cada inserción (para los estilos que nombran por atributo). */
  attributes?: Partial<Record<SpecKind, Record<string, string>>>;
  doorBlock: string;
}

export interface OpeningSpec {
  /** `true` = hueco en un muro vertical (en la línea `xs[line]`); `false` = en uno horizontal (`ys[line]`). */
  vertical: boolean;
  line: number;
  /** Coordenada donde empieza el hueco a lo largo del muro, en metros. */
  start: number;
  width: number;
  /**
   * Cómo se dibuja. Puertas: "arc" (hoja y arco), "bulge" (polilínea con
   * curvatura), "block" (bloque girado y reflejado) o "none" (solo el hueco).
   * Ventanas: "lines" (el muro no se corta), "gap-lines" (hueco con la
   * ventana dibujada) o "none" (solo el hueco).
   */
  symbol: "arc" | "bulge" | "block" | "none" | "lines" | "gap-lines";
  /** Hacia qué lado abre la hoja (1 o −1) y en qué jamba va la bisagra. */
  side?: 1 | -1;
  hingeAtEnd?: boolean;
}

export interface PointSpec {
  kind: SpecKind;
  x: number;
  y: number;
  /** Hacia dónde mira el símbolo (hacia dentro de la estancia), en grados. */
  angleDeg: number;
}

export interface PlanSpec {
  /** Líneas de la retícula en metros. */
  xs: number[];
  ys: number[];
  /** Estancia de cada casilla: `cells[fila][columna]`, la fila 0 es la de abajo. −1 = exterior. */
  cells: number[][];
  rooms: Array<{ label: string; type: RoomType }>;
  /** Grosor de los muros en metros. 0 = muros de una sola línea. */
  wallM: number;
  wallStyle: "lines" | "polylines" | "legacy-polylines";
  doors: OpeningSpec[];
  windows: OpeningSpec[];
  points: PointSpec[];
  naming: NamingStyle;
  unit: "mm" | "cm" | "m";
  /** Escribir la unidad en la cabecera del archivo. */
  declareUnit: boolean;
  /** Desplazamiento del dibujo respecto al origen, en metros. */
  origin: Point2;
  /**
   * Pilares: rectángulos macizos, en metros. Los que tocan un muro salen como
   * un resalte de la pared (pilar adosado); los demás, como un rectángulo suelto.
   * Solo con muros de doble línea.
   */
  pillars?: Array<{ x0: number; y0: number; x1: number; y1: number }>;
  extras: {
    furniture: boolean;
    dimensions: boolean;
    frame: boolean;
    legend: boolean;
    hiddenLayer: boolean;
    areaTexts: boolean;
    mtext: boolean;
    centeredText: boolean;
  };
}

export interface TruthPoint {
  kind: SpecKind;
  /** Posición en metros, en las coordenadas del dibujo ya pasado a metros. */
  position: Point2;
  /** Índice de la estancia en `rooms`. */
  room: number;
}

export interface PlanTruth {
  /** `inside` es un punto de dentro de la estancia, en metros. */
  rooms: Array<{ label: string; type: RoomType; areaM2: number; inside: Point2 }>;
  points: TruthPoint[];
  /**
   * Planta exacta, como una retícula de rectángulos: `solid[fila][columna]`
   * dice si el rectángulo entre `xs[columna]..xs[columna+1]` e
   * `ys[fila]..ys[fila+1]` es parte de la vivienda (estancia o muro).
   */
  footprint: { xs: number[]; ys: number[]; solid: boolean[][] };
}

export interface GeneratedPlan {
  drawing: Drawing;
  truth: PlanTruth;
}

// ---------------------------------------------------------------------------
// Estilos de nombres
// ---------------------------------------------------------------------------

function sameLayer(layer: string): Record<SpecKind, string> {
  return {
    panel: layer,
    light: layer,
    switch: layer,
    socket: layer,
    cooker: layer,
    washer: layer,
    dryer: layer,
    heating: layer,
    airConditioning: layer,
    telecom: layer,
  };
}

export const NAMING_STYLES: NamingStyle[] = [
  {
    id: "castellano",
    layers: { wall: "MUROS", door: "PUERTAS", window: "VENTANAS", text: "TEXTOS", furniture: "MOBILIARIO", dimensions: "COTAS", points: sameLayer("ELECTRICIDAD") },
    blocks: {
      panel: "CUADRO_GENERAL",
      light: "PUNTO_LUZ",
      switch: "INTERRUPTOR",
      socket: "ENCHUFE",
      cooker: "TOMA_COCINA",
      washer: "TOMA_LAVADORA",
      dryer: "TOMA_SECADORA",
      heating: "TOMA_CALEFACCION",
      airConditioning: "TOMA_AIRE_ACONDICIONADO",
      telecom: "TOMA_TV",
    },
    doorBlock: "PUERTA",
  },
  {
    id: "abreviado",
    layers: {
      wall: "A-MUROS",
      door: "A-CARPINTERIA",
      window: "A-CARPINTERIA",
      text: "A-TEXTOS",
      furniture: "A-MOBILIARIO",
      dimensions: "A-COTAS",
      points: { ...sameLayer("E-FUERZA"), light: "E-ALUMBRADO", switch: "E-ALUMBRADO", panel: "E-CUADROS", telecom: "E-TELECO" },
    },
    blocks: {
      panel: "CGMP",
      light: "PL",
      switch: "INT",
      socket: "TC16A",
      cooker: "TC25A",
      washer: "TC_LAVAVAJILLAS",
      dryer: "TC_SECADORA",
      heating: "TC_RADIADOR",
      airConditioning: "TC_AA",
      telecom: "RJ45",
    },
    doorBlock: "P1H",
  },
  {
    id: "ingles",
    layers: {
      wall: "A-WALL",
      door: "A-DOOR",
      window: "A-GLAZ",
      text: "A-ANNO-TEXT",
      furniture: "A-FURN",
      dimensions: "A-ANNO-DIMS",
      points: { ...sameLayer("E-POWR"), light: "E-LITE", switch: "E-LITE" },
    },
    blocks: {
      panel: "CONSUMER_UNIT",
      light: "LIGHT_POINT",
      switch: "LIGHT_SWITCH",
      socket: "SOCKET_16A",
      cooker: "COOKER_OUTLET",
      washer: "WASHING_MACHINE",
      dryer: "DRYER",
      heating: "HEATER",
      airConditioning: "SPLIT_AC",
      telecom: "TV",
    },
    doorBlock: "DOOR_SINGLE",
  },
  {
    id: "con-acentos",
    layers: {
      wall: "Tabiquería",
      door: "Carpintería",
      window: "Carpintería",
      text: "Rótulos",
      furniture: "Mobiliario",
      dimensions: "Acotación",
      points: sameLayer("Instalación eléctrica"),
    },
    blocks: {
      panel: "Cuadro eléctrico",
      light: "Punto de luz",
      switch: "Conmutador",
      socket: "Base enchufe 16A",
      cooker: "Base 25A cocina",
      washer: "Toma lavadora",
      dryer: "Toma secadora",
      heating: "Emisor térmico",
      airConditioning: "Aire acondicionado",
      telecom: "Toma de TV",
    },
    doorBlock: "Puerta de paso",
  },
  {
    // Todo en la capa "0": no hay capas que ayuden, solo los nombres de los bloques.
    id: "una-capa",
    layers: { wall: "0", door: "0", window: "0", text: "0", furniture: "MUEBLES", dimensions: "COTAS", points: sameLayer("0") },
    blocks: {
      panel: "CUADRO",
      light: "LUMINARIA",
      switch: "INTERRUPTOR",
      socket: "ENCHUFE",
      cooker: "ENCHUFE_COCINA_25A",
      washer: "ENCHUFE_LAVADORA",
      dryer: "ENCHUFE_SECADORA",
      heating: "ENCHUFE_RADIADOR",
      airConditioning: "ENCHUFE_SPLIT",
      telecom: "TOMA_TELEFONO",
    },
    doorBlock: "PUERTA",
  },
  {
    // Bloques con nombres que no dicen nada: se reconocen por la capa.
    id: "por-capas",
    layers: {
      wall: "PAREDES",
      door: "PUERTAS Y VENTANAS",
      window: "PUERTAS Y VENTANAS",
      text: "NOMBRES",
      furniture: "SANITARIOS",
      dimensions: "DIMENSIONES",
      points: {
        panel: "ELEC-CUADRO",
        light: "ELEC-ALUMBRADO",
        switch: "ELEC-INTERRUPTORES",
        socket: "ELEC-ENCHUFES",
        cooker: "ELEC-C3",
        washer: "ELEC-C4",
        dryer: "ELEC-C10",
        heating: "ELEC-C8",
        airConditioning: "ELEC-C9",
        telecom: "ELEC-TV",
      },
    },
    blocks: {
      panel: "S01",
      light: "S02",
      switch: "S03",
      socket: "S04",
      cooker: "S05",
      washer: "S06",
      dryer: "S07",
      heating: "S08",
      airConditioning: "S09",
      telecom: "S10",
    },
    doorBlock: "P80",
  },
  {
    // Un único bloque genérico: el tipo va escrito en un atributo.
    id: "por-atributos",
    layers: { wall: "ARQ_MUROS", door: "ARQ_PUERTAS", window: "ARQ_VENTANAS", text: "ARQ_TEXTO", furniture: "ARQ_MOBILIARIO", dimensions: "ARQ_COTAS", points: sameLayer("INST_ELECTRICA") },
    blocks: {
      panel: "MEC",
      light: "MEC",
      switch: "MEC",
      socket: "MEC",
      cooker: "MEC",
      washer: "MEC",
      dryer: "MEC",
      heating: "MEC",
      airConditioning: "MEC",
      telecom: "MEC",
    },
    attributes: {
      panel: { TIPO: "CUADRO GENERAL" },
      light: { TIPO: "PUNTO DE LUZ", CIRCUITO: "C1" },
      switch: { TIPO: "INTERRUPTOR" },
      socket: { TIPO: "BASE 16A" },
      cooker: { TIPO: "COCINA Y HORNO", CIRCUITO: "C3" },
      washer: { TIPO: "LAVADORA", CIRCUITO: "C4" },
      dryer: { TIPO: "SECADORA", CIRCUITO: "C10" },
      heating: { TIPO: "CALEFACCION", CIRCUITO: "C8" },
      airConditioning: { TIPO: "AIRE ACONDICIONADO", CIRCUITO: "C9" },
      telecom: { TIPO: "TOMA TV" },
    },
    doorBlock: "PUERTA_ABATIBLE",
  },
];

// ---------------------------------------------------------------------------
// Retícula fina: estancias, muros y huecos como rectángulos
// ---------------------------------------------------------------------------

const VOID = -1;
const WALL = -2;
const GAP = -3;

interface FineGrid {
  xs: number[];
  ys: number[];
  /** Etiqueta de cada rectángulo: índice de estancia, VOID, WALL o GAP. */
  labels: number[][];
}

function uniqueSorted(values: number[]): number[] {
  const sorted = [...values].sort((a, b) => a - b);
  const result: number[] = [];
  for (const value of sorted) if (result.length === 0 || value - result[result.length - 1] > 1e-9) result.push(value);
  return result;
}

function buildFineGrid(spec: PlanSpec): FineGrid {
  const half = spec.wallM / 2;
  const xValues: number[] = [];
  const yValues: number[] = [];
  for (const x of spec.xs) xValues.push(x - half, x + half);
  for (const y of spec.ys) yValues.push(y - half, y + half);
  // Las ventanas de estilo "lines" no cortan el muro.
  const cuts = [...spec.doors, ...spec.windows].filter((opening) => opening.symbol !== "lines");
  for (const opening of cuts) {
    (opening.vertical ? yValues : xValues).push(opening.start, opening.start + opening.width);
  }
  const pillars = spec.wallM > 0 ? (spec.pillars ?? []) : [];
  for (const pillar of pillars) {
    xValues.push(pillar.x0, pillar.x1);
    yValues.push(pillar.y0, pillar.y1);
  }
  const xs = uniqueSorted(xValues);
  const ys = uniqueSorted(yValues);
  const columns = spec.xs.length - 1;
  const rows = spec.ys.length - 1;

  /** Casillas de la retícula gruesa que tocan una coordenada: una (interior) o dos (sobre un muro). */
  const touching = (value: number, lines: number[], count: number): number[] => {
    for (let i = 0; i < lines.length; i++) {
      if (Math.abs(value - lines[i]) < half - 1e-9) return [i - 1, i];
    }
    for (let i = 0; i < count; i++) if (value > lines[i] && value < lines[i + 1]) return [i];
    return [-1];
  };
  const cellAt = (row: number, column: number): number =>
    row >= 0 && row < rows && column >= 0 && column < columns ? spec.cells[row][column] : VOID;

  const labels: number[][] = [];
  for (let fy = 0; fy + 1 < ys.length; fy++) {
    const row: number[] = [];
    const cy = (ys[fy] + ys[fy + 1]) / 2;
    for (let fx = 0; fx + 1 < xs.length; fx++) {
      const cx = (xs[fx] + xs[fx + 1]) / 2;
      const around = new Set<number>();
      for (const r of touching(cy, spec.ys, rows)) for (const c of touching(cx, spec.xs, columns)) around.add(cellAt(r, c));
      const values = [...around];
      let label: number;
      if (values.length === 1) label = values[0];
      else label = values.some((value) => value >= 0) ? WALL : VOID;
      if (label === WALL) {
        for (const opening of cuts) {
          const along = opening.vertical ? cy : cx;
          const across = opening.vertical ? cx : cy;
          const line = opening.vertical ? spec.xs[opening.line] : spec.ys[opening.line];
          if (Math.abs(across - line) < half && along > opening.start && along < opening.start + opening.width) label = GAP;
        }
      }
      if (label >= 0 && pillars.some((pillar) => cx > pillar.x0 && cx < pillar.x1 && cy > pillar.y0 && cy < pillar.y1)) label = WALL;
      row.push(label);
    }
    labels.push(row);
  }
  return { xs, ys, labels };
}

interface Edge {
  a: Point2;
  b: Point2;
}

/**
 * Contornos de los muros: polígonos cerrados que rodean cada trozo de muro.
 * Con muros de una línea (grosor 0) devuelve los tramos sueltos entre estancias.
 */
function wallOutlines(spec: PlanSpec, fine: FineGrid): { loops: Point2[][]; lines: Edge[] } {
  const { xs, ys, labels } = fine;
  const rows = labels.length;
  const columns = rows > 0 ? labels[0].length : 0;
  const at = (row: number, column: number): number => (row >= 0 && row < rows && column >= 0 && column < columns ? labels[row][column] : VOID);

  if (spec.wallM === 0) {
    // Muros de una línea: un tramo en cada frontera entre estancias distintas, salvo en los huecos.
    const cuts = [...spec.doors, ...spec.windows].filter((opening) => opening.symbol !== "lines");
    const inOpening = (vertical: boolean, line: number, middle: number): boolean =>
      cuts.some(
        (opening) =>
          opening.vertical === vertical &&
          Math.abs((vertical ? spec.xs[opening.line] : spec.ys[opening.line]) - line) < 1e-9 &&
          middle > opening.start &&
          middle < opening.start + opening.width,
      );
    const lines: Edge[] = [];
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column <= columns; column++) {
        if (at(row, column - 1) === at(row, column)) continue;
        if (inOpening(true, xs[column], (ys[row] + ys[row + 1]) / 2)) continue;
        lines.push({ a: { x: xs[column], y: ys[row] }, b: { x: xs[column], y: ys[row + 1] } });
      }
    }
    for (let row = 0; row <= rows; row++) {
      for (let column = 0; column < columns; column++) {
        if (at(row - 1, column) === at(row, column)) continue;
        if (inOpening(false, ys[row], (xs[column] + xs[column + 1]) / 2)) continue;
        lines.push({ a: { x: xs[column], y: ys[row] }, b: { x: xs[column + 1], y: ys[row] } });
      }
    }
    return { loops: [], lines: mergeCollinear(lines) };
  }

  // Aristas orientadas con el muro a la izquierda.
  const isWall = (row: number, column: number) => at(row, column) === WALL;
  const outgoing = new Map<string, Array<{ to: Point2; used: boolean; dx: number; dy: number }>>();
  const key = (point: Point2) => `${point.x.toFixed(6)}:${point.y.toFixed(6)}`;
  const add = (from: Point2, to: Point2) => {
    const list = outgoing.get(key(from)) ?? [];
    list.push({ to, used: false, dx: Math.sign(to.x - from.x), dy: Math.sign(to.y - from.y) });
    outgoing.set(key(from), list);
  };
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      if (!isWall(row, column)) continue;
      const x0 = xs[column];
      const x1 = xs[column + 1];
      const y0 = ys[row];
      const y1 = ys[row + 1];
      // Recorrido antihorario del rectángulo: el muro queda a la izquierda.
      if (!isWall(row - 1, column)) add({ x: x0, y: y0 }, { x: x1, y: y0 });
      if (!isWall(row, column + 1)) add({ x: x1, y: y0 }, { x: x1, y: y1 });
      if (!isWall(row + 1, column)) add({ x: x1, y: y1 }, { x: x0, y: y1 });
      if (!isWall(row, column - 1)) add({ x: x0, y: y1 }, { x: x0, y: y0 });
    }
  }
  const loops: Point2[][] = [];
  for (const [startKey, list] of outgoing) {
    for (const first of list) {
      if (first.used) continue;
      const startPoint = { x: Number(startKey.split(":")[0]), y: Number(startKey.split(":")[1]) };
      const loop: Point2[] = [startPoint];
      let edge = first;
      for (let guard = 0; guard < 100_000; guard++) {
        edge.used = true;
        const options = (outgoing.get(key(edge.to)) ?? []).filter((candidate) => !candidate.used);
        if (key(edge.to) === startKey && options.length === 0) break;
        loop.push(edge.to);
        if (options.length === 0) break;
        // En un cruce se gira primero a la izquierda: así no se sale del mismo trozo de muro.
        const turn = (candidate: { dx: number; dy: number }) => edge.dx * candidate.dy - edge.dy * candidate.dx;
        const next = [...options].sort((p, q) => turn(q) - turn(p))[0];
        if (key(edge.to) === startKey && turn(next) < 0) break;
        edge = next;
      }
      loops.push(simplifyLoop(loop));
    }
  }
  return { loops, lines: [] };
}

/** Quita los vértices intermedios de los lados rectos de un polígono cerrado. */
function simplifyLoop(loop: Point2[]): Point2[] {
  const result: Point2[] = [];
  const count = loop.length;
  for (let i = 0; i < count; i++) {
    const previous = loop[(i - 1 + count) % count];
    const current = loop[i];
    const next = loop[(i + 1) % count];
    const cross = (current.x - previous.x) * (next.y - current.y) - (current.y - previous.y) * (next.x - current.x);
    if (Math.abs(cross) > 1e-12) result.push(current);
  }
  return result;
}

/** Une los tramos alineados que se tocan por la punta. */
function mergeCollinear(edges: Edge[]): Edge[] {
  const horizontal = new Map<string, Array<[number, number]>>();
  const vertical = new Map<string, Array<[number, number]>>();
  for (const edge of edges) {
    if (Math.abs(edge.a.y - edge.b.y) < 1e-9) {
      const list = horizontal.get(edge.a.y.toFixed(6)) ?? [];
      list.push([Math.min(edge.a.x, edge.b.x), Math.max(edge.a.x, edge.b.x)]);
      horizontal.set(edge.a.y.toFixed(6), list);
    } else {
      const list = vertical.get(edge.a.x.toFixed(6)) ?? [];
      list.push([Math.min(edge.a.y, edge.b.y), Math.max(edge.a.y, edge.b.y)]);
      vertical.set(edge.a.x.toFixed(6), list);
    }
  }
  const merge = (spans: Array<[number, number]>): Array<[number, number]> => {
    const sorted = [...spans].sort((p, q) => p[0] - q[0]);
    const result: Array<[number, number]> = [];
    for (const span of sorted) {
      const last = result[result.length - 1];
      if (last && span[0] <= last[1] + 1e-9) last[1] = Math.max(last[1], span[1]);
      else result.push([span[0], span[1]]);
    }
    return result;
  };
  const merged: Edge[] = [];
  for (const [y, spans] of horizontal) for (const [from, to] of merge(spans)) merged.push({ a: { x: from, y: Number(y) }, b: { x: to, y: Number(y) } });
  for (const [x, spans] of vertical) for (const [from, to] of merge(spans)) merged.push({ a: { x: Number(x), y: from }, b: { x: Number(x), y: to } });
  return merged;
}

// ---------------------------------------------------------------------------
// Bloques de los símbolos
// ---------------------------------------------------------------------------

/** Dibujo de cada símbolo, en metros, con el punto de inserción en el origen y el cuerpo hacia +Y. */
function symbolItems(kind: SpecKind): DrawItem[] {
  const layer = "0";
  const line = (ax: number, ay: number, bx: number, by: number): DrawItem => ({ type: "line", layer, a: { x: ax, y: ay }, b: { x: bx, y: by } });
  switch (kind) {
    case "light":
      return [{ type: "circle", layer, center: { x: 0, y: 0 }, radius: 0.12 }, line(-0.085, -0.085, 0.085, 0.085), line(-0.085, 0.085, 0.085, -0.085)];
    case "switch":
      return [{ type: "circle", layer, center: { x: 0, y: 0.06 }, radius: 0.05 }, line(0.035, 0.095, 0.16, 0.22), line(0.16, 0.22, 0.21, 0.17)];
    case "socket":
      return [{ type: "arc", layer, center: { x: 0, y: 0.1 }, radius: 0.08, startDeg: 180, endDeg: 0 }, line(0, 0, 0, 0.02), line(-0.08, 0.1, 0.08, 0.1)];
    case "panel":
      return [
        { type: "polyline", layer, closed: true, points: [{ x: -0.2, y: 0 }, { x: 0.2, y: 0 }, { x: 0.2, y: 0.1 }, { x: -0.2, y: 0.1 }] },
        line(-0.2, 0, 0.2, 0.1),
      ];
    case "telecom":
      return [{ type: "polyline", layer, closed: true, points: [{ x: -0.07, y: 0 }, { x: 0.07, y: 0 }, { x: 0, y: 0.14 }] }];
    default:
      return [
        { type: "polyline", layer, closed: true, points: [{ x: -0.09, y: 0 }, { x: 0.09, y: 0 }, { x: 0.09, y: 0.16 }, { x: -0.09, y: 0.16 }] },
        line(-0.09, 0, 0.09, 0.16),
      ];
  }
}

// ---------------------------------------------------------------------------
// Generación
// ---------------------------------------------------------------------------

const BULGE_QUARTER = Math.tan(Math.PI / 8);

/** Dibuja el plano descrito por `spec` y devuelve también su «verdad». */
export function generatePlan(spec: PlanSpec): GeneratedPlan {
  const fine = buildFineGrid(spec);
  const scale = 1 / UNIT_FACTORS[spec.unit];
  /** De metros del plano a unidades del dibujo. */
  const place = (point: Point2): Point2 => ({ x: (point.x + spec.origin.x) * scale, y: (point.y + spec.origin.y) * scale });
  const size = (meters: number) => meters * scale;
  const { naming } = spec;
  const half = spec.wallM / 2;
  const items: DrawItem[] = [];
  const blocks = new Map<string, DrawBlock>();
  const layers = new Set<string>(["0"]);
  const push = (item: DrawItem) => {
    layers.add(item.layer);
    items.push(item);
  };
  const line = (layer: string, a: Point2, b: Point2) => push({ type: "line", layer, a: place(a), b: place(b) });

  // ----- Muros -----
  const outlines = wallOutlines(spec, fine);
  for (const loop of outlines.loops) {
    if (spec.wallStyle === "lines") {
      loop.forEach((point, index) => line(naming.layers.wall, point, loop[(index + 1) % loop.length]));
    } else {
      push({ type: "polyline", layer: naming.layers.wall, closed: true, legacy: spec.wallStyle === "legacy-polylines", points: loop.map(place) });
    }
  }
  for (const edge of outlines.lines) line(naming.layers.wall, edge.a, edge.b);

  // ----- Puertas -----
  const ensureDoorBlock = (): string => {
    if (!blocks.has(naming.doorBlock)) {
      // Puerta de ancho 1 (se escala al insertarla): bisagra en el origen, hueco hacia +X y hoja hacia +Y.
      blocks.set(naming.doorBlock, {
        name: naming.doorBlock,
        base: { x: 0, y: 0 },
        items: [
          { type: "line", layer: "0", a: { x: 0, y: 0 }, b: { x: 0, y: 1 } },
          { type: "arc", layer: "0", center: { x: 0, y: 0 }, radius: 1, startDeg: 0, endDeg: 90 },
        ],
      });
    }
    return naming.doorBlock;
  };
  for (const door of spec.doors) {
    if (door.symbol === "none") continue;
    const side = door.side ?? 1;
    const lineAt = door.vertical ? spec.xs[door.line] : spec.ys[door.line];
    const face = lineAt + side * half;
    const hingeAlong = door.hingeAtEnd ? door.start + door.width : door.start;
    const closeAlong = door.hingeAtEnd ? door.start : door.start + door.width;
    // En un muro vertical «a lo largo» es Y; en uno horizontal, X.
    const point = (along: number, across: number): Point2 => (door.vertical ? { x: across, y: along } : { x: along, y: across });
    const hinge = point(hingeAlong, face);
    const leafEnd = point(hingeAlong, face + side * door.width);
    const closed = point(closeAlong, face);
    const angleOf = (target: Point2) => (Math.atan2(target.y - hinge.y, target.x - hinge.x) * 180) / Math.PI;
    // El arco va de la hoja abierta a la posición cerrada: se busca el orden antihorario.
    const leafAngle = angleOf(leafEnd);
    const closedAngle = angleOf(closed);
    const counterclockwise = ((closedAngle - leafAngle + 360) % 360) < 180;

    if (door.symbol === "arc") {
      line(naming.layers.door, hinge, leafEnd);
      push({
        type: "arc",
        layer: naming.layers.door,
        center: place(hinge),
        radius: size(door.width),
        startDeg: counterclockwise ? leafAngle : closedAngle,
        endDeg: counterclockwise ? closedAngle : leafAngle,
      });
    } else if (door.symbol === "bulge") {
      push({
        type: "polyline",
        layer: naming.layers.door,
        closed: false,
        points: [place(hinge), { ...place(leafEnd), bulge: counterclockwise ? BULGE_QUARTER : -BULGE_QUARTER }, place(closed)],
      });
    } else if (door.symbol === "block") {
      // El bloque tiene el hueco hacia +X y la hoja hacia +Y: se gira hasta el hueco real
      // y, si la hoja queda al otro lado, se refleja con una escala negativa.
      const openingAngle = angleOf(closed);
      const needsMirror = !(((leafAngle - openingAngle + 360) % 360) < 180);
      push({
        type: "insert",
        layer: naming.layers.door,
        name: ensureDoorBlock(),
        position: place(hinge),
        rotationDeg: openingAngle,
        scaleX: size(door.width),
        scaleY: needsMirror ? -size(door.width) : size(door.width),
      });
    }
  }

  // ----- Ventanas -----
  for (const window of spec.windows) {
    if (window.symbol === "none") continue;
    const lineAt = window.vertical ? spec.xs[window.line] : spec.ys[window.line];
    const point = (along: number, across: number): Point2 => (window.vertical ? { x: across, y: along } : { x: along, y: across });
    const offsets = window.symbol === "gap-lines" && half > 0 ? [-half, 0, half] : [0];
    for (const offset of offsets) {
      line(naming.layers.window, point(window.start, lineAt + offset), point(window.start + window.width, lineAt + offset));
    }
  }

  // ----- Rótulos de las estancias -----
  const truthRooms = spec.rooms.map((room) => ({ ...room, areaM2: 0, inside: { x: 0, y: 0 } }));
  const labelSpot: Array<{ point: Point2; area: number } | null> = spec.rooms.map(() => null);
  for (let row = 0; row < fine.labels.length; row++) {
    for (let column = 0; column < fine.labels[row].length; column++) {
      const label = fine.labels[row][column];
      if (label < 0) continue;
      const width = fine.xs[column + 1] - fine.xs[column];
      const height = fine.ys[row + 1] - fine.ys[row];
      truthRooms[label].areaM2 += width * height;
      const spot = labelSpot[label];
      if (!spot || width * height > spot.area) {
        labelSpot[label] = { point: { x: fine.xs[column] + width / 2, y: fine.ys[row] + height / 2 }, area: width * height };
      }
    }
  }
  const textHeight = 0.18;
  spec.rooms.forEach((room, index) => {
    const spot = labelSpot[index];
    if (spot) truthRooms[index].inside = { x: spot.point.x + spec.origin.x, y: spot.point.y + spec.origin.y };
    if (!spot || room.label === "") return;
    const area = `${truthRooms[index].areaM2.toFixed(2).replace(".", ",")} m²`;
    if (spec.extras.mtext) {
      push({
        type: "text",
        layer: naming.layers.text,
        mtext: true,
        centered: true,
        position: place(spot.point),
        height: size(textHeight),
        text: `{\\fArial|b1|i0|c0|p34;${room.label}}${spec.extras.areaTexts ? `\\P{\\H0.7x;${area}}` : ""}`,
      });
      return;
    }
    const width = room.label.length * textHeight * 0.6;
    push({
      type: "text",
      layer: naming.layers.text,
      centered: spec.extras.centeredText,
      position: place(spec.extras.centeredText ? spot.point : { x: spot.point.x - width / 2, y: spot.point.y - textHeight / 2 }),
      height: size(textHeight),
      text: room.label,
    });
    if (spec.extras.areaTexts) {
      push({
        type: "text",
        layer: naming.layers.text,
        position: place({ x: spot.point.x - 0.35, y: spot.point.y - textHeight / 2 - 0.3 }),
        height: size(0.12),
        text: area,
      });
    }
  });

  // ----- Puntos eléctricos -----
  const roomOfPoint = (point: PointSpec): number => {
    // Un poco hacia dentro, en la dirección a la que mira el símbolo.
    const angle = (point.angleDeg * Math.PI) / 180;
    const probe = { x: point.x + Math.cos(angle) * (half + 0.05), y: point.y + Math.sin(angle) * (half + 0.05) };
    for (let row = 0; row < fine.labels.length; row++) {
      if (probe.y < fine.ys[row] || probe.y > fine.ys[row + 1]) continue;
      for (let column = 0; column < fine.labels[row].length; column++) {
        if (probe.x < fine.xs[column] || probe.x > fine.xs[column + 1]) continue;
        if (fine.labels[row][column] >= 0) return fine.labels[row][column];
      }
    }
    return -1;
  };
  const truthPoints: TruthPoint[] = [];
  for (const point of spec.points) {
    const name = naming.blocks[point.kind];
    const blockName = name;
    // Con un bloque único para todo (estilo por atributos) el dibujo es siempre el mismo.
    if (!blocks.has(blockName)) {
      blocks.set(blockName, {
        name: blockName,
        base: { x: 0, y: 0 },
        items: scaleItems(symbolItems(new Set(Object.values(naming.blocks)).size === 1 ? "cooker" : point.kind), scale),
      });
    }
    push({
      type: "insert",
      layer: naming.layers.points[point.kind],
      name: blockName,
      position: place(point),
      rotationDeg: point.angleDeg - 90,
      attributes: naming.attributes?.[point.kind],
    });
    truthPoints.push({ kind: point.kind, position: { x: point.x + spec.origin.x, y: point.y + spec.origin.y }, room: roomOfPoint(point) });
  }

  // ----- Extras: lo que hay en un plano real y no debe contar -----
  const minX = spec.xs[0];
  const maxX = spec.xs[spec.xs.length - 1];
  const minY = spec.ys[0];
  const maxY = spec.ys[spec.ys.length - 1];
  if (spec.extras.furniture) {
    // Una cama o una mesa en cada estancia, y electrodomésticos dibujados en planta.
    labelSpot.forEach((spot, index) => {
      if (!spot) return;
      const w = Math.min(0.9, Math.sqrt(spot.area) / 3);
      push({
        type: "polyline",
        layer: naming.layers.furniture,
        closed: true,
        points: [
          place({ x: spot.point.x - w, y: spot.point.y + 0.35 }),
          place({ x: spot.point.x + w, y: spot.point.y + 0.35 }),
          place({ x: spot.point.x + w, y: spot.point.y + 0.35 + w }),
          place({ x: spot.point.x - w, y: spot.point.y + 0.35 + w }),
        ],
      });
      if (spec.rooms[index].type === "kitchen") {
        for (const [offset, name] of [[-0.3, "LAVADORA"], [0.3, "HORNO"], [0.9, "FRIGORIFICO"]] as const) {
          if (!blocks.has(name)) {
            blocks.set(name, { name, base: { x: 0, y: 0 }, items: scaleItems(symbolItems("cooker"), scale * 3) });
          }
          push({ type: "insert", layer: naming.layers.furniture, name, position: place({ x: spot.point.x + offset * 0.5, y: spot.point.y - 0.6 }) });
        }
      }
    });
  }
  if (spec.extras.dimensions) {
    // Líneas de cota por fuera y un eje que cruza toda la planta.
    line(naming.layers.dimensions, { x: minX, y: minY - 0.9 }, { x: maxX, y: minY - 0.9 });
    for (const x of spec.xs) line(naming.layers.dimensions, { x, y: minY - 1.0 }, { x, y: minY - 0.5 });
    line(naming.layers.dimensions, { x: minX - 0.9, y: minY }, { x: minX - 0.9, y: maxY });
    line("EJES", { x: minX - 1.5, y: (minY + maxY) / 2 + 0.07 }, { x: maxX + 1.5, y: (minY + maxY) / 2 + 0.07 });
    push({ type: "text", layer: naming.layers.dimensions, position: place({ x: (minX + maxX) / 2, y: minY - 0.85 }), height: size(0.12), text: (maxX - minX).toFixed(2) });
  }
  if (spec.extras.frame) {
    const frame = [
      { x: minX - 3, y: minY - 3 },
      { x: maxX + 9, y: minY - 3 },
      { x: maxX + 9, y: maxY + 3 },
      { x: minX - 3, y: maxY + 3 },
    ];
    push({ type: "polyline", layer: "MARCO", closed: true, points: frame.map(place) });
    line("CAJETIN", { x: maxX + 4, y: minY - 3 }, { x: maxX + 4, y: minY - 1.5 });
    line("CAJETIN", { x: maxX + 4, y: minY - 1.5 }, { x: maxX + 9, y: minY - 1.5 });
    push({ type: "text", layer: "CAJETIN", position: place({ x: maxX + 4.3, y: minY - 2.4 }), height: size(0.3), text: "PLANTA DE DISTRIBUCIÓN E INSTALACIÓN ELÉCTRICA" });
  }
  if (spec.extras.legend) {
    // Leyenda a la derecha del plano: los mismos símbolos, con su explicación.
    const kinds = [...new Set(spec.points.map((point) => point.kind))];
    kinds.forEach((kind, index) => {
      const at = { x: maxX + 5, y: maxY - index * 0.6 };
      push({
        type: "insert",
        layer: naming.layers.points[kind],
        name: naming.blocks[kind],
        position: place(at),
        attributes: naming.attributes?.[kind],
      });
      push({ type: "text", layer: "LEYENDA", position: place({ x: at.x + 0.5, y: at.y }), height: size(0.14), text: LEGEND_TEXT[kind] });
    });
  }
  const layerList: Array<{ name: string; visible?: boolean }> = [];
  if (spec.extras.hiddenLayer) {
    // Una capa apagada con un estado anterior de la reforma: no debe leerse.
    const hidden = "MUROS-ESTADO-ANTERIOR";
    layerList.push({ name: hidden, visible: false });
    items.push({ type: "line", layer: hidden, a: place({ x: minX, y: minY }), b: place({ x: maxX, y: maxY }) });
    items.push({ type: "line", layer: hidden, a: place({ x: minX, y: maxY }), b: place({ x: maxX, y: minY }) });
  }
  for (const layer of layers) layerList.push({ name: layer });

  // ----- Planta exacta -----
  const solid = fine.labels.map((row) => row.map((label) => label !== VOID));
  const truth: PlanTruth = {
    rooms: truthRooms,
    points: truthPoints,
    footprint: {
      xs: fine.xs.map((x) => x + spec.origin.x),
      ys: fine.ys.map((y) => y + spec.origin.y),
      solid,
    },
  };

  return {
    drawing: {
      insUnits: spec.declareUnit ? { mm: 4, cm: 5, m: 6 }[spec.unit] : null,
      layers: layerList,
      blocks: [...blocks.values()],
      items,
    },
    truth,
  };
}

const LEGEND_TEXT: Record<SpecKind, string> = {
  panel: "Cuadro general de mando y protección",
  light: "Punto de luz",
  switch: "Interruptor",
  socket: "Base de enchufe 16 A",
  cooker: "Toma de cocina y horno 25 A",
  washer: "Toma de lavadora",
  dryer: "Toma de secadora",
  heating: "Toma de calefacción",
  airConditioning: "Toma de aire acondicionado",
  telecom: "Toma de televisión",
};

function scaleItems(items: DrawItem[], scale: number): DrawItem[] {
  const point = (value: Point2): Point2 => ({ x: value.x * scale, y: value.y * scale });
  return items.map((item): DrawItem => {
    switch (item.type) {
      case "line":
        return { ...item, a: point(item.a), b: point(item.b) };
      case "polyline":
        return { ...item, points: item.points.map((vertex) => ({ ...vertex, ...point(vertex) })) };
      case "arc":
        return { ...item, center: point(item.center), radius: item.radius * scale };
      case "circle":
        return { ...item, center: point(item.center), radius: item.radius * scale };
      default:
        return item;
    }
  });
}
