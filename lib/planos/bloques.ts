// Biblioteca de bloques DXF gratis: símbolos eléctricos, de telecomunicaciones
// y de edificio que la medición sobre plano reconoce siempre por su nombre.
//
// Cada bloque se dibuja aquí en metros y se escribe en el DXF a la escala de
// la unidad que elija la persona (milímetros, centímetros o metros). El dibujo
// sigue la costumbre de los planos de instalaciones en España (símbolos del
// estilo de la UNE-EN 60617), pero es un criterio de la herramienta: lo que
// importa para el lector es el nombre del bloque, no su dibujo.
//
// Punto de inserción: en los mecanismos de pared, en la cara del muro, con el
// símbolo hacia dentro de la estancia (eje Y del bloque). En los de techo, en
// el centro del símbolo.
//
// Los nombres no llevan el código de circuito (C1, C2...) a propósito: un
// circuito escrito en el nombre manda sobre el que decide la herramienta, y
// una base de enchufe que cae en un baño tiene que poder ir al C5 sola.

import type { PointKind } from "./clasificar";
import type { DrawBlock, DrawItem, Drawing } from "./escribir-dxf";
import { dxfBytes, writeDxf } from "./escribir-dxf";
import type { BuildingSymbolKind, TelecomService } from "./simbolos-edificio";

export type LibraryGroup = "electricidad" | "teleco" | "edificio";

export const LIBRARY_GROUP_NAMES: Record<LibraryGroup, string> = {
  electricidad: "Electricidad",
  teleco: "Telecomunicaciones",
  edificio: "Edificio",
};

/** Dónde se coloca: cambia el punto de inserción. */
export type LibraryMount = "pared" | "techo";

/** Lo que el lector tiene que entender de cada bloque. */
export type LibraryMeaning =
  | { point: Exclude<PointKind, "telecom">; emergency?: boolean }
  | { telecom: "pau" }
  | { telecom: "outlet"; services: TelecomService[] }
  | { building: BuildingSymbolKind };

export interface LibraryBlock {
  name: string;
  title: string;
  /** Una frase para la leyenda: para qué sirve o a qué circuito va. */
  note: string;
  group: LibraryGroup;
  mount: LibraryMount;
  meaning: LibraryMeaning;
  /** Dibujo en metros, en la capa 0 (toma la capa de la inserción). */
  items: DrawItem[];
}

// ---------------------------------------------------------------------------
// Piezas de dibujo (en metros)
// ---------------------------------------------------------------------------

const LAYER = "0";

const line = (ax: number, ay: number, bx: number, by: number): DrawItem => ({ type: "line", layer: LAYER, a: { x: ax, y: ay }, b: { x: bx, y: by } });
const circle = (x: number, y: number, radius: number): DrawItem => ({ type: "circle", layer: LAYER, center: { x, y }, radius });
const arc = (x: number, y: number, radius: number, startDeg: number, endDeg: number): DrawItem => ({
  type: "arc",
  layer: LAYER,
  center: { x, y },
  radius,
  startDeg,
  endDeg,
});
const polygon = (...coordinates: number[]): DrawItem => {
  const points = [];
  for (let index = 0; index < coordinates.length; index += 2) points.push({ x: coordinates[index], y: coordinates[index + 1] });
  return { type: "polyline", layer: LAYER, closed: true, points };
};
const polyline = (...coordinates: number[]): DrawItem => {
  const points = [];
  for (let index = 0; index < coordinates.length; index += 2) points.push({ x: coordinates[index], y: coordinates[index + 1] });
  return { type: "polyline", layer: LAYER, closed: false, points };
};
const rectangle = (x1: number, y1: number, x2: number, y2: number): DrawItem => polygon(x1, y1, x2, y1, x2, y2, x1, y2);

/** Aspa dentro de un círculo (punto de luz). */
function crossedCircle(x: number, y: number, radius: number): DrawItem[] {
  const d = radius * Math.SQRT1_2;
  return [circle(x, y, radius), line(x - d, y - d, x + d, y + d), line(x - d, y + d, x + d, y - d)];
}

/** Base de enchufe: semicírculo abierto hacia la estancia, con su toma de tierra. */
function socket(radius = 0.08): DrawItem[] {
  const y = radius + 0.02;
  return [
    line(0, 0, 0, 0.02),
    arc(0, y, radius, 180, 360),
    line(-radius, y, radius, y),
    // Toma de tierra: trazo y raya paralela por encima.
    line(0, y, 0, y + 0.05),
    line(-radius * 0.75, y + 0.05, radius * 0.75, y + 0.05),
  ];
}

/** Círculo pequeño del mecanismo con su palanca a 45° y el remate. */
function lever(cx: number, cy: number, radius: number, angleDeg: number, length: number): DrawItem[] {
  const angle = (angleDeg * Math.PI) / 180;
  const ux = Math.cos(angle);
  const uy = Math.sin(angle);
  const start = { x: cx + ux * radius, y: cy + uy * radius };
  const end = { x: cx + ux * (radius + length), y: cy + uy * (radius + length) };
  // Remate perpendicular, hacia el lado de las agujas del reloj.
  const tick = 0.05;
  return [line(start.x, start.y, end.x, end.y), line(end.x, end.y, end.x + uy * tick, end.y - ux * tick)];
}

/** Triángulo de las tomas de telecomunicaciones. */
const telecomTriangle = (): DrawItem => polygon(-0.09, 0, 0.09, 0, 0, 0.18);

// ---------------------------------------------------------------------------
// Catálogo
// ---------------------------------------------------------------------------

export const LIBRARY_BLOCKS: readonly LibraryBlock[] = [
  // ----- Electricidad -----
  {
    name: "IC_ELEC_CUADRO_GENERAL",
    title: "Cuadro general de mando y protección",
    note: "De él salen todos los circuitos de la vivienda o del local.",
    group: "electricidad",
    mount: "pared",
    meaning: { point: "panel" },
    items: [rectangle(-0.2, 0, 0.2, 0.12), line(-0.2, 0, 0.2, 0.12), line(-0.2, 0.06, 0, 0.12), line(0, 0, 0.2, 0.06)],
  },
  {
    name: "IC_ELEC_PUNTO_LUZ",
    title: "Punto de luz en techo",
    note: "Alumbrado (C1 en vivienda).",
    group: "electricidad",
    mount: "techo",
    meaning: { point: "light" },
    items: crossedCircle(0, 0, 0.12),
  },
  {
    name: "IC_ELEC_APLIQUE",
    title: "Aplique de pared",
    note: "Punto de luz en pared (C1 en vivienda).",
    group: "electricidad",
    mount: "pared",
    meaning: { point: "light" },
    items: [line(0, 0, 0, 0.05), ...crossedCircle(0, 0.15, 0.1)],
  },
  {
    name: "IC_ELEC_LUMINARIA_LINEAL",
    title: "Luminaria lineal (tubo o regleta LED)",
    note: "Punto de luz en techo (C1 en vivienda).",
    group: "electricidad",
    mount: "techo",
    meaning: { point: "light" },
    items: [rectangle(-0.3, -0.04, 0.3, 0.04), line(-0.3, -0.08, -0.3, 0.08), line(0.3, -0.08, 0.3, 0.08)],
  },
  {
    name: "IC_ELEC_EMERGENCIA",
    title: "Alumbrado de emergencia",
    note: "Se cuenta como punto de luz; en un edificio, aparte como emergencia.",
    group: "electricidad",
    mount: "pared",
    meaning: { point: "light", emergency: true },
    items: [rectangle(-0.16, 0, 0.16, 0.12), ...crossedCircle(0, 0.06, 0.045), line(-0.16, 0.06, -0.045, 0.06), line(0.045, 0.06, 0.16, 0.06)],
  },
  {
    name: "IC_ELEC_INTERRUPTOR",
    title: "Interruptor",
    note: "Mando del alumbrado (va con el C1).",
    group: "electricidad",
    mount: "pared",
    meaning: { point: "switch" },
    items: [line(0, 0, 0, 0.05), circle(0, 0.1, 0.05), ...lever(0, 0.1, 0.05, 45, 0.17)],
  },
  {
    name: "IC_ELEC_INTERRUPTOR_DOBLE",
    title: "Interruptor doble",
    note: "Dos mandos en la misma caja (va con el C1).",
    group: "electricidad",
    mount: "pared",
    meaning: { point: "switch" },
    items: [line(0, 0, 0, 0.05), circle(0, 0.1, 0.05), ...lever(0, 0.1, 0.05, 40, 0.17), ...lever(0, 0.1, 0.05, 75, 0.15)],
  },
  {
    name: "IC_ELEC_CONMUTADOR",
    title: "Conmutador",
    note: "Encender una luz desde dos sitios (va con el C1).",
    group: "electricidad",
    mount: "pared",
    meaning: { point: "switch" },
    items: [line(0, 0, 0, 0.15), circle(0, 0.2, 0.05), ...lever(0, 0.2, 0.05, 45, 0.15), ...lever(0, 0.2, 0.05, 225, 0.15)],
  },
  {
    name: "IC_ELEC_CRUZAMIENTO",
    title: "Conmutador de cruce",
    note: "Encender una luz desde tres sitios o más (va con el C1).",
    group: "electricidad",
    mount: "pared",
    meaning: { point: "switch" },
    items: [
      line(0, 0, 0, 0.15),
      circle(0, 0.2, 0.05),
      ...lever(0, 0.2, 0.05, 45, 0.15),
      ...lever(0, 0.2, 0.05, 225, 0.15),
      ...lever(0, 0.2, 0.05, 135, 0.15),
      ...lever(0, 0.2, 0.05, 315, 0.15),
    ],
  },
  {
    name: "IC_ELEC_PULSADOR",
    title: "Pulsador",
    note: "Mando de alumbrado o de telerruptor (va con el C1).",
    group: "electricidad",
    mount: "pared",
    meaning: { point: "switch" },
    items: [line(0, 0, 0, 0.04), circle(0, 0.1, 0.06), circle(0, 0.1, 0.025)],
  },
  {
    name: "IC_ELEC_BASE_16A",
    title: "Base de enchufe 16 A",
    note: "Uso general (C2). Si cae en baño o cocina, la herramienta la pasa al C5.",
    group: "electricidad",
    mount: "pared",
    meaning: { point: "socket" },
    items: socket(),
  },
  {
    name: "IC_ELEC_BASE_16A_BANO_COCINA",
    title: "Base 16 A de baño o encimera",
    note: "Va al C5 aunque esté fuera del baño o de la cocina.",
    group: "electricidad",
    mount: "pared",
    meaning: { point: "wetSocket" },
    items: [...socket(), polygon(-0.04, 0.09, 0.04, 0.09, 0, 0.04)],
  },
  {
    name: "IC_ELEC_TOMA_COCINA_HORNO",
    title: "Toma de cocina y horno 25 A",
    note: "Circuito C3.",
    group: "electricidad",
    mount: "pared",
    meaning: { point: "cooker" },
    items: [rectangle(-0.13, 0, 0.13, 0.24), ...socket().map((item) => shift(item, 0, 0.02))],
  },
  {
    name: "IC_ELEC_TOMA_LAVADORA",
    title: "Toma de lavadora",
    note: "Circuito C4.",
    group: "electricidad",
    mount: "pared",
    meaning: { point: "washer" },
    items: [rectangle(-0.13, 0, 0.13, 0.26), circle(0, 0.13, 0.09), circle(0, 0.13, 0.03)],
  },
  {
    name: "IC_ELEC_TOMA_LAVAVAJILLAS",
    title: "Toma de lavavajillas",
    note: "Circuito C4.",
    group: "electricidad",
    mount: "pared",
    meaning: { point: "washer" },
    items: [rectangle(-0.13, 0, 0.13, 0.26), line(-0.09, 0.07, 0.09, 0.07), line(-0.09, 0.13, 0.09, 0.13), line(-0.09, 0.19, 0.09, 0.19)],
  },
  {
    name: "IC_ELEC_TOMA_TERMO",
    title: "Toma de termo eléctrico",
    note: "Circuito C4.",
    group: "electricidad",
    mount: "pared",
    meaning: { point: "washer" },
    items: [line(0, 0, 0, 0.02), circle(0, 0.14, 0.12), line(-0.12, 0.14, 0.12, 0.14), line(0, 0.06, 0, 0.22)],
  },
  {
    name: "IC_ELEC_TOMA_SECADORA",
    title: "Toma de secadora",
    note: "Circuito C10.",
    group: "electricidad",
    mount: "pared",
    meaning: { point: "dryer" },
    items: [rectangle(-0.13, 0, 0.13, 0.26), circle(0, 0.13, 0.09), line(-0.09, 0.13, 0.09, 0.13)],
  },
  {
    name: "IC_ELEC_TOMA_CALEFACCION",
    title: "Toma de calefacción eléctrica",
    note: "Circuito C8.",
    group: "electricidad",
    mount: "pared",
    meaning: { point: "heating" },
    items: [rectangle(-0.2, 0, 0.2, 0.12), ...[-0.12, -0.04, 0.04, 0.12].map((x) => line(x, 0, x, 0.12))],
  },
  {
    name: "IC_ELEC_TOMA_AIRE_ACONDICIONADO",
    title: "Toma de aire acondicionado",
    note: "Circuito C9.",
    group: "electricidad",
    mount: "pared",
    meaning: { point: "airConditioning" },
    items: [
      rectangle(-0.2, 0, 0.2, 0.16),
      line(-0.06, 0.08, 0.06, 0.08),
      line(-0.03, 0.028, 0.03, 0.132),
      line(-0.03, 0.132, 0.03, 0.028),
    ],
  },
  {
    name: "IC_ELEC_DOMOTICA",
    title: "Domótica o seguridad",
    note: "Circuito C11.",
    group: "electricidad",
    mount: "pared",
    meaning: { point: "automation" },
    items: [line(0, 0, 0, 0.02), polygon(0, 0.02, 0.1, 0.12, 0, 0.22, -0.1, 0.12), circle(0, 0.12, 0.035)],
  },
  {
    name: "IC_ELEC_RECARGA_VE",
    title: "Recarga de vehículo eléctrico",
    note: "Se cuenta (ITC-BT-52), pero no se calcula aquí.",
    group: "electricidad",
    mount: "pared",
    meaning: { point: "ev" },
    items: [rectangle(-0.15, 0, 0.15, 0.3), polyline(0.03, 0.27, -0.05, 0.14, 0.04, 0.15, -0.03, 0.03)],
  },
  {
    name: "IC_ELEC_CAJA_REGISTRO",
    title: "Caja de registro",
    note: "Se dibuja, pero no es un punto de consumo.",
    group: "electricidad",
    mount: "techo",
    meaning: { point: "ignored" },
    items: [rectangle(-0.06, -0.06, 0.06, 0.06), line(-0.06, -0.06, 0.06, 0.06), line(-0.06, 0.06, 0.06, -0.06)],
  },

  // ----- Telecomunicaciones -----
  {
    name: "IC_TEL_PAU",
    title: "Registro de terminación de red (PAU)",
    note: "Punto de acceso al usuario: de aquí salen las tomas de la vivienda.",
    group: "teleco",
    mount: "pared",
    meaning: { telecom: "pau" },
    items: [rectangle(-0.15, 0, 0.15, 0.2), line(-0.15, 0, 0.15, 0.2), line(-0.15, 0.2, 0.15, 0)],
  },
  {
    name: "IC_TEL_TOMA_RTV",
    title: "Toma de radio y televisión (RTV)",
    note: "Coaxial de RTV.",
    group: "teleco",
    mount: "pared",
    meaning: { telecom: "outlet", services: ["rtv"] },
    items: [telecomTriangle(), circle(0, 0.065, 0.03)],
  },
  {
    name: "IC_TEL_TOMA_TBA",
    title: "Toma de banda ancha (TBA)",
    note: "Coaxial de cable.",
    group: "teleco",
    mount: "pared",
    meaning: { telecom: "outlet", services: ["tba"] },
    items: [telecomTriangle(), rectangle(-0.03, 0.035, 0.03, 0.095)],
  },
  {
    name: "IC_TEL_TOMA_RJ45",
    title: "Toma de datos y teléfono (RJ45)",
    note: "Pares trenzados.",
    group: "teleco",
    mount: "pared",
    meaning: { telecom: "outlet", services: ["data"] },
    items: [telecomTriangle(), line(-0.05, 0.065, 0.05, 0.065)],
  },
  {
    name: "IC_TEL_TOMA_RJ45_DOBLE",
    title: "Toma doble de datos (2 × RJ45)",
    note: "Dos pares trenzados en la misma caja.",
    group: "teleco",
    mount: "pared",
    meaning: { telecom: "outlet", services: ["data", "data"] },
    items: [telecomTriangle(), line(-0.06, 0.045, 0.06, 0.045), line(-0.04, 0.09, 0.04, 0.09)],
  },
  {
    name: "IC_TEL_TOMA_FIBRA",
    title: "Toma de fibra óptica",
    note: "Fibra hasta la estancia.",
    group: "teleco",
    mount: "pared",
    meaning: { telecom: "outlet", services: ["fiber"] },
    items: [telecomTriangle(), circle(0, 0.065, 0.03), line(0, 0, 0, 0.18)],
  },
  {
    name: "IC_TEL_TOMA_CONFIGURABLE",
    title: "Toma configurable",
    note: "La que va junto al PAU.",
    group: "teleco",
    mount: "pared",
    meaning: { telecom: "outlet", services: ["configurable"] },
    items: [telecomTriangle(), line(0, 0, 0, 0.18)],
  },

  // ----- Edificio -----
  {
    name: "IC_EDIF_CGP",
    title: "Caja general de protección (CGP)",
    note: "Inicio de la línea general de alimentación.",
    group: "edificio",
    mount: "pared",
    meaning: { building: "cgp" },
    items: [rectangle(-0.25, 0, 0.25, 0.3), line(-0.25, 0, 0.25, 0.3), circle(0, 0.15, 0.06)],
  },
  {
    name: "IC_EDIF_CONTADORES",
    title: "Centralización de contadores",
    note: "De aquí sale la derivación individual de cada unidad.",
    group: "edificio",
    mount: "pared",
    meaning: { building: "meters" },
    items: [rectangle(-0.45, 0, 0.45, 0.25), ...[-0.3, -0.1, 0.1, 0.3].map((x) => circle(x, 0.125, 0.06))],
  },
  {
    name: "IC_EDIF_RITI",
    title: "Recinto inferior de telecomunicaciones (RITI)",
    note: "Llegada de los operadores por abajo.",
    group: "edificio",
    mount: "pared",
    meaning: { building: "riti" },
    items: [rectangle(-0.3, 0, 0.3, 0.4), line(-0.3, 0, 0.3, 0.4)],
  },
  {
    name: "IC_EDIF_RITS",
    title: "Recinto superior de telecomunicaciones (RITS)",
    note: "Cabecera de RTV, en la cubierta o la última planta.",
    group: "edificio",
    mount: "pared",
    meaning: { building: "rits" },
    items: [rectangle(-0.3, 0, 0.3, 0.4), line(-0.3, 0.4, 0.3, 0)],
  },
  {
    name: "IC_EDIF_RITU",
    title: "Recinto único de telecomunicaciones (RITU)",
    note: "Un solo recinto en lugar de RITI y RITS.",
    group: "edificio",
    mount: "pared",
    meaning: { building: "ritu" },
    items: [rectangle(-0.3, 0, 0.3, 0.4), line(-0.3, 0, 0.3, 0.4), line(-0.3, 0.4, 0.3, 0)],
  },
  {
    name: "IC_EDIF_REGISTRO_SECUNDARIO",
    title: "Registro secundario de telecomunicaciones",
    note: "En el rellano: de aquí salen las tomas de cada planta.",
    group: "edificio",
    mount: "pared",
    meaning: { building: "secondaryRegister" },
    items: [rectangle(-0.2, 0, 0.2, 0.25), line(-0.2, 0.125, 0.2, 0.125)],
  },
];

function shift(item: DrawItem, dx: number, dy: number): DrawItem {
  const move = (point: { x: number; y: number }) => ({ x: point.x + dx, y: point.y + dy });
  switch (item.type) {
    case "line":
      return { ...item, a: move(item.a), b: move(item.b) };
    case "polyline":
      return { ...item, points: item.points.map((vertex) => ({ ...vertex, ...move(vertex) })) };
    case "arc":
    case "circle":
      return { ...item, center: move(item.center) };
    default:
      return item;
  }
}

// ---------------------------------------------------------------------------
// Reconocer un bloque de la biblioteca por su nombre
// ---------------------------------------------------------------------------

/** Nombre sin el prefijo que añaden las referencias externas ("PLANO|", "PLANO$0$"). */
function bareName(name: string): string {
  const afterXref = name.split("|").pop() ?? name;
  const afterBind = afterXref.split(/\$\d+\$/).pop() ?? afterXref;
  return afterBind.trim().toUpperCase();
}

const BY_NAME = new Map(LIBRARY_BLOCKS.map((block) => [block.name, block]));

/** El bloque de la biblioteca que lleva ese nombre, o `undefined`. */
export function findLibraryBlock(name: string): LibraryBlock | undefined {
  return BY_NAME.get(bareName(name).replace(/[\s-]+/g, "_"));
}

// ---------------------------------------------------------------------------
// Archivo DXF
// ---------------------------------------------------------------------------

export type LibraryUnit = "mm" | "cm" | "m";

export const LIBRARY_UNITS: Record<LibraryUnit, { name: string; perMeter: number; insUnits: number }> = {
  mm: { name: "milímetros", perMeter: 1000, insUnits: 4 },
  cm: { name: "centímetros", perMeter: 100, insUnits: 5 },
  m: { name: "metros", perMeter: 1, insUnits: 6 },
};

/** Capas que se proponen para colocar los bloques: el lector las reconoce. */
export const LIBRARY_LAYERS = {
  electricidad: "ELEC-INSTALACION",
  teleco: "TELECO",
  edificio: "INSTALACIONES-EDIFICIO",
  legend: "LEYENDA",
} as const;

function scaleItem(item: DrawItem, factor: number): DrawItem {
  const scale = (point: { x: number; y: number }) => ({ x: point.x * factor, y: point.y * factor });
  switch (item.type) {
    case "line":
      return { ...item, a: scale(item.a), b: scale(item.b) };
    case "polyline":
      return { ...item, points: item.points.map((vertex) => ({ ...vertex, ...scale(vertex) })) };
    case "arc":
    case "circle":
      return { ...item, center: scale(item.center), radius: item.radius * factor };
    case "text":
      return { ...item, position: scale(item.position), height: item.height * factor };
    case "insert":
    case "point":
      return { ...item, position: scale(item.position) };
  }
}

export function libraryFileName(unit: LibraryUnit): string {
  return `bloques-instalacalc-${unit}.dxf`;
}

/**
 * DXF con todos los bloques definidos y una hoja de leyenda: cada bloque
 * insertado con su nombre y para qué sirve, en la capa LEYENDA.
 */
export function libraryDrawing(unit: LibraryUnit): Drawing {
  const factor = LIBRARY_UNITS[unit].perMeter;
  const blocks: DrawBlock[] = LIBRARY_BLOCKS.map((block) => ({
    name: block.name,
    base: { x: 0, y: 0 },
    items: block.items.map((item) => scaleItem(item, factor)),
  }));

  // Hoja de leyenda: una columna por grupo, en metros y escalada al final.
  const items: DrawItem[] = [];
  const text = (x: number, y: number, value: string, height: number): DrawItem => ({
    type: "text",
    layer: LIBRARY_LAYERS.legend,
    position: { x, y },
    text: value,
    height,
  });
  items.push(text(0, 1.6, "BIBLIOTECA DE BLOQUES INSTALACALC", 0.3));
  items.push(text(0, 1.1, `Bloques dibujados en ${LIBRARY_UNITS[unit].name}: insértalos a escala 1 en un plano dibujado en ${LIBRARY_UNITS[unit].name}.`, 0.14));
  items.push(text(0, 0.8, "Mecanismos de pared: punto de inserción en la cara del muro, girado hacia dentro de la estancia.", 0.14));
  items.push(text(0, 0.5, "No cambies el nombre de los bloques: la medición sobre plano los reconoce por él.", 0.14));
  const groups: LibraryGroup[] = ["electricidad", "teleco", "edificio"];
  const columnWidth = 7;
  groups.forEach((group, column) => {
    const x = column * columnWidth;
    items.push(text(x, -0.3, LIBRARY_GROUP_NAMES[group].toUpperCase(), 0.2));
    LIBRARY_BLOCKS.filter((block) => block.group === group).forEach((block, row) => {
      const y = -1.1 - row * 0.85;
      items.push({ type: "insert", layer: LIBRARY_LAYERS.legend, name: block.name, position: { x: x + 0.5, y: block.mount === "techo" ? y + 0.15 : y } });
      items.push(text(x + 1.2, y + 0.18, block.title, 0.13));
      items.push(text(x + 1.2, y - 0.04, block.name, 0.09));
    });
  });

  return {
    insUnits: LIBRARY_UNITS[unit].insUnits,
    layers: [{ name: "0" }, ...Object.values(LIBRARY_LAYERS).map((name) => ({ name }))],
    blocks,
    items: items.map((item) => scaleItem(item, factor)),
  };
}

/** El archivo que se descarga: en R12, para que lo abra cualquier programa de CAD. */
export function libraryDxf(unit: LibraryUnit): string {
  return writeDxf(libraryDrawing(unit), "\r\n", { r12: true });
}

/** Los bytes del archivo, en Windows-1252 como declara su cabecera. */
export function libraryDxfBytes(unit: LibraryUnit): Uint8Array<ArrayBuffer> {
  return dxfBytes(libraryDxf(unit)) as Uint8Array<ArrayBuffer>;
}

// ---------------------------------------------------------------------------
// Vista previa en SVG (eje Y hacia abajo)
// ---------------------------------------------------------------------------

/** Trazados SVG del dibujo de un bloque, en metros con el eje Y invertido, y su caja. */
export function blockSvg(block: LibraryBlock): { paths: string[]; box: { x: number; y: number; width: number; height: number } } {
  const paths: string[] = [];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const grow = (x: number, y: number) => {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  };
  const f = (value: number) => String(Math.round(value * 10000) / 10000);
  for (const item of block.items) {
    switch (item.type) {
      case "line":
        grow(item.a.x, -item.a.y);
        grow(item.b.x, -item.b.y);
        paths.push(`M${f(item.a.x)} ${f(-item.a.y)}L${f(item.b.x)} ${f(-item.b.y)}`);
        break;
      case "polyline": {
        item.points.forEach((point) => grow(point.x, -point.y));
        const [first, ...rest] = item.points;
        paths.push(`M${f(first.x)} ${f(-first.y)}${rest.map((point) => `L${f(point.x)} ${f(-point.y)}`).join("")}${item.closed ? "Z" : ""}`);
        break;
      }
      case "circle": {
        const { center, radius } = item;
        grow(center.x - radius, -center.y - radius);
        grow(center.x + radius, -center.y + radius);
        paths.push(
          `M${f(center.x - radius)} ${f(-center.y)}A${f(radius)} ${f(radius)} 0 1 0 ${f(center.x + radius)} ${f(-center.y)}A${f(radius)} ${f(radius)} 0 1 0 ${f(center.x - radius)} ${f(-center.y)}`,
        );
        break;
      }
      case "arc": {
        const { center, radius, startDeg, endDeg } = item;
        const sweep = (((endDeg - startDeg) % 360) + 360) % 360 || 360;
        const start = (startDeg * Math.PI) / 180;
        const end = (endDeg * Math.PI) / 180;
        grow(center.x - radius, -center.y - radius);
        grow(center.x + radius, -center.y + radius);
        // En el DXF el arco va en sentido antihorario; con el eje Y invertido, en el sentido de las agujas.
        paths.push(
          `M${f(center.x + radius * Math.cos(start))} ${f(-(center.y + radius * Math.sin(start)))}A${f(radius)} ${f(radius)} 0 ${sweep > 180 ? 1 : 0} 1 ${f(center.x + radius * Math.cos(end))} ${f(-(center.y + radius * Math.sin(end)))}`,
        );
        break;
      }
      default:
        break;
    }
  }
  return { paths, box: { x: minX, y: minY, width: maxX - minX, height: maxY - minY } };
}
