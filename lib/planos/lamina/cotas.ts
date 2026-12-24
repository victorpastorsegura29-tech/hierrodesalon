// Cotas de un plano dibujado aquí: lo que mide cada estancia por dentro, de
// pared a pared, y lo que ocupa todo por fuera. Una estancia rectangular lleva
// dos; las demás, una por cada pared.

import { boxOf, type Vec } from "../dibujo/geometria";
import { leavesOf, openingsOn } from "../dibujo/huecos";
import { isRectangle } from "../dibujo/estancias";
import type { DrawnRoom, PlanDrawing } from "../dibujo/modelo";
import { edgesOf, onEdge, outlineOf, type Edge } from "../dibujo/paredes";
import type { Spot } from "./boceto";
import { sketchOrigin, sweepSpots } from "./de-dibujo";

/** Una cota, en milímetros del boceto. */
export interface Dimension {
  a: Spot;
  b: Spot;
  /** Hacia dónde se saca de los muros (las de dentro, a ningún lado). */
  away: Spot;
}

/** Una pared más corta que esto no lleva cota: el número no cabe. */
const MIN_EDGE_M = 0.3;
/** Lo que se separa de la pared la línea de cota: en metros y, como mínimo, en puntos de la hoja. */
const OFFSET_M = 0.2;
const OFFSET_PT = 4;
/** Lo que se separa cuando el número cae entre la línea y la pared. */
const TEXT_SIDE_PT = 9;
/** Veces que se prueba más adentro, para no cruzar el barrido de una puerta. */
const TRIES = 4;

interface Zone {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** Barridos de las puertas que abren hacia una estancia. */
function sweepsIn(drawing: PlanDrawing, room: DrawnRoom): Zone[] {
  const zones: Zone[] = [];
  const own = boxOf(room.vertices);
  for (const edge of edgesOf(room)) {
    for (const { placed } of openingsOn(drawing, edge)) {
      if (!placed) continue;
      for (const leaf of leavesOf(placed)) {
        const box = boxOf([leaf.hinge, ...sweepSpots(leaf)]);
        const centre = { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 };
        if (centre.x > own.minX && centre.x < own.maxX && centre.y > own.minY && centre.y < own.maxY) zones.push(box);
      }
    }
  }
  return zones;
}

/** Cuánto pisa una línea de cota los barridos de las puertas, en metros. */
function hitsOf(zones: ReadonlyArray<Zone>, a: Vec, b: Vec): number {
  const line = boxOf([a, b]);
  return zones.reduce((sum, zone) => {
    const [w, h] = [Math.min(line.maxX, zone.maxX) - Math.max(line.minX, zone.minX), Math.min(line.maxY, zone.maxY) - Math.max(line.minY, zone.minY)];
    return w < 0 || h < 0 ? sum : sum + Math.max(w, h);
  }, 0);
}

/** `true` si el número, que va encima o a la izquierda de la línea, cae del lado de la pared. */
const textTowardsWall = (edge: Edge): boolean => (Math.abs(edge.n.y) >= Math.abs(edge.n.x) ? edge.n.y > 0 : edge.n.x > 0);

/** Línea de cota de una pared, a la distancia que menos estorba. */
function besideEdge(edge: Edge, zones: ReadonlyArray<Zone>, ptPerMeter: number, depth: number): { a: Vec; b: Vec; cost: number } {
  const towards = textTowardsWall(edge);
  const step = Math.max(OFFSET_M, (towards ? TEXT_SIDE_PT : OFFSET_PT) / ptPerMeter);
  let best: { a: Vec; b: Vec; cost: number } | null = null;
  for (let attempt = 1; attempt <= TRIES; attempt++) {
    const inside = Math.min(step * attempt, depth / 2);
    const [a, b] = [onEdge(edge, 0, inside), onEdge(edge, edge.length, inside)];
    // A igualdad, junto a la pared y con el número del lado de la estancia.
    const cost = hitsOf(zones, a, b) + 0.12 * attempt + (towards ? 0.05 : 0);
    if (!best || cost < best.cost) best = { a, b, cost };
  }
  return best!;
}

/** Cotas del dibujo con la escala a la que se va a imprimir (puntos de hoja por metro real). */
export function dimensionsOf(drawing: PlanDrawing, ptPerMeter: number): Dimension[] {
  if (drawing.rooms.length === 0) return [];
  const origin = sketchOrigin(drawing);
  const mm = (p: Vec): Spot => ({ x: (p.x - origin.x) * 1000, y: (p.y - origin.y) * 1000 });
  const none = { x: 0, y: 0 };
  const list: Dimension[] = [];
  for (const room of drawing.rooms) {
    const edges = edgesOf(room);
    const zones = sweepsIn(drawing, room);
    if (isRectangle(room)) {
      // De cada dos paredes iguales, la que deja la línea más limpia.
      for (const pair of [0, 1]) {
        if (edges[pair].length < MIN_EDGE_M) continue;
        const [first, second] = [edges[pair], edges[pair + 2]].map((edge) => besideEdge(edge, zones, ptPerMeter, edges[pair + 1].length));
        const { a, b } = first.cost <= second.cost ? first : second;
        list.push({ a: mm(a), b: mm(b), away: none });
      }
      continue;
    }
    const own = boxOf(room.vertices);
    const depth = Math.min(own.maxX - own.minX, own.maxY - own.minY);
    for (const edge of edges) {
      if (edge.length < MIN_EDGE_M) continue;
      const { a, b } = besideEdge(edge, zones, ptPerMeter, depth);
      list.push({ a: mm(a), b: mm(b), away: none });
    }
  }
  const whole = boxOf(outlineOf(drawing).flatMap((loop) => loop.points));
  const [left, top, right, bottom] = [whole.minX, whole.minY, whole.maxX, whole.maxY];
  list.push({ a: mm({ x: left, y: top }), b: mm({ x: right, y: top }), away: { x: 0, y: -1 } }, { a: mm({ x: left, y: top }), b: mm({ x: left, y: bottom }), away: { x: -1, y: 0 } });
  return list;
}
