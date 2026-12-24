// Planta y estancias a partir de los muros.
//
// Los muros de un DXF son líneas sueltas: no dicen dónde está el interior de
// la vivienda ni dónde acaba cada habitación. Para averiguarlo se «pinta» el
// plano en una cuadrícula fina (celdas de 2 cm) y se rellena como con el bote
// de pintura de un programa de dibujo:
//   1. Se marcan las celdas por las que pasa un muro.
//   2. Se rellena desde fuera: todo lo que se alcanza sin cruzar un muro es
//      exterior. Los huecos de menos de 1,3 m se dan por cerrados, para que
//      una puerta de entrada abierta no «inunde» la vivienda.
//   3. Cada zona interior que queda aislada es una estancia. Las zonas muy
//      estrechas son el grueso de los muros, no estancias.
//   4. A cada estancia se le pone el nombre del rótulo que cae dentro.
//
// Las distancias de este archivo son criterios de la herramienta.

import type { Point2 } from "./dxf";
import type { Segment } from "./aplanar";
import type { RoomType } from "./clasificar";

export interface RasterGrid {
  /** Esquina inferior izquierda de la cuadrícula, en metros. */
  originX: number;
  originY: number;
  /** Lado de cada celda, en metros. */
  cell: number;
  nx: number;
  ny: number;
}

export interface RoomLabel {
  text: string;
  type: RoomType;
  position: Point2;
}

export interface Room {
  /** Número de la estancia (empieza en 1). Es el valor que lleva en `roomIds`. */
  id: number;
  name: string;
  type: RoomType;
  /** Rótulos del plano que caen dentro. */
  labels: RoomLabel[];
  /** Superficie útil, en m². */
  areaM2: number;
  /** Un punto de dentro de la estancia, cerca de su centro. */
  center: Point2;
  min: Point2;
  max: Point2;
}

export interface FloorMap {
  grid: RasterGrid;
  /** 1 = por esa celda pasa un muro o un cierre de hueco. */
  blocked: Uint8Array;
  /** 1 = la celda está dentro de la planta (incluidos los muros). */
  inside: Uint8Array;
  /** Estancia de cada celda, o 0 si no pertenece a ninguna. */
  roomIds: Int16Array;
  rooms: Room[];
  /** `true` si la cuadrícula ha tenido que ser más gruesa de lo normal (plano muy grande). */
  coarse: boolean;
}

export interface FloorOptions {
  /** Lado de celda deseado, en metros. */
  cellM: number;
  /** Tope de celdas: en planos muy grandes se agranda la celda para no pasarse. */
  maxCells: number;
  /** Los huecos exteriores de hasta el doble de esta medida se dan por cerrados. */
  closeRadiusM: number;
  /** Una zona más estrecha que el doble de esta medida es grueso de muro, no estancia. */
  minHalfWidthM: number;
  /** Superficie mínima de una estancia, en m². */
  minAreaM2: number;
  /** Cuánto se alarga cada muro por sus puntas para tapar pequeños fallos de dibujo. */
  extendM: number;
  /** Un paso hacia el exterior más ancho que esto no es una rendija: la zona está abierta. */
  openGapM: number;
  /** Una zona sin rótulo no es una estancia, sino un patinillo: para los planos que rotulan todas. */
  labelledOnly: boolean;
}

export const DEFAULT_FLOOR_OPTIONS: FloorOptions = {
  cellM: 0.02,
  maxCells: 2_500_000,
  closeRadiusM: 0.65,
  minHalfWidthM: 0.35,
  minAreaM2: 1,
  extendM: 0.015,
  openGapM: 0.5,
  labelledOnly: false,
};

const UNREACHED = 0xffff;

/** Celda en la que cae una coordenada (sin comprobar que esté dentro de la cuadrícula). */
export function cellOf(grid: RasterGrid, point: Point2): { ix: number; iy: number } {
  return {
    ix: Math.floor((point.x - grid.originX) / grid.cell),
    iy: Math.floor((point.y - grid.originY) / grid.cell),
  };
}

function inGrid(grid: RasterGrid, ix: number, iy: number): boolean {
  return ix >= 0 && iy >= 0 && ix < grid.nx && iy < grid.ny;
}

/** `true` si el punto está dentro de la planta. */
export function isInside(map: FloorMap, point: Point2): boolean {
  const { ix, iy } = cellOf(map.grid, point);
  return inGrid(map.grid, ix, iy) && map.inside[iy * map.grid.nx + ix] === 1;
}

/**
 * Estancia en la que está un punto. Los mecanismos se dibujan sobre la pared,
 * así que si el punto no cae dentro de ninguna se busca la más cercana en un
 * radio de `searchM` metros. Devuelve 0 si no hay ninguna.
 */
export function roomAt(map: FloorMap, point: Point2, searchM = 0.5): number {
  const { grid, roomIds } = map;
  const { ix, iy } = cellOf(grid, point);
  if (inGrid(grid, ix, iy) && roomIds[iy * grid.nx + ix] > 0) return roomIds[iy * grid.nx + ix];
  const radius = Math.ceil(searchM / grid.cell);
  let best = 0;
  let bestDistance = Infinity;
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const x = ix + dx;
      const y = iy + dy;
      if (!inGrid(grid, x, y)) continue;
      const id = roomIds[y * grid.nx + x];
      if (id === 0) continue;
      const squared = dx * dx + dy * dy;
      if (squared < bestDistance) {
        bestDistance = squared;
        best = id;
      }
    }
  }
  return bestDistance <= radius * radius ? best : 0;
}

/**
 * Estancias que tienen algún punto «bien dentro»: el punto cae en la estancia
 * y también lo que hay a `marginM` metros en las cuatro direcciones. Un
 * mecanismo dibujado sobre una pared no cuenta: puede estar en la cara de fuera
 * (un pulsador de timbre en un porche) y no dice de qué lado está la estancia.
 */
export function roomsWithDeepAnchor(map: FloorMap, anchors: Point2[], marginM = 0.12): Set<number> {
  const { grid, roomIds } = map;
  const reach = Math.max(1, Math.ceil(marginM / grid.cell));
  const found = new Set<number>();
  for (const anchor of anchors) {
    const { ix, iy } = cellOf(grid, anchor);
    if (!inGrid(grid, ix, iy)) continue;
    const id = roomIds[iy * grid.nx + ix];
    if (id === 0) continue;
    const deep = [
      [reach, 0],
      [-reach, 0],
      [0, reach],
      [0, -reach],
    ].every(([dx, dy]) => inGrid(grid, ix + dx, iy + dy) && roomIds[(iy + dy) * grid.nx + ix + dx] === id);
    if (deep) found.add(id);
  }
  return found;
}

/** `true` si hay planta a menos de `radiusM` metros del punto. */
export function nearInside(map: FloorMap, point: Point2, radiusM: number): boolean {
  const { grid, inside } = map;
  const { ix, iy } = cellOf(grid, point);
  const radius = Math.ceil(radiusM / grid.cell);
  for (let dy = -radius; dy <= radius; dy++) {
    const y = iy + dy;
    if (y < 0 || y >= grid.ny) continue;
    for (let dx = -radius; dx <= radius; dx++) {
      const x = ix + dx;
      if (x < 0 || x >= grid.nx) continue;
      if (inside[y * grid.nx + x] === 1 && dx * dx + dy * dy <= radius * radius) return true;
    }
  }
  return false;
}

/**
 * Numera las plantas sueltas del dibujo (un DXF puede traer varias, una al
 * lado de otra). Devuelve, para cada celda, el número de su planta o −1 si es exterior.
 */
export function labelFloorZones(map: FloorMap): Int32Array {
  const { grid, inside } = map;
  const { nx, ny } = grid;
  const zones = new Int32Array(nx * ny).fill(-1);
  const queue = new Int32Array(nx * ny);
  let count = 0;
  for (let start = 0; start < zones.length; start++) {
    if (inside[start] === 0 || zones[start] !== -1) continue;
    let head = 0;
    let tail = 0;
    zones[start] = count;
    queue[tail++] = start;
    while (head < tail) {
      const index = queue[head++];
      const x = index % nx;
      const visit = (next: number) => {
        if (inside[next] === 1 && zones[next] === -1) {
          zones[next] = count;
          queue[tail++] = next;
        }
      };
      if (x > 0) visit(index - 1);
      if (x < nx - 1) visit(index + 1);
      if (index >= nx) visit(index - nx);
      if (index < nx * (ny - 1)) visit(index + nx);
    }
    count++;
  }
  return zones;
}

/** Planta (según `labelFloorZones`) en la que está un punto, o la más cercana en `radiusM`. −1 si no hay. */
export function zoneNear(map: FloorMap, zones: Int32Array, point: Point2, radiusM: number): number {
  const { grid } = map;
  const { ix, iy } = cellOf(grid, point);
  if (inGrid(grid, ix, iy) && zones[iy * grid.nx + ix] >= 0) return zones[iy * grid.nx + ix];
  const radius = Math.ceil(radiusM / grid.cell);
  let best = -1;
  let bestDistance = Infinity;
  for (let dy = -radius; dy <= radius; dy++) {
    const y = iy + dy;
    if (y < 0 || y >= grid.ny) continue;
    for (let dx = -radius; dx <= radius; dx++) {
      const x = ix + dx;
      if (x < 0 || x >= grid.nx) continue;
      const zone = zones[y * grid.nx + x];
      const squared = dx * dx + dy * dy;
      if (zone >= 0 && squared < bestDistance) {
        bestDistance = squared;
        best = zone;
      }
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// Pintar tramos en la cuadrícula
// ---------------------------------------------------------------------------

/** Marca todas las celdas por las que pasa el tramo (sin dejar rendijas en diagonal). */
function paintSegment(grid: RasterGrid, cells: Uint8Array, segment: Segment) {
  const x0 = (segment.a.x - grid.originX) / grid.cell;
  const y0 = (segment.a.y - grid.originY) / grid.cell;
  const x1 = (segment.b.x - grid.originX) / grid.cell;
  const y1 = (segment.b.y - grid.originY) / grid.cell;
  let ix = Math.floor(x0);
  let iy = Math.floor(y0);
  const endX = Math.floor(x1);
  const endY = Math.floor(y1);
  const dx = x1 - x0;
  const dy = y1 - y0;
  const stepX = dx > 0 ? 1 : -1;
  const stepY = dy > 0 ? 1 : -1;
  const deltaX = dx === 0 ? Infinity : Math.abs(1 / dx);
  const deltaY = dy === 0 ? Infinity : Math.abs(1 / dy);
  let nextX = dx === 0 ? Infinity : (dx > 0 ? ix + 1 - x0 : x0 - ix) * deltaX;
  let nextY = dy === 0 ? Infinity : (dy > 0 ? iy + 1 - y0 : y0 - iy) * deltaY;

  const mark = () => {
    if (ix >= 0 && iy >= 0 && ix < grid.nx && iy < grid.ny) cells[iy * grid.nx + ix] = 1;
  };
  mark();
  let guard = Math.abs(endX - ix) + Math.abs(endY - iy) + 4;
  while ((ix !== endX || iy !== endY) && guard-- > 0) {
    if (nextX < nextY) {
      ix += stepX;
      nextX += deltaX;
    } else {
      iy += stepY;
      nextY += deltaY;
    }
    mark();
  }
}

function extend(segment: Segment, by: number): Segment {
  const dx = segment.b.x - segment.a.x;
  const dy = segment.b.y - segment.a.y;
  const size = Math.hypot(dx, dy);
  if (size === 0) return segment;
  const ux = (dx / size) * by;
  const uy = (dy / size) * by;
  return { a: { x: segment.a.x - ux, y: segment.a.y - uy }, b: { x: segment.b.x + ux, y: segment.b.y + uy } };
}

// ---------------------------------------------------------------------------
// Distancias en la cuadrícula
// ---------------------------------------------------------------------------

/**
 * Distancia (en celdas, moviéndose en horizontal y vertical) de cada celda a
 * la celda marcada más cercana. Se deja de contar a partir de `limit`.
 * Con `diagonals`, también se avanza en diagonal.
 */
function gridDistance(grid: RasterGrid, sources: Uint8Array, limit: number, diagonals = false): Uint16Array {
  const { nx, ny } = grid;
  const distance = new Uint16Array(nx * ny).fill(UNREACHED);
  const queue = new Int32Array(nx * ny);
  let head = 0;
  let tail = 0;
  for (let i = 0; i < sources.length; i++) {
    if (sources[i] === 1) {
      distance[i] = 0;
      queue[tail++] = i;
    }
  }
  while (head < tail) {
    const index = queue[head++];
    const next = distance[index] + 1;
    if (next > limit) continue;
    const x = index % nx;
    if (x > 0 && distance[index - 1] === UNREACHED) {
      distance[index - 1] = next;
      queue[tail++] = index - 1;
    }
    if (x < nx - 1 && distance[index + 1] === UNREACHED) {
      distance[index + 1] = next;
      queue[tail++] = index + 1;
    }
    if (index >= nx && distance[index - nx] === UNREACHED) {
      distance[index - nx] = next;
      queue[tail++] = index - nx;
    }
    if (index < nx * (ny - 1) && distance[index + nx] === UNREACHED) {
      distance[index + nx] = next;
      queue[tail++] = index + nx;
    }
    if (!diagonals) continue;
    for (const step of [-nx - 1, -nx + 1, nx - 1, nx + 1]) {
      const target = index + step;
      const targetX = x + (step === -nx - 1 || step === nx - 1 ? -1 : 1);
      if (target < 0 || target >= distance.length || targetX < 0 || targetX >= nx) continue;
      if (distance[target] === UNREACHED) {
        distance[target] = next;
        queue[tail++] = target;
      }
    }
  }
  return distance;
}

// ---------------------------------------------------------------------------
// Cruce de tramos (para afinar la superficie)
// ---------------------------------------------------------------------------

function orientation(a: Point2, b: Point2, c: Point2): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

/** `true` si los tramos p–q y a–b se cortan o se tocan. */
export function segmentsCross(p: Point2, q: Point2, a: Point2, b: Point2): boolean {
  const d1 = orientation(a, b, p);
  const d2 = orientation(a, b, q);
  const d3 = orientation(p, q, a);
  const d4 = orientation(p, q, b);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true;
  const within = (u: Point2, v: Point2, w: Point2) =>
    Math.min(u.x, v.x) - 1e-12 <= w.x && w.x <= Math.max(u.x, v.x) + 1e-12 && Math.min(u.y, v.y) - 1e-12 <= w.y && w.y <= Math.max(u.y, v.y) + 1e-12;
  if (d1 === 0 && within(a, b, p)) return true;
  if (d2 === 0 && within(a, b, q)) return true;
  if (d3 === 0 && within(p, q, a)) return true;
  if (d4 === 0 && within(p, q, b)) return true;
  return false;
}

// ---------------------------------------------------------------------------
// Construcción del mapa
// ---------------------------------------------------------------------------

const ROOM_TYPE_NAMES: Record<RoomType, string> = {
  kitchen: "Cocina",
  bathroom: "Baño",
  living: "Salón",
  bedroom: "Dormitorio",
  hall: "Pasillo",
  other: "Estancia",
};

/** Pone en limpio un rótulo: "DORMITORIO 1   12,50 m2" → "Dormitorio 1". */
function cleanLabel(text: string): string {
  const trimmed = text
    .replace(/\(?\d+[.,]?\d*\s*m\s*[2²]\)?/gi, "")
    .replace(/[:=\-–]\s*$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const base = trimmed === "" ? text.trim() : trimmed;
  const lower = base.toLocaleLowerCase("es-ES");
  return lower.charAt(0).toLocaleUpperCase("es-ES") + lower.slice(1);
}

/** Nombre de una estancia a partir de sus rótulos: «Cocina + Salón». */
export function roomNameOf(labels: ReadonlyArray<RoomLabel>): string {
  return [...new Set(labels.map((label) => cleanLabel(label.text)))].join(" + ");
}

/**
 * Pinta los muros en la cuadrícula y saca de ahí la planta y las estancias.
 * `blockers` son los tramos que no se pueden atravesar: muros, ventanas y
 * cierres de puerta. `labels` son los rótulos de estancia del plano.
 */
export function buildFloorMap(
  blockers: Segment[],
  labels: RoomLabel[],
  options: FloorOptions = DEFAULT_FLOOR_OPTIONS,
  /** Posiciones de los símbolos eléctricos: una zona con alguno dentro es una estancia aunque no tenga rótulo. */
  anchors: Point2[] = [],
): FloorMap {
  // ----- Cuadrícula -----
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const segment of blockers) {
    minX = Math.min(minX, segment.a.x, segment.b.x);
    minY = Math.min(minY, segment.a.y, segment.b.y);
    maxX = Math.max(maxX, segment.a.x, segment.b.x);
    maxY = Math.max(maxY, segment.a.y, segment.b.y);
  }
  if (!Number.isFinite(minX)) {
    const grid: RasterGrid = { originX: 0, originY: 0, cell: options.cellM, nx: 1, ny: 1 };
    return { grid, blocked: new Uint8Array(1), inside: new Uint8Array(1), roomIds: new Int16Array(1), rooms: [], coarse: false };
  }

  const padding = options.closeRadiusM + 0.5;
  const width = maxX - minX + 2 * padding;
  const height = maxY - minY + 2 * padding;
  const cell = Math.max(options.cellM, Math.sqrt((width * height) / options.maxCells));
  const grid: RasterGrid = {
    // El origen se ajusta a un múltiplo de la celda: así los muros dibujados
    // en centímetros redondos caen justo en el borde de las celdas.
    originX: Math.floor((minX - padding) / cell) * cell,
    originY: Math.floor((minY - padding) / cell) * cell,
    cell,
    nx: 0,
    ny: 0,
  };
  grid.nx = Math.ceil((maxX + padding - grid.originX) / cell) + 1;
  grid.ny = Math.ceil((maxY + padding - grid.originY) / cell) + 1;
  const { nx, ny } = grid;
  const total = nx * ny;

  // ----- 1. Muros -----
  const extended = blockers.map((segment) => extend(segment, options.extendM));
  const blocked = new Uint8Array(total);
  for (const segment of extended) paintSegment(grid, blocked, segment);

  // ----- 2. Exterior, dando por cerrados los huecos pequeños -----
  const radius = Math.max(1, Math.ceil(options.closeRadiusM / cell));
  /** Celdas a las que se llega desde el borde del dibujo pasando a más de `clearance` celdas de cualquier muro. */
  const floodFromBorder = (clearance: number): Uint8Array => {
    const toWall = gridDistance(grid, blocked, clearance);
    const reached = new Uint8Array(total);
    const queue = new Int32Array(total);
    let head = 0;
    let tail = 0;
    const visit = (index: number) => {
      if (reached[index] === 0 && toWall[index] === UNREACHED) {
        reached[index] = 1;
        queue[tail++] = index;
      }
    };
    for (let x = 0; x < nx; x++) {
      visit(x);
      visit((ny - 1) * nx + x);
    }
    for (let y = 0; y < ny; y++) {
      visit(y * nx);
      visit(y * nx + nx - 1);
    }
    while (head < tail) {
      const index = queue[head++];
      const x = index % nx;
      if (x > 0) visit(index - 1);
      if (x < nx - 1) visit(index + 1);
      if (index >= nx) visit(index - nx);
      if (index < total - nx) visit(index + nx);
    }
    return reached;
  };
  const outsideCore = floodFromBorder(radius);
  // El relleno anterior se queda a cierta distancia de los muros. Se termina de
  // llegar hasta ellos avanzando ese mismo número de celdas (también en
  // diagonal, para rellenar bien las esquinas) sin atravesar ningún muro.
  const inside = new Uint8Array(total).fill(1);
  {
    const steps = new Uint16Array(total).fill(UNREACHED);
    const queue = new Int32Array(total);
    let head = 0;
    let tail = 0;
    for (let i = 0; i < total; i++) {
      if (outsideCore[i] === 1) {
        steps[i] = 0;
        inside[i] = 0;
        queue[tail++] = i;
      }
    }
    while (head < tail) {
      const index = queue[head++];
      const next = steps[index] + 1;
      if (next > radius) continue;
      const x = index % nx;
      const y = (index - x) / nx;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const tx = x + dx;
          const ty = y + dy;
          if (tx < 0 || ty < 0 || tx >= nx || ty >= ny) continue;
          const target = ty * nx + tx;
          if (steps[target] !== UNREACHED || blocked[target] === 1) continue;
          steps[target] = next;
          inside[target] = 0;
          queue[tail++] = target;
        }
      }
    }
  }

  // ----- 3. Zonas interiores aisladas -----
  const notFree = new Uint8Array(total);
  for (let i = 0; i < total; i++) notFree[i] = inside[i] === 1 && blocked[i] === 0 ? 0 : 1;
  const minDepth = Math.max(1, Math.round(options.minHalfWidthM / cell));
  // Con diagonales: en un cruce de muros gruesos el centro no queda «más hondo» que en un tramo recto.
  const depth = gridDistance(grid, notFree, minDepth + 1, true);

  const roomIds = new Int16Array(total);
  const zone = new Int32Array(total).fill(-1);
  const queue = new Int32Array(total);
  interface Zone {
    cells: number;
    deepest: number;
    deepestIndex: number;
    /** Suma de las columnas y filas de sus celdas, para sacar el centro. */
    sumX: number;
    sumY: number;
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
  }
  const zones: Zone[] = [];
  for (let start = 0; start < total; start++) {
    if (notFree[start] === 1 || zone[start] !== -1) continue;
    const id = zones.length;
    const info: Zone = { cells: 0, deepest: 0, deepestIndex: start, sumX: 0, sumY: 0, minX: nx, minY: ny, maxX: 0, maxY: 0 };
    let head = 0;
    let tail = 0;
    zone[start] = id;
    queue[tail++] = start;
    while (head < tail) {
      const index = queue[head++];
      const x = index % nx;
      const y = (index - x) / nx;
      info.cells++;
      info.sumX += x;
      info.sumY += y;
      const cellDepth = depth[index] === UNREACHED ? minDepth + 2 : depth[index];
      if (cellDepth > info.deepest) {
        info.deepest = cellDepth;
        info.deepestIndex = index;
      }
      if (x < info.minX) info.minX = x;
      if (x > info.maxX) info.maxX = x;
      if (y < info.minY) info.minY = y;
      if (y > info.maxY) info.maxY = y;
      const push = (next: number) => {
        if (notFree[next] === 0 && zone[next] === -1) {
          zone[next] = id;
          queue[tail++] = next;
        }
      };
      if (x > 0) push(index - 1);
      if (x < nx - 1) push(index + 1);
      if (y > 0) push(index - nx);
      if (y < ny - 1) push(index + nx);
    }
    zones.push(info);
  }

  // Punto para rotular cada zona: de sus celdas más separadas de los muros, la
  // más cercana a su centro de gravedad (en una estancia en L, el centro de
  // gravedad puede caer fuera; este punto siempre queda dentro).
  {
    const best = new Float64Array(zones.length).fill(Infinity);
    for (let index = 0; index < total; index++) {
      const id = zone[index];
      if (id === -1) continue;
      const info = zones[id];
      const cellDepth = depth[index] === UNREACHED ? minDepth + 2 : depth[index];
      if (cellDepth < info.deepest) continue;
      const x = index % nx;
      const y = (index - x) / nx;
      const offset = (x - info.sumX / info.cells) ** 2 + (y - info.sumY / info.cells) ** 2;
      if (offset < best[id]) {
        best[id] = offset;
        info.deepestIndex = index;
      }
    }
  }

  // Una estancia tiene que ser lo bastante ancha y lo bastante grande.
  const cellArea = cell * cell;
  const roomOfZone = new Int32Array(zones.length);
  const rooms: Room[] = [];
  // De izquierda a derecha y de arriba abajo, para que la numeración sea estable.
  const order = zones
    .map((info, id) => ({ info, id }))
    .filter(({ info }) => info.deepest >= minDepth && info.cells * cellArea >= options.minAreaM2 * 0.8)
    .sort((a, b) => b.info.maxY - a.info.maxY || a.info.minX - b.info.minX);
  for (const { info, id } of order) {
    if (rooms.length >= 32000) break;
    const deepX = info.deepestIndex % nx;
    const deepY = (info.deepestIndex - deepX) / nx;
    rooms.push({
      id: rooms.length + 1,
      name: "",
      type: "other",
      labels: [],
      areaM2: info.cells * cellArea,
      center: { x: grid.originX + (deepX + 0.5) * cell, y: grid.originY + (deepY + 0.5) * cell },
      min: { x: grid.originX + info.minX * cell, y: grid.originY + info.minY * cell },
      max: { x: grid.originX + (info.maxX + 1) * cell, y: grid.originY + (info.maxY + 1) * cell },
    });
    roomOfZone[id] = rooms.length;
  }
  for (let i = 0; i < total; i++) if (zone[i] !== -1) roomIds[i] = roomOfZone[zone[i]];

  // Zonas «abiertas»: comunican con el exterior por un paso de más de medio
  // metro que el paso 2 ha dado por cerrado. Se decide más abajo si son estancias.
  const open = new Set<Room>();
  /** Lo mismo, zona a zona: sirve para las que no llegan a estancia (por pequeñas o estrechas). */
  const openZones = new Set<number>();
  {
    const loose = floodFromBorder(Math.max(1, Math.ceil(options.openGapM / 2 / cell)));
    for (let i = 0; i < total; i++) {
      if (loose[i] === 0 || zone[i] === -1) continue;
      openZones.add(zone[i]);
      if (roomIds[i] > 0) open.add(rooms[roomIds[i] - 1]);
    }
  }

  // ----- 4. Afinar la superficie en el borde -----
  // Una celda por la que pasa un muro pertenece en parte a la estancia (hasta
  // la cara del muro). Se reparte en 16 trocitos y se cuentan los que «ven»
  // la estancia sin cruzar ninguna línea.
  if (rooms.length > 0) {
    const bucket = 0.25;
    const buckets = new Map<number, number[]>();
    const bucketKey = (bx: number, by: number) => bx * 100_003 + by;
    extended.forEach((segment, index) => {
      const bx0 = Math.floor((Math.min(segment.a.x, segment.b.x) - grid.originX) / bucket);
      const bx1 = Math.floor((Math.max(segment.a.x, segment.b.x) - grid.originX) / bucket);
      const by0 = Math.floor((Math.min(segment.a.y, segment.b.y) - grid.originY) / bucket);
      const by1 = Math.floor((Math.max(segment.a.y, segment.b.y) - grid.originY) / bucket);
      for (let bx = bx0; bx <= bx1; bx++) {
        for (let by = by0; by <= by1; by++) {
          const key = bucketKey(bx, by);
          const list = buckets.get(key);
          if (list) list.push(index);
          else buckets.set(key, [index]);
        }
      }
    });
    const SUB = 4;
    const part = cellArea / (SUB * SUB);
    const extra = new Float64Array(rooms.length + 1);
    // Vecinas: primero las de lado y luego las de esquina.
    const neighbours = [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ];
    for (let y = 1; y < ny - 1; y++) {
      for (let x = 1; x < nx - 1; x++) {
        const index = y * nx + x;
        if (blocked[index] === 0) continue;
        const around: Array<{ room: number; center: Point2 }> = [];
        for (const [dx, dy] of neighbours) {
          const room = roomIds[index + dy * nx + dx];
          if (room > 0) {
            around.push({
              room,
              center: { x: grid.originX + (x + dx + 0.5) * cell, y: grid.originY + (y + dy + 0.5) * cell },
            });
          }
        }
        if (around.length === 0) continue;
        const cellX = grid.originX + x * cell;
        const cellY = grid.originY + y * cell;
        const bx = Math.floor((cellX - grid.originX + cell / 2) / bucket);
        const by = Math.floor((cellY - grid.originY + cell / 2) / bucket);
        const candidates = new Set<number>();
        for (let ox = -1; ox <= 1; ox++) {
          for (let oy = -1; oy <= 1; oy++) {
            const list = buckets.get(bucketKey(bx + ox, by + oy));
            if (list) for (const candidate of list) candidates.add(candidate);
          }
        }
        for (let sy = 0; sy < SUB; sy++) {
          for (let sx = 0; sx < SUB; sx++) {
            const sample = { x: cellX + ((sx + 0.5) * cell) / SUB, y: cellY + ((sy + 0.5) * cell) / SUB };
            for (const neighbour of around) {
              let hidden = false;
              for (const candidate of candidates) {
                const segment = extended[candidate];
                if (segmentsCross(sample, neighbour.center, segment.a, segment.b)) {
                  hidden = true;
                  break;
                }
              }
              if (!hidden) {
                extra[neighbour.room] += part;
                break;
              }
            }
          }
        }
      }
    }
    for (const room of rooms) room.areaM2 += extra[room.id];
  }

  // Tras afinar, se descartan las que se quedan por debajo de la superficie mínima.
  const kept = rooms.filter((room) => room.areaM2 >= options.minAreaM2);
  if (kept.length !== rooms.length) {
    const renumber = new Int32Array(rooms.length + 1);
    kept.forEach((room, index) => {
      renumber[room.id] = index + 1;
      room.id = index + 1;
    });
    for (let i = 0; i < total; i++) if (roomIds[i] > 0) roomIds[i] = renumber[roomIds[i]];
  }

  // El fondo de un entrante pequeño de la fachada (lo que queda de un patinillo
  // abierto después del paso 2) no llega a estancia, pero tampoco es parte de
  // la planta: está abierto al exterior. Sin esto, un cable podría atajar por él.
  if (openZones.size > 0) {
    for (let i = 0; i < total; i++) {
      if (roomIds[i] === 0 && zone[i] !== -1 && openZones.has(zone[i])) inside[i] = 0;
    }
  }

  const map: FloorMap = { grid, blocked, inside, roomIds, rooms: kept, coarse: cell > options.cellM * 2.5 };

  // ----- 5. Nombres -----
  for (const label of labels) {
    const id = roomAt(map, label.position, 0.6);
    if (id > 0) kept[id - 1].labels.push(label);
  }

  // Un entrante estrecho de la fachada (un porche, un patinillo abierto) queda
  // «cerrado» por el paso 2 igual que una puerta sin dibujar. Si una zona
  // abierta al exterior no tiene rótulo ni ningún punto eléctrico bien dentro
  // (un punto de luz en el techo, no un mecanismo sobre la pared), es exterior.
  if (open.size > 0 || options.labelledOnly) {
    const anchored = roomsWithDeepAnchor(map, anchors);
    const dropped = new Set(kept.filter((room) => room.labels.length === 0 && (options.labelledOnly || (open.has(room) && !anchored.has(room.id)))).map((room) => room.id));
    if (dropped.size > 0) {
      const renumber = new Int32Array(kept.length + 1);
      const remaining = kept.filter((room) => !dropped.has(room.id));
      remaining.forEach((room, index) => {
        renumber[room.id] = index + 1;
        room.id = index + 1;
      });
      for (let i = 0; i < total; i++) {
        if (roomIds[i] === 0) continue;
        if (renumber[roomIds[i]] === 0) inside[i] = 0;
        roomIds[i] = renumber[roomIds[i]];
      }
      kept.length = 0;
      kept.push(...remaining);
    }
  }
  const unnamed = { count: 0 };
  for (const room of kept) {
    if (room.labels.length === 0) {
      unnamed.count++;
      room.name = `Estancia ${unnamed.count}`;
      continue;
    }
    room.name = roomNameOf(room.labels);
    // Con varios rótulos (cocina abierta al salón) manda el primero como tipo general.
    room.type = room.labels[0].type;
    if (room.name === "") room.name = ROOM_TYPE_NAMES[room.type];
  }

  return map;
}

/** Dibuja un cierre de hueco sobre la cuadrícula de muros de una planta ya calculada. */
export function paintClosure(map: FloorMap, lines: Segment[], options: FloorOptions = DEFAULT_FLOOR_OPTIONS, cells: Uint8Array = map.blocked): void {
  for (const line of lines) paintSegment(map.grid, cells, extend(line, options.extendM));
}

/**
 * Pinta unos tramos sobre una cuadrícula vacía, igual que se pintan los muros de
 * la planta. Sirve para tener aparte «solo los muros», sin hojas de puerta ni
 * líneas de ventana, y compararlo con `blocked`.
 */
export function rasterizeSegments(map: FloorMap, segments: Segment[], options: FloorOptions = DEFAULT_FLOOR_OPTIONS): Uint8Array {
  const cells = new Uint8Array(map.grid.nx * map.grid.ny);
  for (const segment of segments) paintSegment(map.grid, cells, extend(segment, options.extendM));
  return cells;
}

export interface ClosureEvidence {
  /**
   * `true` si el cierre hace falta (sin él los dos lados se comunican por ahí) y
   * separa una zona cerrada que tiene algún rótulo de estancia de otra zona con
   * rótulo o del exterior.
   */
  valid: boolean;
  /** Celdas de la zona con rótulo más pequeña que deja cerrada (cuanto menor, más ceñido el cierre). */
  score: number;
}

/**
 * Prueba un cierre de hueco dudoso sobre una planta ya calculada, sin
 * modificarla: lo dibuja, mira qué queda a cada lado y lo borra. `probeA` y
 * `probeB` son dos puntos, uno a cada lado del cierre.
 *
 * `firm` es la cuadrícula de «solo muros y huecos ya aceptados» (ver
 * `rasterizeSegments`). Con ella se comprueba además que el cierre haga falta:
 * quitando lo que haya dibujado dentro del propio hueco (la hoja de una puerta,
 * las líneas de una ventana), los dos lados tienen que comunicarse. Si ya los
 * separa un muro u otro cierre, no es un hueco.
 */
export function evaluateClosure(
  map: FloorMap,
  lines: Segment[],
  probeA: Point2,
  probeB: Point2,
  labels: RoomLabel[],
  options: FloorOptions = DEFAULT_FLOOR_OPTIONS,
  firm?: Uint8Array,
): ClosureEvidence {
  const { grid, blocked } = map;
  const { nx, ny } = grid;
  const total = nx * ny;
  /** Celda sin muro más cercana a un punto, en un radio de 12 cm. */
  const freeCellNear = (point: Point2): number => {
    const { ix, iy } = cellOf(grid, point);
    const reach = Math.ceil(0.12 / grid.cell);
    let best = -1;
    let bestDistance = Infinity;
    for (let dy = -reach; dy <= reach; dy++) {
      for (let dx = -reach; dx <= reach; dx++) {
        const x = ix + dx;
        const y = iy + dy;
        if (!inGrid(grid, x, y) || blocked[y * nx + x] === 1) continue;
        const squared = dx * dx + dy * dy;
        if (squared < bestDistance) {
          bestDistance = squared;
          best = y * nx + x;
        }
      }
    }
    return best;
  };

  const before = blocked.slice();
  paintClosure(map, lines, options);
  const startA = freeCellNear(probeA);
  const startB = freeCellNear(probeB);
  const result: ClosureEvidence = { valid: false, score: Infinity };
  if (startA >= 0 && startB >= 0) {
    const mark = new Uint8Array(total);
    const queue = new Int32Array(total);
    /** Rellena desde una celda y devuelve cuántas celdas alcanza y si llega al borde del dibujo (exterior). */
    const flood = (start: number, value: number): { cells: number; escaped: boolean } => {
      let head = 0;
      let tail = 0;
      let escaped = false;
      mark[start] = value;
      queue[tail++] = start;
      while (head < tail) {
        const index = queue[head++];
        const x = index % nx;
        if (x === 0 || x === nx - 1 || index < nx || index >= total - nx) escaped = true;
        const visit = (next: number) => {
          if (mark[next] === 0 && blocked[next] === 0) {
            mark[next] = value;
            queue[tail++] = next;
          }
        };
        if (x > 0) visit(index - 1);
        if (x < nx - 1) visit(index + 1);
        if (index >= nx) visit(index - nx);
        if (index < total - nx) visit(index + nx);
      }
      return { cells: tail, escaped };
    };
    let needed = true;
    if (firm && lines.length > 0) {
      // Dentro del rectángulo del hueco (con dos celdas de margen) solo cuentan los muros.
      const margin = 2;
      const xs = lines.flatMap((line) => [line.a.x, line.b.x]);
      const ys = lines.flatMap((line) => [line.a.y, line.b.y]);
      const low = cellOf(grid, { x: Math.min(...xs), y: Math.min(...ys) });
      const high = cellOf(grid, { x: Math.max(...xs), y: Math.max(...ys) });
      blocked.set(before);
      for (let y = Math.max(0, low.iy - margin); y <= Math.min(ny - 1, high.iy + margin); y++) {
        for (let x = Math.max(0, low.ix - margin); x <= Math.min(nx - 1, high.ix + margin); x++) blocked[y * nx + x] = firm[y * nx + x];
      }
      flood(startA, 3);
      needed = mark[startB] === 3;
      mark.fill(0);
      blocked.set(before);
      paintClosure(map, lines, options);
    }
    const sideA = needed ? flood(startA, 1) : { cells: 0, escaped: false };
    if (needed && mark[startB] === 0) {
      const sideB = flood(startB, 2);
      const found = [0, 0, 0];
      for (const label of labels) {
        const { ix, iy } = cellOf(grid, label.position);
        if (inGrid(grid, ix, iy)) found[mark[iy * nx + ix]]++;
      }
      const roomA = found[1] > 0 && !sideA.escaped;
      const roomB = found[2] > 0 && !sideB.escaped;
      if ((roomA && (roomB || sideB.escaped)) || (roomB && sideA.escaped)) {
        result.valid = true;
        result.score = Math.min(roomA ? sideA.cells : Infinity, roomB ? sideB.cells : Infinity);
      }
    }
  }
  blocked.set(before);
  return result;
}
