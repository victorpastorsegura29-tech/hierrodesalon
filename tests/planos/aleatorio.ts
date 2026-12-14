// Fabrica descripciones de planos al azar (pero repetibles: la misma semilla
// da siempre el mismo plano). Cada plano sale con una distribución, unas
// puertas, unos puntos eléctricos y unas «manías» de dibujo distintas.

import type { RoomType } from "@/lib/planos/clasificar";
import { NAMING_STYLES, type OpeningSpec, type PlanSpec, type PointSpec, type SpecKind } from "@/lib/planos/generador";

/** Generador de números al azar repetible (mulberry32). */
export function createRandom(seed: number) {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    /** Número entre `min` y `max`, redondeado a `step`. */
    range: (min: number, max: number, step = 0.05): number => Math.round((min + next() * (max - min)) / step) * step,
    int: (min: number, max: number): number => min + Math.floor(next() * (max - min + 1)),
    pick: <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)],
    chance: (probability: number): boolean => next() < probability,
    shuffle: <T>(items: T[]): T[] => {
      const copy = [...items];
      for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
      }
      return copy;
    },
  };
}

const LABELS: Record<RoomType, string[]> = {
  living: ["SALÓN", "SALON-COMEDOR", "Salón", "ESTAR-COMEDOR", "SALA DE ESTAR"],
  kitchen: ["COCINA", "Cocina", "COCINA-OFFICE"],
  bathroom: ["BAÑO", "BAÑO 1", "ASEO", "Baño"],
  bedroom: ["DORMITORIO 1", "DORMITORIO PRINCIPAL", "HABITACIÓN 2", "Dorm. 2", "DORMITORIO 3"],
  hall: ["PASILLO", "DISTRIBUIDOR", "VESTÍBULO", "HALL", "RECIBIDOR"],
  other: ["TRASTERO", "DESPENSA", "LAVADERO", "DESPACHO"],
};

/** Borde de una casilla de la retícula: frontera entre dos estancias o con el exterior. */
interface GridEdge {
  vertical: boolean;
  /** Índice de la línea de la retícula (en xs si es vertical, en ys si no). */
  line: number;
  /** Tramo que ocupa a lo largo del muro. */
  from: number;
  to: number;
  /** Estancias a cada lado (−1 = exterior): `low` es la de coordenada menor. */
  low: number;
  high: number;
}

export interface RandomPlanOptions {
  /** Fuerza un estilo de nombres (índice en NAMING_STYLES). */
  naming?: number;
  /** Fuerza el grosor de muro (0 = una sola línea). */
  wallM?: number;
  /**
   * Planos difíciles: viviendas más grandes (con circuitos desdoblados),
   * estancias estrechas, huecos pegados a las esquinas y pilares sueltos y adosados.
   */
  hard?: boolean;
}

/** Devuelve la descripción de un plano al azar. */
export function randomPlanSpec(seed: number, forced: RandomPlanOptions = {}): PlanSpec {
  const random = createRandom(seed);
  const hard = forced.hard ?? false;
  const columns = hard ? random.int(2, 6) : random.int(2, 4);
  const rows = hard ? random.int(2, 4) : random.int(2, 3);
  const xs = [0];
  for (let i = 0; i < columns; i++) xs.push(Math.round((xs[i] + (hard ? random.range(1.4, 5) : random.range(2.2, 4.6))) * 100) / 100);
  const ys = [0];
  for (let i = 0; i < rows; i++) ys.push(Math.round((ys[i] + (hard ? random.range(1.4, 4.6) : random.range(2.2, 4.2))) * 100) / 100);

  // ----- Estancias: una por casilla, con algunas fusiones y algún hueco exterior -----
  const cells: number[][] = [];
  for (let row = 0; row < rows; row++) {
    cells.push([]);
    for (let column = 0; column < columns; column++) cells[row].push(row * columns + column);
  }
  const relabel = (from: number, to: number) => {
    for (const row of cells) for (let column = 0; column < columns; column++) if (row[column] === from) row[column] = to;
  };
  const merges = random.int(0, Math.max(1, Math.floor((rows * columns) / 3)));
  for (let i = 0; i < merges; i++) {
    const row = random.int(0, rows - 1);
    const column = random.int(0, columns - 1);
    if (random.chance(0.5) && column + 1 < columns) relabel(cells[row][column + 1], cells[row][column]);
    else if (row + 1 < rows) relabel(cells[row + 1][column], cells[row][column]);
  }
  // Huecos: se vacía alguna casilla de esquina (planta en L o en U) si no parte la vivienda.
  const connected = (): boolean => {
    const filled: Array<[number, number]> = [];
    for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) if (cells[row][column] >= 0) filled.push([row, column]);
    if (filled.length === 0) return false;
    const seen = new Set<string>([filled[0].join(":")]);
    const queue = [filled[0]];
    while (queue.length > 0) {
      const [row, column] = queue.pop()!;
      for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const r = row + dr;
        const c = column + dc;
        if (r < 0 || c < 0 || r >= rows || c >= columns || cells[r][c] < 0 || seen.has(`${r}:${c}`)) continue;
        seen.add(`${r}:${c}`);
        queue.push([r, c]);
      }
    }
    return seen.size === filled.length;
  };
  const voids = random.chance(0.55) ? random.int(1, 2) : 0;
  for (let i = 0; i < voids; i++) {
    // Esquinas y, en plantas anchas, también casillas del borde (da plantas en U).
    const candidates: Array<[number, number]> = [];
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        const border = row === 0 || row === rows - 1 || column === 0 || column === columns - 1;
        if (border && cells[row][column] >= 0) candidates.push([row, column]);
      }
    }
    const [row, column] = random.pick(candidates);
    const label = cells[row][column];
    const shared = cells.flat().filter((value) => value === label).length > 1;
    if (shared) continue;
    cells[row][column] = -1;
    const remaining = new Set(cells.flat().filter((value) => value >= 0)).size;
    if (!connected() || remaining < 2) cells[row][column] = label;
  }
  // Renumerar las estancias de 0 en adelante.
  const ids = [...new Set(cells.flat().filter((value) => value >= 0))];
  for (const row of cells) for (let column = 0; column < columns; column++) if (row[column] >= 0) row[column] = ids.indexOf(row[column]);
  const roomCount = ids.length;

  // ----- Tipo y nombre de cada estancia -----
  const areas = new Array<number>(roomCount).fill(0);
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      if (cells[row][column] >= 0) areas[cells[row][column]] += (xs[column + 1] - xs[column]) * (ys[row + 1] - ys[row]);
    }
  }
  const bySize = areas.map((area, index) => ({ area, index })).sort((a, b) => b.area - a.area);
  const types = new Array<RoomType>(roomCount).fill("bedroom");
  types[bySize[0].index] = "living";
  if (roomCount >= 2) types[bySize[bySize.length - 1].index] = "bathroom";
  if (roomCount >= 3) types[bySize[1].index] = "kitchen";
  if (roomCount >= 5) types[bySize[bySize.length - 2].index] = "hall";
  if (roomCount >= 7) types[bySize[bySize.length - 3].index] = "other";
  const usedLabels = new Set<string>();
  const rooms = types.map((type) => {
    // De vez en cuando, una estancia sin rótulo.
    // En los planos difíciles todas las estancias llevan rótulo: un hueco sin puerta
    // dibujada, entre dos machones cortos y hacia una estancia sin nombre, no se
    // distingue de dos pilares adosados.
    if (!hard && type === "bedroom" && random.chance(0.1)) return { label: "", type: "other" as RoomType };
    let label = random.pick(LABELS[type]);
    for (let attempt = 0; usedLabels.has(label) && attempt < 10; attempt++) label = random.pick(LABELS[type]);
    if (usedLabels.has(label)) label = `${label} ${usedLabels.size + 1}`;
    usedLabels.add(label);
    return { label, type };
  });

  const wallM = forced.wallM ?? random.pick([0.1, 0.15, 0.2, 0.25, 0.3, 0.15, 0.2, 0]);
  const half = wallM / 2;

  // ----- Bordes de la retícula -----
  const edges: GridEdge[] = [];
  const at = (row: number, column: number): number => (row >= 0 && row < rows && column >= 0 && column < columns ? cells[row][column] : -1);
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column <= columns; column++) {
      const low = at(row, column - 1);
      const high = at(row, column);
      if (low !== high) edges.push({ vertical: true, line: column, from: ys[row], to: ys[row + 1], low, high });
    }
  }
  for (let row = 0; row <= rows; row++) {
    for (let column = 0; column < columns; column++) {
      const low = at(row - 1, column);
      const high = at(row, column);
      if (low !== high) edges.push({ vertical: false, line: row, from: xs[column], to: xs[column + 1], low, high });
    }
  }
  /** Zonas ya ocupadas de cada borde (huecos y mecanismos), para no pisarse. */
  const taken = new Map<GridEdge, Array<[number, number]>>();
  const isFree = (edge: GridEdge, from: number, to: number): boolean =>
    from >= edge.from + half + 0.12 && to <= edge.to - half - 0.12 && !(taken.get(edge) ?? []).some(([a, b]) => from < b && to > a);
  const take = (edge: GridEdge, from: number, to: number) => {
    const list = taken.get(edge) ?? [];
    list.push([from, to]);
    taken.set(edge, list);
  };
  /**
   * Busca sitio en un borde para algo de ancho `width`. `gap` es la distancia
   * mínima a las esquinas (por defecto, 12 cm más la separación `padding`).
   */
  const placeSpan = (edge: GridEdge, width: number, padding: number, gap = 0.12 + padding): number | null => {
    const min = edge.from + half + gap;
    const max = edge.to - half - gap - width;
    if (max < min) return null;
    for (let attempt = 0; attempt < 12; attempt++) {
      // Con hueco 0 se prueba primero justo en la esquina.
      const start = gap === 0 && attempt === 0 ? Math.round(min * 1000) / 1000 : Math.round(random.range(min, max, 0.01) * 100) / 100;
      const overlaps = (taken.get(edge) ?? []).some(([a, b]) => start - padding < b && start + width + padding > a);
      if (gap === 0.12 + padding ? isFree(edge, start - padding, start + width + padding) : !overlaps && start >= min - 1e-9 && start <= max + 1e-9) return start;
    }
    return null;
  };
  /** Distancia de un hueco a la esquina: la normal o, en los planos difíciles, hasta pegado a ella. */
  // Con muros de una línea se deja siempre al menos una rayita de esquina: dos huecos
  // que empezaran justo en la misma esquina la dejarían sin dibujar.
  const openingGap = (): number | undefined => (hard ? random.pick(wallM > 0 ? [0.17, 0.08, 0.03, 0, 0] : [0.17, 0.08, 0.03, 0.03]) : undefined);

  // ----- Pilares (solo en los planos difíciles y con muros de doble línea) -----
  const pillars: NonNullable<PlanSpec["pillars"]> = [];
  if (hard && wallM > 0) {
    const cm = (value: number) => Math.round(value * 100) / 100;
    // Adosados: un resalte de la pared hacia una de las estancias.
    for (const edge of edges) {
      if (!random.chance(0.12)) continue;
      const width = random.pick([0.3, 0.4, 0.5]);
      const depth = random.pick([0.05, 0.1, 0.15, 0.2]);
      const along = placeSpan(edge, width, 0.05, 0.3);
      if (along === null) continue;
      take(edge, along - 0.05, along + width + 0.05);
      const sign = edge.high >= 0 && (edge.low < 0 || random.chance(0.5)) ? 1 : -1;
      const line = edge.vertical ? xs[edge.line] : ys[edge.line];
      // Sin redondear: el pilar arranca justo en la cara del muro.
      const near = line + sign * half;
      const far = line + sign * (half + depth);
      const [low, high] = [Math.min(near, far), Math.max(near, far)];
      pillars.push(edge.vertical ? { x0: low, x1: high, y0: along, y1: cm(along + width) } : { x0: along, x1: cm(along + width), y0: low, y1: high });
    }
    // Sueltos: en casillas grandes, apartados del centro (donde va la luz) y de las paredes.
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        if (cells[row][column] < 0 || !random.chance(0.15)) continue;
        const width = xs[column + 1] - xs[column];
        const height = ys[row + 1] - ys[row];
        if (width < 3.3 + wallM || height < 3.3 + wallM) continue;
        const sizeX = random.pick([0.25, 0.3, 0.4, 0.3]);
        const sizeY = random.chance(0.6) ? sizeX : random.pick([0.3, 0.5]);
        const centerX = (xs[column] + xs[column + 1]) / 2 + random.pick([-1, 1]) * 0.75;
        const centerY = (ys[row] + ys[row + 1]) / 2 + random.pick([-1, 1]) * 0.75;
        pillars.push({ x0: cm(centerX - sizeX / 2), x1: cm(centerX + sizeX / 2), y0: cm(centerY - sizeY / 2), y1: cm(centerY + sizeY / 2) });
      }
    }
  }

  // ----- Puertas: las justas para que todas las estancias se comuniquen, y la de entrada -----
  const doors: OpeningSpec[] = [];
  const doorEdges: GridEdge[] = [];
  const doorStyle = random.pick(["arc", "bulge", "block", "none", "mixed"] as const);
  const addDoor = (edge: GridEdge): boolean => {
    const width = random.pick([0.7, 0.8, 0.9]);
    const start = placeSpan(edge, width, 0.05, openingGap());
    if (start === null) return false;
    take(edge, start - 0.05, start + width + 0.05);
    const symbol = doorStyle === "mixed" ? random.pick(["arc", "bulge", "block", "none"] as const) : doorStyle;
    // La hoja abre hacia una estancia, nunca hacia el exterior.
    let side: 1 | -1 = random.chance(0.5) ? 1 : -1;
    if (edge.low < 0) side = 1;
    if (edge.high < 0) side = -1;
    doors.push({ vertical: edge.vertical, line: edge.line, start, width, symbol, side, hingeAtEnd: random.chance(0.5) });
    doorEdges.push(edge);
    return true;
  };
  const group = rooms.map((_, index) => index);
  const find = (index: number): number => (group[index] === index ? index : (group[index] = find(group[index])));
  for (const edge of random.shuffle(edges.filter((candidate) => candidate.low >= 0 && candidate.high >= 0))) {
    const a = find(edge.low);
    const b = find(edge.high);
    if (a === b && !random.chance(0.12)) continue;
    if (addDoor(edge)) group[a] = b;
  }
  const exterior = edges.filter((edge) => edge.low < 0 || edge.high < 0);
  const roomOfEdge = (edge: GridEdge) => (edge.low < 0 ? edge.high : edge.low);
  const hallIndex = types.indexOf("hall") >= 0 ? types.indexOf("hall") : types.indexOf("living");
  const entranceCandidates = random.shuffle(exterior.filter((edge) => roomOfEdge(edge) === hallIndex));
  let entrance: GridEdge | null = null;
  for (const edge of [...entranceCandidates, ...random.shuffle(exterior)]) {
    if (addDoor(edge)) {
      entrance = edge;
      break;
    }
  }

  // ----- Ventanas -----
  /** `true` si un hueco sin dibujar en ese sitio no dejaría ni jambas ni esquinas (ver más abajo). */
  const leavesNoTrace = (edge: GridEdge, start: number, width: number): boolean => {
    if (start > edge.from + half + 1e-6 || start + width < edge.to - half - 1e-6) return false;
    const along = (edge.vertical ? ys : xs).indexOf(edge.from);
    // Casilla exterior a la que da el hueco, y las dos que tiene a los lados.
    const outside = edge.low < 0 ? edge.line - 1 : edge.line;
    const beside = (step: number): number => (edge.vertical ? at(along + step, outside) : at(outside, along + step));
    return beside(-1) >= 0 && beside(1) >= 0;
  };
  const windows: OpeningSpec[] = [];
  const windowStyle = random.pick(["lines", "gap-lines", "none", "mixed"] as const);
  for (const edge of exterior) {
    if (edge === entrance || !random.chance(0.6)) continue;
    const width = random.range(0.8, 1.6, 0.1);
    const start = placeSpan(edge, width, 0.05, openingGap());
    if (start === null) continue;
    take(edge, start - 0.05, start + width + 0.05);
    const picked = windowStyle === "mixed" ? random.pick(["lines", "gap-lines", "none"] as const) : windowStyle;
    // Una ventana sin dibujar que ocupa la pared entera y da a un patio cuyas
    // paredes laterales siguen en línea con las de la estancia no deja rastro
    // en el plano: ni jambas ni esquinas. Nadie podría verla, así que se dibuja.
    const symbol = picked === "none" && leavesNoTrace(edge, start, width) ? "lines" : picked;
    windows.push({ vertical: edge.vertical, line: edge.line, start, width, symbol });
  }

  // ----- Puntos eléctricos -----
  const points: PointSpec[] = [];
  /** Coloca un mecanismo en una pared de la estancia. */
  const onWall = (room: number, kind: SpecKind, preferred?: GridEdge): boolean => {
    const own = edges.filter((edge) => edge.low === room || edge.high === room);
    const order = preferred ? [preferred, ...random.shuffle(own)] : random.shuffle(own);
    for (const edge of order) {
      const along = placeSpan(edge, 0, 0.14);
      if (along === null) continue;
      take(edge, along - 0.14, along + 0.14);
      // La estancia está del lado de coordenada mayor (`high`) o menor (`low`).
      const sign = edge.high === room ? 1 : -1;
      const line = edge.vertical ? xs[edge.line] : ys[edge.line];
      const across = line + sign * half;
      const angleDeg = edge.vertical ? (sign === 1 ? 0 : 180) : sign === 1 ? 90 : 270;
      points.push(edge.vertical ? { kind, x: across, y: along, angleDeg } : { kind, x: along, y: across, angleDeg });
      return true;
    }
    return false;
  };
  if (entrance) onWall(hallIndex, "panel", entrance);
  else onWall(hallIndex, "panel");

  rooms.forEach((room, index) => {
    // Puntos de luz: en el centro de alguna casilla de la estancia.
    const own: Array<[number, number]> = [];
    for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) if (cells[row][column] === index) own.push([row, column]);
    const lights = Math.min(own.length, room.type === "living" ? 2 : 1);
    for (const [row, column] of random.shuffle(own).slice(0, lights)) {
      points.push({ kind: "light", x: (xs[column] + xs[column + 1]) / 2, y: (ys[row] + ys[row + 1]) / 2, angleDeg: 90 });
    }
    // Interruptor: junto a una puerta de la estancia, si la hay.
    const doorEdge = doorEdges.find((edge) => edge.low === index || edge.high === index);
    onWall(index, random.chance(0.3) ? "switch" : "switch", doorEdge);

    const sockets = { living: random.int(3, 6), bedroom: random.int(2, 4), kitchen: random.int(2, 5), bathroom: random.int(1, 2), hall: random.int(1, 2), other: random.int(1, 2) }[room.type];
    for (let i = 0; i < sockets; i++) onWall(index, "socket");
    if (room.type === "kitchen") {
      onWall(index, "cooker");
      onWall(index, "washer");
      if (random.chance(0.5)) onWall(index, "washer");
      if (random.chance(0.3)) onWall(index, "dryer");
    }
    if (room.type === "living") {
      if (random.chance(0.6)) onWall(index, "telecom");
      if (random.chance(0.4)) onWall(index, "airConditioning");
      if (random.chance(0.3)) onWall(index, "heating");
    }
  });

  const naming = NAMING_STYLES[forced.naming ?? random.int(0, NAMING_STYLES.length - 1)];
  const unit = random.pick(["mm", "cm", "m", "m", "mm"] as const);
  return {
    xs,
    ys,
    cells,
    rooms,
    wallM,
    wallStyle: random.pick(["lines", "polylines", "legacy-polylines"] as const),
    doors,
    windows,
    points,
    naming,
    unit,
    declareUnit: random.chance(0.6),
    ...(pillars.length > 0 ? { pillars } : {}),
    origin: random.pick([
      { x: 0, y: 0 },
      { x: 12.35, y: -7.6 },
      { x: -250.5, y: 830.25 },
      { x: 1520, y: 2210 },
    ]),
    extras: {
      furniture: random.chance(0.5),
      dimensions: random.chance(0.5),
      frame: random.chance(0.4),
      legend: random.chance(0.4),
      hiddenLayer: random.chance(0.3),
      areaTexts: random.chance(0.5),
      mtext: random.chance(0.3),
      centeredText: random.chance(0.5),
    },
  };
}
