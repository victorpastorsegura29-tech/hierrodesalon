// Edificio de prueba pequeño: una baja con dos locales y plantas iguales de dos
// viviendas a los lados de un rellano, con cuarto de contadores donde se pida.

import { writeDxf } from "@/lib/planos/escribir-dxf";
import { NAMING_STYLES } from "@/lib/planos/generador";
import { generateBuilding, SYMBOL_STYLES, type LayoutFloor, type LayoutPoint, type LayoutRoom } from "@/lib/planos/generador-edificio";

const room = (label: string, type: LayoutRoom["type"], unit: string | null, x0: number, y0: number, x1: number, y1: number): LayoutRoom => ({ label, type, unit, x0, y0, x1, y1 });

/** Planta de dos viviendas (A y B). */
export function homesFloor(title: string | null, meters = false): LayoutFloor {
  const rooms = [
    room("SALON", "living", "A", 0, 0, 5, 4),
    room("COCINA", "kitchen", "A", 0, 4, 2.6, 8),
    room("BAÑO", "bathroom", "A", 2.6, 4, 5, 8),
    room("RELLANO", "hall", null, 5, 0, 8, 6),
    room("SALON", "living", "B", 8, 0, 13, 4),
    room("COCINA", "kitchen", "B", 10.4, 4, 13, 8),
    room("BAÑO", "bathroom", "B", 8, 4, 10.4, 8),
    room(meters ? "CONTADORES" : "LIMPIEZA", "other", null, 5, 6, 8, 8),
  ];
  const light = (index: number): LayoutPoint => ({ kind: "light", room: index, at: { x: (rooms[index].x0 + rooms[index].x1) / 2 + 0.4, y: (rooms[index].y0 + rooms[index].y1) / 2 + 0.3 } });
  const home = (living: number, kitchen: number, bathroom: number): LayoutPoint[] => [
    { kind: "panel", room: living, nearDoor: true },
    light(living),
    light(kitchen),
    light(bathroom),
    { kind: "switch", room: living, nearDoor: true },
    { kind: "socket", room: living },
    { kind: "socket", room: living },
    { kind: "socket", room: kitchen },
    { kind: "socket", room: kitchen },
    { kind: "socket", room: bathroom },
    { kind: "cooker", room: kitchen },
    { kind: "washer", room: kitchen },
  ];
  return {
    title,
    rooms,
    doors: [{ a: 0, b: 3 }, { a: 0, b: 1 }, { a: 0, b: 2 }, { a: 4, b: 3 }, { a: 4, b: 5 }, { a: 4, b: 6 }, { a: 7, b: 3 }],
    points: [...home(0, 1, 2), ...home(4, 5, 6)],
    unitLabels: [{ room: 0, text: "VIVIENDA A" }, { room: 4, text: "VIVIENDA B" }],
    expected: { name: "", rank: 1, repeat: 1 },
  };
}

/** Planta baja: portal con la CGP, cuarto de contadores y dos locales. */
export function shopsFloor(title: string | null, meters = true): LayoutFloor {
  const rooms = [
    room("PORTAL", "hall", null, 5, 0, 8, 6),
    room(meters ? "CONTADORES" : "LIMPIEZA", "other", null, 5, 6, 8, 8),
    room("LOCAL 1", "other", "L", 0, 0, 5, 8),
    room("LOCAL 2", "other", "M", 8, 0, 13, 8),
  ];
  const shop = (index: number): LayoutPoint[] => [
    { kind: "panel", room: index, nearDoor: true },
    { kind: "light", room: index, at: { x: (rooms[index].x0 + rooms[index].x1) / 2, y: 5 } },
    { kind: "socket", room: index },
    { kind: "socket", room: index },
  ];
  return {
    title,
    rooms,
    doors: [{ a: 0, b: -1 }, { a: 1, b: 0 }, { a: 2, b: -1 }, { a: 3, b: -1 }],
    points: [{ kind: "cgp", room: 0, nearDoor: true }, { kind: "light", room: 0, at: { x: 6.5, y: 3 } }, ...shop(2), ...shop(3)],
    unitLabels: [],
    expected: { name: "", rank: 0, repeat: 1 },
  };
}

/** Los archivos del edificio, con las plantas una al lado de otra. */
export function buildingFiles(floors: LayoutFloor[]): Array<{ name: string; source: string }> {
  const { files } = generateBuilding({
    floors,
    units: [
      { key: "A", type: "dwelling", name: null },
      { key: "B", type: "dwelling", name: null },
      { key: "L", type: "premises", name: null },
      { key: "M", type: "premises", name: null },
    ],
    naming: NAMING_STYLES[0],
    symbols: SYMBOL_STYLES[0],
    unit: "m",
    declareUnit: true,
    wallM: 0.12,
    wallStyle: "lines",
    arrangement: "row",
    gapM: 6,
    shifts: floors.map(() => ({ x: 0, y: 0 })),
    seed: 7,
  });
  return files.map((file) => ({ name: "edificio.dxf", source: writeDxf(file.drawing) }));
}
