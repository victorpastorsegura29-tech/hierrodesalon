// Edificio de ejemplo para la web: un bloque de cuatro plantas descrito a mano
// (estancias, puertas y mecanismos) y dibujado con el mismo generador que usan
// los tests, así que pasa por el lector igual que un plano subido.
//
//   · Planta baja: portal, contadores, RITI, dos locales a la calle (uno de
//     pública concurrencia por su ocupación y otro que no) y una oficina al fondo.
//   · Plantas 1ª y 2ª: tres viviendas por planta; en la 2ª, una es una oficina.
//   · Ático: una vivienda retranqueada de la fachada, trasteros y el RITS.

import type { RoomType } from "./clasificar";
import { writeDxf } from "./escribir-dxf";
import { NAMING_STYLES } from "./generador";
import { generateBuilding, SYMBOL_STYLES, type BuildingLayout, type LayoutFloor, type LayoutPoint, type LayoutPointKind, type LayoutRoom, type LayoutUnit } from "./generador-edificio";

export interface ExampleBuilding {
  id: string;
  name: string;
  description: string;
  fileName: string;
  layout: BuildingLayout;
}

// Medidas del bloque, en metros: fachada abajo (y = 0), pasillo común en medio y patio arriba.
const WIDTH = 16;
/** Fondo de la crujía de fachada. */
const FRONT = 8.2;
/** Pasillo común (rellano). */
const CORRIDOR_END = 10;
const DEPTH = 17.4;
const STAIR = 2.8;

class FloorDraft {
  readonly rooms: LayoutRoom[] = [];
  readonly doors: LayoutFloor["doors"] = [];
  readonly points: LayoutPoint[] = [];
  readonly unitLabels: LayoutFloor["unitLabels"] = [];

  room(label: string, type: RoomType, unit: string | null, x0: number, y0: number, x1: number, y1: number): number {
    this.rooms.push({ label, type, unit, x0, y0, x1, y1 });
    return this.rooms.length - 1;
  }

  /** Puerta entre dos estancias, o a la calle con `b = −1`. */
  door(a: number, b: number, width = 0.8) {
    this.doors.push({ a, b, width });
  }

  point(kind: LayoutPointKind, room: number, nearDoor = false) {
    this.points.push(nearDoor ? { kind, room, nearDoor } : { kind, room });
  }

  /** Puntos de luz repartidos en `columns` × `rows`, un poco apartados del centro para no tapar los rótulos. */
  lights(room: number, columns = 1, rows = 1) {
    const item = this.rooms[room];
    for (let column = 0; column < columns; column++) {
      for (let row = 0; row < rows; row++) {
        const x = item.x0 + ((column + 0.5) * (item.x1 - item.x0)) / columns + 0.35;
        const y = item.y0 + ((row + 0.5) * (item.y1 - item.y0)) / rows + 0.3;
        this.points.push({ kind: "light", room, at: { x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100 } });
      }
    }
  }

  finish(title: string, expected: LayoutFloor["expected"]): LayoutFloor {
    return { title, rooms: this.rooms, doors: this.doors, points: this.points, unitLabels: this.unitLabels, expected };
  }
}

/** Estancia de una fila: rótulo, tipo y ancho. */
type Cell = [label: string, type: RoomType, width: number];

/**
 * Vivienda u oficina en tres franjas: junto al pasillo común (recibidor,
 * cocina y baños), un pasillo interior y, en la fachada, salón y dormitorios
 * (o sala y despachos). `nearTop` dice si la franja del pasillo común es la de
 * arriba. Devuelve las estancias para poner los puntos.
 */
function addUnit(
  floor: FloorDraft,
  unit: string,
  label: string,
  x0: number,
  rows: { near: Cell[]; far: Cell[] },
  band: { near: [number, number]; hall: [number, number]; far: [number, number] },
  corridor: number,
): Map<string, number> {
  const ids = new Map<string, number>();
  const place = (cells: Cell[], [y0, y1]: [number, number]) => {
    let x = x0;
    for (const [name, type, width] of cells) {
      ids.set(name, floor.room(name, type, unit, x, y0, Math.round((x + width) * 100) / 100, y1));
      x = Math.round((x + width) * 100) / 100;
    }
    return x;
  };
  const right = place(rows.near, band.near);
  place(rows.far, band.far);
  const hall = floor.room("PASILLO", "hall", unit, x0, band.hall[0], right, band.hall[1]);
  ids.set("PASILLO", hall);
  const entry = ids.get("RECIBIDOR")!;
  floor.door(entry, corridor, 0.9);
  for (const [name, id] of ids) if (name !== "PASILLO") floor.door(id, hall);
  floor.unitLabels.push({ room: ids.get(rows.far[0][0]) ?? entry, text: label });
  return ids;
}

/**
 * Mecanismos de una vivienda: los de siempre y los registros de toma que pide la
 * ICT (Orden ECE/983/2019): en el salón y en el dormitorio principal, dos de
 * pares, uno de TBA y uno de RTV (y la fibra en el salón); en el resto de
 * estancias, uno de pares y uno de RTV; y uno configurable junto al PAU.
 */
function dwellingPoints(floor: FloorDraft, ids: Map<string, number>, extras: { airConditioning?: boolean } = {}) {
  for (const [name, id] of ids) {
    const type = floor.rooms[id].type;
    if (name === "RECIBIDOR") {
      floor.point("panel", id, true);
      floor.lights(id);
      floor.point("switch", id, true);
      floor.point("socket", id);
      floor.point("pau", id, true);
      floor.point("configurable", id);
    } else if (name === "PASILLO") {
      floor.lights(id, 2);
      floor.point("switch", id, true);
    } else if (type === "kitchen") {
      floor.lights(id);
      floor.point("switch", id, true);
      floor.point("cooker", id);
      floor.point("washer", id);
      floor.point("socket", id);
      floor.point("socket", id);
      floor.point("rtv", id);
      floor.point("data", id);
    } else if (type === "bathroom") {
      floor.lights(id);
      floor.point("switch", id, true);
      floor.point("socket", id);
    } else if (type === "living") {
      floor.lights(id);
      floor.point("switch", id, true);
      floor.point("socket", id);
      floor.point("socket", id);
      floor.point("rtv", id);
      floor.point("data", id);
      floor.point("data", id);
      floor.point("tba", id);
      floor.point("fiber", id);
      if (extras.airConditioning) floor.point("airConditioning", id);
    } else if (type === "bedroom") {
      floor.lights(id);
      floor.point("switch", id, true);
      floor.point("socket", id);
      floor.point("socket", id);
      floor.point("rtv", id);
      floor.point("data", id);
      // El dormitorio principal es la segunda estancia principal.
      if (name === "DORMITORIO 1") {
        floor.point("data", id);
        floor.point("tba", id);
      }
    }
  }
}

/** Mecanismos de una oficina: alumbrado de emergencia y tomas de datos en cada puesto. */
function officePoints(floor: FloorDraft, ids: Map<string, number>) {
  for (const [name, id] of ids) {
    const type = floor.rooms[id].type;
    if (name === "RECIBIDOR") {
      floor.point("panel", id, true);
      floor.lights(id);
      floor.point("switch", id, true);
      floor.point("socket", id);
      floor.point("emergency", id, true);
      floor.point("pau", id, true);
    } else if (name === "PASILLO") {
      floor.lights(id, 2);
      floor.point("switch", id, true);
      floor.point("emergency", id);
    } else if (type === "bathroom" || name === "ARCHIVO") {
      floor.lights(id);
      floor.point("switch", id, true);
      floor.point("socket", id);
    } else {
      floor.lights(id, name.startsWith("SALA") ? 2 : 1);
      floor.point("switch", id, true);
      floor.point("socket", id);
      floor.point("socket", id);
      floor.point("data", id);
      floor.point("data", id);
      // Los coaxiales de la oficina (uno de RTV y uno de TBA), en la sala.
      if (name.startsWith("SALA")) {
        floor.point("rtv", id);
        floor.point("tba", id);
      }
    }
  }
}

/** Rellano y escalera de una planta de pisos, con su alumbrado y su emergencia. */
function landing(floor: FloorDraft): number {
  const corridor = floor.room("RELLANO", "hall", null, 0, FRONT, WIDTH, CORRIDOR_END);
  const stair = floor.room("ESCALERA", "other", null, 0, CORRIDOR_END, STAIR, DEPTH);
  floor.door(stair, corridor);
  floor.lights(corridor, 3);
  floor.point("switch", corridor, true);
  floor.point("emergency", corridor);
  floor.lights(stair);
  floor.point("emergency", stair);
  return corridor;
}

// Franjas de las viviendas de fachada (el pasillo común queda arriba) y de las del patio (queda abajo).
const FRONT_BANDS = { near: [5.6, FRONT], hall: [4.4, 5.6], far: [0, 4.4] } as { near: [number, number]; hall: [number, number]; far: [number, number] };
const BACK_BANDS = { near: [CORRIDOR_END, 12.6], hall: [12.6, 13.8], far: [13.8, DEPTH] } as { near: [number, number]; hall: [number, number]; far: [number, number] };

/** Vivienda de fachada de 8 m: tipo A a la izquierda y tipo B, simétrica, a la derecha. */
function frontDwelling(floor: FloorDraft, unit: string, label: string, left: boolean, corridor: number) {
  const near: Cell[] = [
    ["RECIBIDOR", "hall", 2.4],
    ["COCINA", "kitchen", 3],
    ["BAÑO", "bathroom", 2.6],
  ];
  const far: Cell[] = [
    ["SALÓN", "living", 3.4],
    ["DORMITORIO 1", "bedroom", 2.3],
    ["DORMITORIO 2", "bedroom", 2.3],
  ];
  const ids = addUnit(floor, unit, label, left ? 0 : 8, left ? { near, far } : { near: [...near].reverse(), far: [...far].reverse() }, FRONT_BANDS, corridor);
  dwellingPoints(floor, ids);
}

/** Vivienda de patio, de 13,2 m, detrás de la escalera. */
function backDwelling(floor: FloorDraft, unit: string, label: string, corridor: number) {
  const ids = addUnit(
    floor,
    unit,
    label,
    STAIR,
    {
      near: [
        ["RECIBIDOR", "hall", 2.6],
        ["COCINA", "kitchen", 4],
        ["BAÑO", "bathroom", 2.8],
        ["BAÑO 2", "bathroom", 3.8],
      ],
      far: [
        ["SALÓN", "living", 4.8],
        ["DORMITORIO 1", "bedroom", 2.8],
        ["DORMITORIO 2", "bedroom", 2.8],
        ["DORMITORIO 3", "bedroom", 2.8],
      ],
    },
    BACK_BANDS,
    corridor,
  );
  dwellingPoints(floor, ids, { airConditioning: true });
}

/** Planta de pisos: dos viviendas de fachada (o una vivienda y una oficina) y una de patio. */
function upperFloor(rank: number, units: LayoutUnit[], officeB: boolean): LayoutFloor {
  const floor = new FloorDraft();
  const corridor = landing(floor);
  const name = (letter: string) => `${rank}º${letter}`;
  frontDwelling(floor, `p${rank}-A`, `VIVIENDA ${name("A")}`, true, corridor);
  units.push({ key: `p${rank}-A`, type: "dwelling", name: `Vivienda ${name("A")}` });
  if (officeB) {
    const ids = addUnit(
      floor,
      `p${rank}-B`,
      `OFICINA ${name("B")}`,
      8,
      {
        near: [
          ["ASEO", "bathroom", 2.2],
          ["ARCHIVO", "other", 3.4],
          ["RECIBIDOR", "hall", 2.4],
        ],
        far: [
          ["SALA DE REUNIONES", "living", 2.8],
          ["DESPACHO 1", "other", 2.6],
          ["DESPACHO 2", "other", 2.6],
        ],
      },
      FRONT_BANDS,
      corridor,
    );
    officePoints(floor, ids);
    units.push({ key: `p${rank}-B`, type: "office", name: `Oficina ${name("B")}` });
  } else {
    frontDwelling(floor, `p${rank}-B`, `VIVIENDA ${name("B")}`, false, corridor);
    units.push({ key: `p${rank}-B`, type: "dwelling", name: `Vivienda ${name("B")}` });
  }
  backDwelling(floor, `p${rank}-C`, `VIVIENDA ${name("C")}`, corridor);
  units.push({ key: `p${rank}-C`, type: "dwelling", name: `Vivienda ${name("C")}` });
  return floor.finish(`PLANTA ${rank}ª`, { name: `Planta ${rank}ª`, rank, repeat: 1 });
}

function groundFloor(units: LayoutUnit[]): LayoutFloor {
  const floor = new FloorDraft();
  // ----- Zonas comunes -----
  const portal = floor.room("PORTAL", "other", null, 0, 0, 3, FRONT);
  const corridor = floor.room("VESTÍBULO", "hall", null, 0, FRONT, WIDTH, CORRIDOR_END);
  const stair = floor.room("ESCALERA", "other", null, 0, CORRIDOR_END, STAIR, DEPTH);
  const meters = floor.room("CUARTO DE CONTADORES", "other", null, STAIR, CORRIDOR_END, 4.8, DEPTH);
  const riti = floor.room("RITI", "other", null, 4.8, CORRIDOR_END, 6.6, DEPTH);
  floor.door(portal, -1, 1.2);
  floor.door(portal, corridor, 1);
  floor.door(stair, corridor);
  floor.door(meters, corridor);
  floor.door(riti, corridor);
  floor.lights(portal, 1, 2);
  floor.point("switch", portal, true);
  floor.point("emergency", portal, true);
  floor.point("cgp", portal, true);
  floor.lights(corridor, 3);
  floor.point("emergency", corridor);
  floor.lights(stair);
  floor.point("emergency", stair);
  // Centralización de contadores y cuadro de servicios generales.
  floor.point("meters", meters);
  floor.point("panel", meters);
  floor.lights(meters);
  floor.point("switch", meters, true);
  floor.point("socket", meters);
  floor.point("riti", riti);
  floor.lights(riti);
  floor.point("socket", riti);

  // ----- Local 1: tienda grande con almacén y aseo (pública concurrencia por su ocupación) -----
  const shop = floor.room("ZONA DE VENTA", "other", "local-1", 3, 0, 10.6, 5.6);
  const store = floor.room("ALMACÉN", "other", "local-1", 3, 5.6, 8.4, FRONT);
  const toilet = floor.room("ASEO", "bathroom", "local-1", 8.4, 5.6, 10.6, FRONT);
  floor.door(shop, -1, 2.4);
  floor.door(shop, store);
  floor.door(shop, toilet);
  floor.unitLabels.push({ room: shop, text: "LOCAL 1" });
  floor.point("panel", shop, true);
  floor.lights(shop, 3, 2);
  floor.point("switch", shop, true);
  floor.point("emergency", shop, true);
  floor.point("emergency", shop);
  for (let index = 0; index < 4; index++) floor.point("socket", shop);
  floor.point("pau", shop, true);
  floor.point("data", shop);
  floor.point("data", shop);
  floor.point("rtv", shop);
  floor.point("tba", shop);
  for (const room of [store, toilet]) {
    floor.lights(room);
    floor.point("switch", room, true);
    floor.point("socket", room);
  }
  units.push({ key: "local-1", type: "premises", name: "Local 1" });

  // ----- Local 2: más pequeño (por debajo de 50 personas) -----
  const small = floor.room("LOCAL 2", "other", "local-2", 10.6, 0, WIDTH, 6);
  const smallToilet = floor.room("ASEO", "bathroom", "local-2", 10.6, 6, 13, FRONT);
  const smallStore = floor.room("ALMACÉN", "other", "local-2", 13, 6, WIDTH, FRONT);
  floor.door(small, -1, 1.6);
  floor.door(small, smallToilet);
  floor.door(small, smallStore);
  floor.point("panel", small, true);
  floor.lights(small, 2, 2);
  floor.point("switch", small, true);
  floor.point("emergency", small, true);
  for (let index = 0; index < 3; index++) floor.point("socket", small);
  floor.point("pau", small, true);
  floor.point("data", small);
  floor.point("rtv", small);
  floor.point("tba", small);
  for (const room of [smallToilet, smallStore]) {
    floor.lights(room);
    floor.point("switch", room, true);
    floor.point("socket", room);
  }
  units.push({ key: "local-2", type: "premises", name: "Local 2" });

  // ----- Oficina al fondo -----
  const ids = addUnit(
    floor,
    "oficina-bajo",
    "OFICINA BAJO",
    6.6,
    {
      near: [
        ["RECIBIDOR", "hall", 2.8],
        ["ASEO", "bathroom", 2.2],
        ["ARCHIVO", "other", 4.4],
      ],
      far: [
        ["SALA DE REUNIONES", "living", 4],
        ["DESPACHO 1", "other", 2.7],
        ["DESPACHO 2", "other", 2.7],
      ],
    },
    BACK_BANDS,
    corridor,
  );
  officePoints(floor, ids);
  units.push({ key: "oficina-bajo", type: "office", name: "Oficina Bajo" });
  return floor.finish("PLANTA BAJA", { name: "Planta baja", rank: 0, repeat: 1 });
}

function atticFloor(units: LayoutUnit[]): LayoutFloor {
  const floor = new FloorDraft();
  const corridor = landing(floor);
  // Vivienda retranqueada 1,6 m de la fachada (la terraza no se dibuja).
  const ids = addUnit(
    floor,
    "atico",
    "ÁTICO",
    0,
    {
      near: [
        ["RECIBIDOR", "hall", 3],
        ["COCINA", "kitchen", 4],
        ["BAÑO", "bathroom", 2.6],
        ["ASEO", "bathroom", 2.4],
        ["DORMITORIO 3", "bedroom", 4],
      ],
      far: [
        ["SALÓN", "living", 6],
        ["DORMITORIO 1", "bedroom", 5],
        ["DORMITORIO 2", "bedroom", 5],
      ],
    },
    { near: [5.6, FRONT], hall: [4.4, 5.6], far: [1.6, 4.4] },
    corridor,
  );
  dwellingPoints(floor, ids, { airConditioning: true });
  units.push({ key: "atico", type: "dwelling", name: "Ático" });
  const storage = floor.room("TRASTEROS", "other", null, STAIR, CORRIDOR_END, 9.6, DEPTH);
  const plant = floor.room("CUARTO DE INSTALACIONES", "other", null, 9.6, CORRIDOR_END, WIDTH, DEPTH);
  floor.door(storage, corridor);
  floor.door(plant, corridor);
  floor.lights(storage, 2);
  floor.lights(plant);
  floor.point("socket", plant);
  floor.point("rits", plant);
  return floor.finish("PLANTA ÁTICO", { name: "Ático", rank: 1000, repeat: 1 });
}

function exampleLayout(): BuildingLayout {
  const units: LayoutUnit[] = [];
  const floors = [groundFloor(units), upperFloor(1, units, false), upperFloor(2, units, true), atticFloor(units)];
  return {
    floors,
    units,
    naming: NAMING_STYLES[0],
    symbols: SYMBOL_STYLES[0],
    unit: "mm",
    declareUnit: true,
    wallM: 0.15,
    wallStyle: "lines",
    arrangement: "row",
    gapM: 6,
    shifts: floors.map(() => ({ x: 0, y: 0 })),
    seed: 67,
  };
}

export const EXAMPLE_BUILDINGS: ExampleBuilding[] = [
  {
    id: "edificio",
    name: "Edificio de cuatro plantas con locales",
    description: "Planta baja con dos locales y una oficina, dos plantas de pisos y ático, con zonas comunes y tomas de telecomunicaciones. Las cuatro plantas en un solo DXF.",
    fileName: "edificio-ejemplo.dxf",
    layout: exampleLayout(),
  },
];

/** DXF del edificio de ejemplo (todas las plantas en un archivo). */
export function exampleBuildingDxf(example: ExampleBuilding): string {
  const generated = generateBuilding(example.layout);
  return writeDxf(generated.files[0].drawing);
}
