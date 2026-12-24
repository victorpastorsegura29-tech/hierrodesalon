// Pinta un boceto en una hoja: muros, huecos, trazado de cada circuito,
// símbolos, rótulos y cotas. Lo usan la lámina en PDF y el croquis que va
// dentro de los impresos, así que aquí no hay ni cajetín ni leyenda.

import type { PageItem, Rgb } from "@/lib/documentos/pagina";
import { sanitizeText, textWidth, wrapText } from "@/lib/documentos/texto";
import { formatNumber } from "@/lib/formato";
import { blockSvg, findLibraryBlock, type LibraryBlock } from "../bloques";
import { circuitColor } from "../colores-circuito";
import { insidePolygon } from "../dibujo/geometria";
import { spotsOf, type Path, type PlanSketch, type SketchRoom, type Spot } from "./boceto";
import type { Dimension } from "./cotas";

/** Puntos de imprenta que hay en un milímetro de papel. */
export const POINTS_PER_MM = 72 / 25.4;

const INK: Rgb = [0.055, 0.067, 0.063];
const WHITE: Rgb = [1, 1, 1];
const WALL: Rgb = [0.24, 0.26, 0.25];
const SOFT_WALL: Rgb = [0.83, 0.84, 0.82];
const SOFT_LINE: Rgb = [0.5, 0.53, 0.51];
const QUIET: Rgb = [0.36, 0.39, 0.37];

/** Color «#rrggbb» como lo quiere la hoja. */
export function rgbOf(hex: string): Rgb {
  const value = Number.parseInt(hex.slice(1), 16);
  return [((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255];
}

/** Dónde cae el boceto en la hoja: su esquina y cuántos puntos mide cada milímetro real. */
export interface Frame {
  x: number;
  y: number;
  k: number;
}

export interface PaintOptions {
  /** «distribucion»: muros en negro y cotas; «instalacion»: muros en gris y la instalación encima. */
  look: "distribucion" | "instalacion";
  symbols: boolean;
  /** Puntos de hoja que mide cada metro del dibujo de los símbolos: van más grandes que a escala para que se lean. */
  symbolSize: number;
  dimensions?: ReadonlyArray<Dimension>;
  /** Tamaño de los rótulos de las estancias. */
  textSize: number;
  /** Lo que se escribe debajo del nombre de cada estancia: su superficie, si no se dice otra cosa. Con `null`, las estancias van sin rótulo. */
  roomText?: ((room: SketchRoom) => string) | null;
}

export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const rectAt = (x: number, y: number, w: number, h: number): Rect => ({ x0: x - w / 2, y0: y - h / 2, x1: x + w / 2, y1: y + h / 2 });
const overlap = (a: Rect, b: Rect): number => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));

/** `true` si el tramo pasa por dentro del rectángulo. */
function crosses(rect: Rect, a: Spot, b: Spot): boolean {
  let [from, to] = [0, 1];
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  for (const [step, gap] of [
    [-dx, a.x - rect.x0],
    [dx, rect.x1 - a.x],
    [-dy, a.y - rect.y0],
    [dy, rect.y1 - a.y],
  ]) {
    if (step === 0) {
      if (gap <= 0) return false;
      continue;
    }
    if (step < 0) from = Math.max(from, gap / step);
    else to = Math.min(to, gap / step);
    if (from >= to) return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Símbolos
// ---------------------------------------------------------------------------

const ARC_STEP_DEG = 15;

function arcSpots(x: number, y: number, radius: number, startDeg: number, endDeg: number): Spot[] {
  const sweep = (((endDeg - startDeg) % 360) + 360) % 360 || 360;
  const steps = Math.max(2, Math.ceil(sweep / ARC_STEP_DEG));
  return Array.from({ length: steps + 1 }, (_, step) => {
    const angle = ((startDeg + (sweep * step) / steps) * Math.PI) / 180;
    return { x: x + radius * Math.cos(angle), y: y + radius * Math.sin(angle) };
  });
}

/**
 * Un bloque de la biblioteca en su sitio. Por dentro va en blanco, para que se
 * lea aunque le pase un tubo por debajo.
 */
export function symbolItems(block: LibraryBlock, at: Spot, facingDeg: number, size: number, color: Rgb, width = 0.65): PageItem[] {
  const angle = (facingDeg * Math.PI) / 180;
  const [fx, fy] = [Math.cos(angle), Math.sin(angle)];
  // El eje Y del bloque mira hacia dentro de la estancia y el X le queda a la derecha.
  const put = (p: Spot): Spot => ({ x: at.x + size * (-fy * p.x + fx * p.y), y: at.y + size * (fx * p.x + fy * p.y) });
  const flat = (points: Spot[]): number[] => points.map(put).flatMap((p) => [p.x, p.y]);
  const fills: PageItem[] = [];
  const strokes: PageItem[] = [];
  for (const item of block.items) {
    switch (item.type) {
      case "line": {
        const [a, b] = [put(item.a), put(item.b)];
        strokes.push({ kind: "line", x1: a.x, y1: a.y, x2: b.x, y2: b.y, width, color });
        break;
      }
      case "circle": {
        const centre = put(item.center);
        fills.push({ kind: "circle", cx: centre.x, cy: centre.y, r: item.radius * size, fill: WHITE });
        strokes.push({ kind: "circle", cx: centre.x, cy: centre.y, r: item.radius * size, stroke: color, width });
        break;
      }
      case "arc": {
        const points = flat(arcSpots(item.center.x, item.center.y, item.radius, item.startDeg, item.endDeg));
        fills.push({ kind: "polyline", points, closed: true, fill: WHITE });
        strokes.push({ kind: "polyline", points, stroke: color, width });
        break;
      }
      case "polyline": {
        const points = flat(item.points);
        if (item.closed) fills.push({ kind: "polyline", points, closed: true, fill: WHITE });
        strokes.push({ kind: "polyline", points, closed: item.closed, stroke: color, width });
        break;
      }
      case "text": {
        const p = put(item.position);
        strokes.push({ kind: "text", x: p.x, y: p.y + item.height * size * 0.36, text: sanitizeText(item.text), size: item.height * size, font: "bold", color, align: "center" });
        break;
      }
      default:
        break;
    }
  }
  return [...fills, ...strokes];
}

/** Lo que ocupa un símbolo puesto en su sitio. */
export function symbolRect(block: LibraryBlock, at: Spot, facingDeg: number, size: number): Rect {
  const { box } = blockSvg(block);
  const angle = (facingDeg * Math.PI) / 180;
  const [fx, fy] = [Math.cos(angle), Math.sin(angle)];
  const corners = [
    [box.x, -box.y],
    [box.x + box.width, -box.y],
    [box.x, -(box.y + box.height)],
    [box.x + box.width, -(box.y + box.height)],
  ].map(([x, y]) => ({ x: at.x + size * (-fy * x + fx * y), y: at.y + size * (fx * x + fy * y) }));
  return {
    x0: Math.min(...corners.map((p) => p.x)),
    y0: Math.min(...corners.map((p) => p.y)),
    x1: Math.max(...corners.map((p) => p.x)),
    y1: Math.max(...corners.map((p) => p.y)),
  };
}

interface PlacedSymbol {
  block: LibraryBlock;
  at: Spot;
  facing: number;
  circuit: string;
}

/**
 * Separa los símbolos de una misma pared que se pisan en el papel, moviendo lo
 * menos posible cada uno: a escala 1:100 dos bases a 20 cm quedan a 2 mm.
 * `reach` dice hasta dónde llega la pared desde un punto en cada sentido.
 */
export function spreadAlong(positions: ReadonlyArray<{ at: number; half: number }>, range: { from: number; to: number }): number[] {
  const order = positions.map((_, index) => index).sort((a, b) => positions[a].at - positions[b].at);
  // Con lo que ocupan los de antes ya descontado, separarlos es buscar la escalera creciente más cercana.
  let offset = 0;
  const offsets = order.map((index, i) => {
    if (i > 0) offset += positions[order[i - 1]].half + positions[index].half;
    return offset;
  });
  const blocks: Array<{ sum: number; count: number }> = [];
  order.forEach((index, i) => {
    let group = { sum: positions[index].at - offsets[i], count: 1 };
    while (blocks.length > 0 && blocks[blocks.length - 1].sum / blocks[blocks.length - 1].count > group.sum / group.count) {
      const last = blocks.pop()!;
      group = { sum: last.sum + group.sum, count: last.count + group.count };
    }
    blocks.push(group);
  });
  const [low, high] = [range.from + positions[order[0]].half, range.to - positions[order[order.length - 1]].half - offset];
  const result = new Array<number>(positions.length);
  let i = 0;
  for (const { sum, count } of blocks) {
    const mean = sum / count;
    // Si no caben todos entre las dos esquinas, se reparten por el medio.
    const base = low <= high ? Math.min(high, Math.max(low, mean)) : (low + high) / 2;
    for (let step = 0; step < count; step++, i++) result[order[i]] = base + offsets[i];
  }
  return result;
}

/** Hasta dónde llega la estancia desde un punto en una dirección, en puntos de hoja. */
function reachOf(outlines: ReadonlyArray<Spot[]>, from: Spot, ux: number, uy: number): number {
  let best = Infinity;
  for (const outline of outlines) {
    if (!insidePolygon(outline, from)) continue;
    outline.forEach((a, index) => {
      const b = outline[(index + 1) % outline.length];
      const [ex, ey] = [b.x - a.x, b.y - a.y];
      const det = ux * ey - uy * ex;
      if (Math.abs(det) < 1e-9) return;
      const along = ((a.x - from.x) * ey - (a.y - from.y) * ex) / det;
      const share = ((a.x - from.x) * uy - (a.y - from.y) * ux) / det;
      if (along > 0 && share >= 0 && share <= 1) best = Math.min(best, along);
    });
  }
  return best;
}

/** Los símbolos en la hoja, ya separados. */
function placeSymbols(sketch: PlanSketch, frame: Frame, size: number, outlines: ReadonlyArray<Spot[]>): PlacedSymbol[] {
  const symbols: PlacedSymbol[] = sketch.points.flatMap((point) => {
    const block = findLibraryBlock(point.block);
    return block ? [{ block, at: { x: frame.x + point.x * frame.k, y: frame.y + point.y * frame.k }, facing: point.facing, circuit: point.circuit }] : [];
  });
  // Los de pared, por paredes: misma dirección y misma línea.
  const walls = new Map<string, PlacedSymbol[]>();
  for (const symbol of symbols) {
    if (symbol.block.mount !== "pared") continue;
    const angle = (symbol.facing * Math.PI) / 180;
    const across = symbol.at.x * Math.cos(angle) + symbol.at.y * Math.sin(angle);
    const key = `${Math.round(symbol.facing)}:${Math.round(across / Math.max(0.5, 40 * frame.k))}`;
    walls.set(key, [...(walls.get(key) ?? []), symbol]);
  }
  for (const group of walls.values()) {
    const angle = (group[0].facing * Math.PI) / 180;
    const [fx, fy] = [Math.cos(angle), Math.sin(angle)];
    const [ux, uy] = [-fy, fx];
    const alongOf = (p: Spot): number => p.x * ux + p.y * uy;
    // Cada estancia por su cuenta: dos bases en la misma línea con un tabique en medio no se estorban.
    const rooms = new Map<string, { list: PlacedSymbol[]; from: number; to: number }>();
    for (const symbol of group) {
      const inside = { x: symbol.at.x + fx * 60 * frame.k, y: symbol.at.y + fy * 60 * frame.k };
      const here = alongOf(symbol.at);
      const [from, to] = [here - reachOf(outlines, inside, -ux, -uy), here + reachOf(outlines, inside, ux, uy)];
      const key = Number.isFinite(from) && Number.isFinite(to) ? `${Math.round(from)}:${Math.round(to)}` : "fuera";
      const room = rooms.get(key);
      if (room) room.list.push(symbol);
      else rooms.set(key, { list: [symbol], from, to });
    }
    for (const { list, from, to } of rooms.values()) {
      if (list.length < 2) continue;
      const halves = list.map((symbol) => {
        const { box } = blockSvg(symbol.block);
        return Math.max(Math.abs(box.x), Math.abs(box.x + box.width)) * size + 0.5;
      });
      const moved = spreadAlong(
        list.map((symbol, index) => ({ at: alongOf(symbol.at), half: halves[index] })),
        { from, to },
      );
      list.forEach((symbol, index) => {
        const by = moved[index] - alongOf(symbol.at);
        symbol.at = { x: symbol.at.x + ux * by, y: symbol.at.y + uy * by };
      });
    }
  }
  return symbols;
}

// ---------------------------------------------------------------------------
// Rótulos
// ---------------------------------------------------------------------------

export interface Obstacle {
  rect: Rect;
  weight: number;
}

/** Paso con el que se busca sitio para un rótulo, en puntos. */
const LABEL_STEP = 3;

/**
 * Sitio de un rótulo dentro de una estancia: entero dentro de ella, sin pisar
 * símbolos y lo más cerca posible del centro. `hits` dice cuánto pisa.
 */
export function labelSpot(outline: Spot[], centre: Spot, w: number, h: number, obstacles: ReadonlyArray<Obstacle>, lines: ReadonlyArray<[Spot, Spot]>): { at: Spot; hits: number } | null {
  const [xs, ys] = [outline.map((p) => p.x), outline.map((p) => p.y)];
  const [minX, maxX, minY, maxY] = [Math.min(...xs) + w / 2, Math.max(...xs) - w / 2, Math.min(...ys) + h / 2, Math.max(...ys) - h / 2];
  if (minX > maxX || minY > maxY) return null;
  const spots: Array<{ x: number; y: number; far: number }> = [];
  const start = { x: Math.min(maxX, Math.max(minX, centre.x)), y: Math.min(maxY, Math.max(minY, centre.y)) };
  for (let x = start.x - Math.floor((start.x - minX) / LABEL_STEP) * LABEL_STEP; x <= maxX; x += LABEL_STEP) {
    for (let y = start.y - Math.floor((start.y - minY) / LABEL_STEP) * LABEL_STEP; y <= maxY; y += LABEL_STEP) spots.push({ x, y, far: Math.hypot(x - centre.x, y - centre.y) });
  }
  spots.sort((a, b) => a.far - b.far);
  let best: { at: Spot; hits: number } | null = null;
  for (const { x, y } of spots) {
    const rect = rectAt(x, y, w, h);
    const probes: Spot[] = [
      { x: rect.x0, y: rect.y0 },
      { x: rect.x1, y: rect.y0 },
      { x: rect.x0, y: rect.y1 },
      { x: rect.x1, y: rect.y1 },
      { x, y: rect.y0 },
      { x, y: rect.y1 },
    ];
    if (!probes.every((p) => insidePolygon(outline, p)) || outline.some((p) => p.x > rect.x0 && p.x < rect.x1 && p.y > rect.y0 && p.y < rect.y1)) continue;
    let hits = 0;
    for (const { rect: other, weight } of obstacles) {
      const shared = overlap(rect, other);
      if (shared > 0) hits += weight * (0.25 + shared / (w * h));
      if (best && hits >= best.hits) break;
    }
    if (best && hits >= best.hits) continue;
    const airy = grow(rect, LINE_AIR);
    for (const [a, b] of lines) if (crosses(airy, a, b)) hits += LINE_WEIGHT;
    if (best && hits >= best.hits) continue;
    best = { at: { x, y }, hits };
    if (hits === 0) break;
  }
  return best;
}

/** Lo que estorba un tubo por debajo de un rótulo, frente a un símbolo (1). */
const LINE_WEIGHT = 0.12;
/** Aire entre un rótulo y el tubo que le pasa al lado, en puntos. */
const LINE_AIR = 1.4;

interface LabelFormat {
  lines: string[];
  size: number;
  area: boolean;
}

/** Formas de escribir el rótulo, de la mejor a la que cabe en cualquier sitio. */
function labelFormats(name: string, size: number): LabelFormat[] {
  const words = name.split(" ");
  const half = words.length > 1 ? wrapText(name, textWidth(name, size, "bold") * 0.62, size, "bold") : [name];
  const two = half.length === 2 ? half : null;
  return [
    { lines: [name], size, area: true },
    ...(two ? [{ lines: two, size, area: true }] : []),
    { lines: [name], size: size * 0.8, area: true },
    ...(two ? [{ lines: two, size: size * 0.8, area: true }] : []),
    { lines: [name], size: size * 0.72, area: false },
    ...(two ? [{ lines: two, size: size * 0.68, area: false }] : []),
  ];
}

export const areaText = (areaM2: number): string => `${formatNumber(areaM2, 2)} m²`;

// ---------------------------------------------------------------------------
// Hoja
// ---------------------------------------------------------------------------

/** Separación entre los tubos que van juntos y grosor de cada uno, en puntos. */
const LANE = 1.15;
const ROUTE_WIDTH = 0.8;
/** Metros de trazado por cada etiqueta con el nombre del circuito. */
const METERS_PER_TAG = 14;
const MAX_TAGS = 3;

export function paintSketch(sketch: PlanSketch, frame: Frame, options: PaintOptions): PageItem[] {
  const items: PageItem[] = [];
  const { k } = frame;
  const spots = (values: Path): Spot[] => spotsOf(values).map((p) => ({ x: frame.x + p.x * k, y: frame.y + p.y * k }));
  const flat = (values: Path): number[] => spots(values).flatMap((p) => [p.x, p.y]);
  const install = options.look === "instalacion";
  const wallFill = install ? SOFT_WALL : WALL;
  const wallLine = install ? SOFT_LINE : WALL;
  const outlines = sketch.rooms.map((room) => spots(room.outline));

  // ----- Muros -----
  if (sketch.solid) {
    const edge = { stroke: wallLine, width: install ? 0.4 : 0.5 };
    for (const loop of sketch.solid.outline) items.push({ kind: "polyline", points: flat(loop), closed: true, fill: wallFill, ...edge });
    for (const loop of sketch.solid.holes) items.push({ kind: "polyline", points: flat(loop), closed: true, fill: WHITE, ...edge });
    for (const room of sketch.rooms) items.push({ kind: "polyline", points: flat(room.outline), closed: true, fill: WHITE, ...edge });
    for (const gap of sketch.solid.gaps) {
      // Un pelo más hondo que el muro, para borrar también la raya de sus caras.
      const [a, b, c, d] = spots(gap);
      const depth = Math.hypot(d.x - a.x, d.y - a.y);
      const [nx, ny] = depth > 0 ? [((d.x - a.x) / depth) * 0.45, ((d.y - a.y) / depth) * 0.45] : [0, 0];
      items.push({ kind: "polyline", points: [a.x - nx, a.y - ny, b.x - nx, b.y - ny, c.x + nx, c.y + ny, d.x + nx, d.y + ny], closed: true, fill: WHITE });
    }
  }
  for (const wall of sketch.walls) items.push({ kind: "polyline", points: flat(wall), stroke: install ? QUIET : INK, width: install ? 0.6 : 0.9 });
  for (const line of sketch.openings) items.push({ kind: "polyline", points: flat(line), stroke: install ? SOFT_LINE : INK, width: 0.4 });

  // ----- Trazado -----
  const drawn = install ? sketch.circuits.filter((circuit) => circuit.runs.length > 0) : [];
  const routes = drawn.map((circuit, index) => {
    // Los que comparten camino van en paralelo: cada circuito, un poco corrido en las dos direcciones.
    const shift = (index - (drawn.length - 1) / 2) * LANE;
    const color = rgbOf(circuitColor(circuit.code));
    const lines = circuit.runs.map((run) => spots(run).map((p) => ({ x: p.x + shift, y: p.y + shift })));
    for (const line of lines) items.push({ kind: "polyline", points: line.flatMap((p) => [p.x, p.y]), stroke: color, width: ROUTE_WIDTH });
    const pieces: Array<[Spot, Spot]> = lines.flatMap((line) => line.slice(1).map((p, step): [Spot, Spot] => [line[step], p]));
    return { circuit, color, pieces };
  });

  // ----- Símbolos -----
  const colorOf = (id: string): Rgb => {
    if (id === "") return INK;
    const circuit = sketch.circuits.find((item) => item.id === id);
    return rgbOf(circuitColor(circuit?.code ?? id.replace(/ \(\d+\)$/, "")));
  };
  const symbols = options.symbols ? placeSymbols(sketch, frame, options.symbolSize, outlines) : [];
  for (const { block, at, facing, circuit } of symbols) items.push(...symbolItems(block, at, facing, options.symbolSize, colorOf(circuit)));

  // ----- Cotas -----
  const obstacles: Obstacle[] = symbols.map(({ block, at, facing }) => ({ rect: grow(symbolRect(block, at, facing, options.symbolSize), 0.8), weight: 1 }));
  for (const line of sketch.openings) {
    if (line.length < 8) continue;
    const sweep = spots(line);
    obstacles.push({ rect: { x0: Math.min(...sweep.map((p) => p.x)), y0: Math.min(...sweep.map((p) => p.y)), x1: Math.max(...sweep.map((p) => p.x)), y1: Math.max(...sweep.map((p) => p.y)) }, weight: 0.4 });
  }
  if (options.dimensions) {
    const painted = paintDimensions(options.dimensions, frame, options.textSize * 0.86);
    items.push(...painted.items);
    obstacles.push(...painted.rects.map((rect) => ({ rect, weight: 1 })));
  }

  // ----- Rótulos de las estancias -----
  const routeLines = routes.flatMap((route) => route.pieces);
  sketch.rooms.forEach((room, index) => {
    const outline = outlines[index];
    if (outline.length < 3 || options.roomText === null) return;
    const name = sanitizeText(room.name);
    const below = sanitizeText(options.roomText?.(room) ?? areaText(room.areaM2));
    const centre = centreOf(outline);
    const near = routeLines.filter(([a, b]) => crosses(boundsOf(outline), a, b));
    let chosen: { format: LabelFormat; at: Spot; hits: number } | null = null;
    for (const format of labelFormats(name, options.textSize)) {
      const small = format.size * 0.88;
      const w = Math.max(...format.lines.map((line) => textWidth(line, format.size, "bold")), format.area ? textWidth(below, small) : 0) + 2;
      const h = format.lines.length * format.size * 1.12 + (format.area ? small * 1.2 : 0) + 1;
      const spot = labelSpot(outline, centre, w, h, obstacles, near);
      if (!spot) continue;
      // Más pequeño solo si así deja de pisar un símbolo.
      if (!chosen || spot.hits < chosen.hits - 0.2) chosen = { format, at: spot.at, hits: spot.hits };
      if (chosen.hits < 0.4) break;
    }
    if (!chosen) return;
    const { format, at } = chosen;
    const small = format.size * 0.88;
    const h = format.lines.length * format.size * 1.12 + (format.area ? small * 1.2 : 0);
    const w = Math.max(...format.lines.map((line) => textWidth(line, format.size, "bold")), format.area ? textWidth(below, small) : 0);
    const box = rectAt(at.x, at.y, w + 2, h + 1);
    if (near.some(([a, b]) => crosses(box, a, b))) items.push({ kind: "rect", x: box.x0, y: box.y0, w: w + 2, h: h + 1, fill: WHITE });
    let y = at.y - h / 2 + format.size * 0.86;
    for (const line of format.lines) {
      items.push({ kind: "text", x: at.x, y, text: line, size: format.size, font: "bold", color: INK, align: "center" });
      y += format.size * 1.12;
    }
    if (format.area) items.push({ kind: "text", x: at.x, y: y + (small - format.size) * 0.86 + small * 0.08, text: below, size: small, color: QUIET, align: "center" });
    obstacles.push({ rect: box, weight: 2 });
  });

  // ----- Nombre de cada circuito, sobre su tubo -----
  for (const { circuit, color, pieces } of routes) {
    const total = pieces.reduce((sum, [a, b]) => sum + Math.hypot(b.x - a.x, b.y - a.y), 0);
    const wanted = Math.min(MAX_TAGS, Math.max(1, Math.round(total / k / 1000 / METERS_PER_TAG)));
    const others = routes.filter((route) => route.circuit !== circuit).flatMap((route) => route.pieces);
    const label = sanitizeText(circuit.id);
    const [w, h] = [textWidth(label, TAG_SIZE, "bold") + 3, TAG_SIZE + 1.6];
    const placed: Spot[] = [];
    /** Mejor sitio de una etiqueta: encima de su tubo o, con `aside`, pegada a él por un lado. */
    const tagSpot = (aside: ReadonlyArray<-1 | 0 | 1>): { at: Spot; cost: number } | null => {
      let best: { at: Spot; cost: number } | null = null;
      for (const [a, b] of pieces) {
        const size = Math.hypot(b.x - a.x, b.y - a.y);
        if (size < 4) continue;
        const [ux, uy] = [(b.x - a.x) / size, (b.y - a.y) / size];
        const reach = (Math.abs(uy) * w + Math.abs(ux) * h) / 2;
        for (let along = Math.min(4, size / 2); along <= size - Math.min(4, size / 2) + 1e-6; along += 4) {
          for (const side of aside) {
            const at = { x: a.x + ux * along - uy * reach * side, y: a.y + uy * along + ux * reach * side };
            const rect = rectAt(at.x, at.y, w, h);
            let cost = obstacles.reduce((sum, { rect: other, weight }) => {
              const shared = weight >= 1 ? overlap(rect, other) : 0;
              return shared > 0 ? sum + weight * (10 + (5 * shared) / (w * h)) : sum;
            }, 0);
            // Lejos de las otras etiquetas del mismo circuito: que cada trozo diga cuál es.
            for (const other of placed) cost += Math.max(0, 6 - Math.hypot(other.x - at.x, other.y - at.y) / 20);
            if (best && cost >= best.cost) continue;
            for (const [c, d] of others) if (crosses(rect, c, d)) cost += 1.5;
            cost += Math.max(0, 1 - size / 40);
            if (!best || cost < best.cost) best = { at, cost };
          }
        }
      }
      return best;
    };
    for (let tag = 0; tag < wanted; tag++) {
      let best = tagSpot([0]);
      // Encima del tubo taparía algo: se prueba a los lados.
      if (tag === 0 && best && best.cost >= 8) best = tagSpot([0, -1, 1]);
      // La primera va siempre; las demás, solo donde no molestan.
      if (!best || (tag > 0 && best.cost >= 8)) break;
      placed.push(best.at);
      const rect = rectAt(best.at.x, best.at.y, w, h);
      obstacles.push({ rect, weight: 2 });
      items.push(
        { kind: "rect", x: rect.x0, y: rect.y0, w, h, fill: WHITE, stroke: color, width: 0.5 },
        { kind: "text", x: best.at.x, y: best.at.y + TAG_SIZE * 0.36, text: label, size: TAG_SIZE, font: "bold", color, align: "center" },
      );
    }
  }
  return items;
}

const TAG_SIZE = 5.2;

const grow = (rect: Rect, by: number): Rect => ({ x0: rect.x0 - by, y0: rect.y0 - by, x1: rect.x1 + by, y1: rect.y1 + by });

function boundsOf(points: ReadonlyArray<Spot>): Rect {
  const rect = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const { x, y } of points) {
    rect.x0 = Math.min(rect.x0, x);
    rect.y0 = Math.min(rect.y0, y);
    rect.x1 = Math.max(rect.x1, x);
    rect.y1 = Math.max(rect.y1, y);
  }
  return rect;
}

/** Centro de gravedad del contorno o, si cae fuera (estancia en L), el del trozo más ancho. */
function centreOf(outline: Spot[]): Spot {
  let [area, x, y] = [0, 0, 0];
  outline.forEach((a, index) => {
    const b = outline[(index + 1) % outline.length];
    const cross = a.x * b.y - b.x * a.y;
    area += cross;
    x += (a.x + b.x) * cross;
    y += (a.y + b.y) * cross;
  });
  const centre = area !== 0 ? { x: x / (3 * area), y: y / (3 * area) } : outline[0];
  if (insidePolygon(outline, centre)) return centre;
  const box = boundsOf(outline);
  return { x: (box.x0 + box.x1) / 2, y: (box.y0 + box.y1) / 2 };
}

// ---------------------------------------------------------------------------
// Cotas
// ---------------------------------------------------------------------------

/** Trazo de las puntas de una cota, en puntos. */
const TICK = 2;

function paintDimensions(dimensions: ReadonlyArray<Dimension>, frame: Frame, size: number): { items: PageItem[]; rects: Rect[] } {
  const items: PageItem[] = [];
  const rects: Rect[] = [];
  for (const { a, b, away } of dimensions) {
    const [gapX, gapY] = [away.x * OUTSIDE_GAP, away.y * OUTSIDE_GAP];
    const from = { x: frame.x + a.x * frame.k + gapX, y: frame.y + a.y * frame.k + gapY };
    const to = { x: frame.x + b.x * frame.k + gapX, y: frame.y + b.y * frame.k + gapY };
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    if (length < 6) continue;
    const text = formatNumber(Math.hypot(b.x - a.x, b.y - a.y) / 1000, 2);
    const [ux, uy] = [(to.x - from.x) / length, (to.y - from.y) / length];
    items.push({ kind: "line", x1: from.x, y1: from.y, x2: to.x, y2: to.y, width: 0.35, color: QUIET });
    for (const p of [from, to]) {
      const [tx, ty] = [(ux - uy) * TICK * 0.7, (uy + ux) * TICK * 0.7];
      items.push({ kind: "line", x1: p.x - tx, y1: p.y - ty, x2: p.x + tx, y2: p.y + ty, width: 0.6, color: INK });
    }
    // Por fuera, la línea de referencia que une la cota con el muro.
    if (gapX !== 0 || gapY !== 0) {
      for (const p of [from, to]) items.push({ kind: "line", x1: p.x - gapX * 0.8, y1: p.y - gapY * 0.8, x2: p.x + away.x * 2, y2: p.y + away.y * 2, width: 0.3, color: SOFT_LINE });
    }
    const middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
    const width = textWidth(text, size) + 2;
    if (Math.abs(uy) > 0.985) {
      items.push({ kind: "text", x: middle.x - 1.6, y: middle.y, text, size, color: INK, align: "center", vertical: true });
      rects.push({ x0: middle.x - size - 1.2, y0: Math.min(from.y, to.y), x1: middle.x + 1, y1: Math.max(from.y, to.y) });
    } else if (Math.abs(ux) > 0.985) {
      items.push({ kind: "text", x: middle.x, y: middle.y - 1.6, text, size, color: INK, align: "center" });
      rects.push({ x0: Math.min(from.x, to.x), y0: middle.y - size - 1.2, x1: Math.max(from.x, to.x), y1: middle.y + 1 });
    } else {
      // En una pared inclinada el número va derecho, partiendo la línea.
      const rect = rectAt(middle.x, middle.y, width, size * 1.1);
      items.push({ kind: "rect", x: rect.x0, y: rect.y0, w: width, h: size * 1.1, fill: WHITE }, { kind: "text", x: middle.x, y: middle.y + size * 0.36, text, size, color: INK, align: "center" });
      rects.push(rect);
    }
  }
  return { items, rects };
}

/** Lo que se separan del muro las cotas de fuera, en puntos. */
export const OUTSIDE_GAP = 14;
