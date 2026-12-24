// Del plano dibujado al DXF.
//
// El mismo archivo sirve para dos cosas: es el que lee el motor de planos (3D,
// circuitos, metros, memoria...), igual que si lo hubiera hecho un delineante,
// y el que se descarga para abrirlo en un CAD. Los muros van a doble línea con
// sus jambas; las puertas, con su hoja y su arco; los mecanismos, con los
// bloques de la biblioteca, que el lector reconoce por su nombre.

import type { Point2 } from "../dxf";
import { dxfBytes, writeDxf, type DrawItem, type Drawing } from "../escribir-dxf";
import { findLibraryBlock, type LibraryBlock } from "../bloques";
import { DECLARED_OPENING_LAYERS, DRAWN_PLAN_LAYER, type DeclaredOpeningKind } from "../huecos-declarados";
import { OPEN_AIR_NAME } from "../carpinteria";
import { classifyRoomLabel, normalizeName } from "../clasificar";
import { areaOf, cross, distance, dot, EPS, innerPoint, inscribedSquare, place, scale, sub, subtractSpans, type Line, type Span, type Vec } from "./geometria";
import { leavesOf, placedOpenings, type PlacedOpening } from "./huecos";
import { ROOM_KINDS, type DrawnOpeningKind, type DrawnRoom, type PlanDrawing } from "./modelo";
import { edgesOf, outlineOf } from "./paredes";
import { spotOf } from "./puntos";

export const DXF_LAYERS = {
  walls: "MUROS",
  doors: "PUERTAS",
  windows: "VENTANAS",
  texts: "TEXTOS",
  electrical: "ELECTRICIDAD",
  telecom: "TELECOMUNICACIONES",
} as const;

/** Rótulo que entiende el lector: el nombre puesto a mano, con el del tipo delante si no lo dice. */
export function roomLabel(room: DrawnRoom): string {
  const name = room.name.trim();
  const spec = ROOM_KINDS[room.kind];
  /** Se lee como lo que es, y una terraza además como sitio al aire libre. */
  const says = (label: string): boolean => classifyRoomLabel(label) === spec.type && (!spec.open || OPEN_AIR_NAME.test(normalizeName(label)));
  if (name === "") return spec.name.toUpperCase();
  if (says(name)) return name.toUpperCase();
  const full = `${spec.name} ${name}`;
  return (says(full) ? full : spec.name).toUpperCase();
}

/** Lo menos que tiene que medir una estancia para que el lector la cuente como tal: de ancho y de superficie. */
export const READABLE_WIDTH_M = 0.76;
export const READABLE_AREA_M2 = 1.02;

/** `false` si es tan estrecha o tan pequeña que el lector la toma por el grueso de un muro. */
export const isReadable = (room: DrawnRoom): boolean => areaOf(room.vertices) >= READABLE_AREA_M2 && inscribedSquare(room.vertices) >= READABLE_WIDTH_M;

/** Líneas de los muros: las caras de dentro y de fuera, cortadas en los huecos, y las jambas. */
export function wallLines(drawing: PlanDrawing, placed: ReadonlyArray<PlacedOpening> = placedOpenings(drawing)): Line[] {
  const faces: Line[] = [];
  for (const room of drawing.rooms) for (const edge of edgesOf(room)) faces.push({ a: edge.a, b: edge.b });
  for (const loop of outlineOf(drawing)) loop.points.forEach((a, index) => faces.push({ a, b: loop.points[(index + 1) % loop.points.length] }));
  const cuts = placed.flatMap((item) => [item.inner, item.outer]);
  const lines: Line[] = [];
  for (const face of faces) {
    const size = distance(face.a, face.b);
    if (size < EPS) continue;
    const u = scale(sub(face.b, face.a), 1 / size);
    const taken: Span[] = [];
    for (const cut of cuts) {
      // El corte va por encima de esta cara: las dos puntas caen en su línea.
      if (Math.abs(cross(u, sub(cut.a, face.a))) > 0.002 || Math.abs(cross(u, sub(cut.b, face.a))) > 0.002) continue;
      const ends = [dot(sub(cut.a, face.a), u), dot(sub(cut.b, face.a), u)].sort((a, b) => a - b);
      if (ends[1] > EPS && ends[0] < size - EPS) taken.push({ from: ends[0], to: ends[1] });
    }
    for (const span of subtractSpans({ from: 0, to: size }, taken)) lines.push({ a: place(face.a, u, span.from), b: place(face.a, u, span.to) });
  }
  for (const { inner, outer } of placed) lines.push({ a: inner.a, b: outer.a }, { a: inner.b, b: outer.b });
  return lines;
}

/** Qué hueco es cada uno para el motor de planos. */
const DECLARED: Record<DrawnOpeningKind, DeclaredOpeningKind> = {
  door: "door",
  entrance: "door",
  double: "door",
  sliding: "passage",
  passage: "passage",
  open: "open",
  window: "window",
  balcony: "balcony",
  garage: "garage",
};

/** Líneas con las que se dibuja lo que hay en el hueco (cristales, corredera), sin contar las hojas. */
export function openingLines(placed: PlacedOpening): Line[] {
  const { opening, inner, outer } = placed;
  const across = (share: number): Line => ({
    a: { x: inner.a.x + (outer.a.x - inner.a.x) * share, y: inner.a.y + (outer.a.y - inner.a.y) * share },
    b: { x: inner.b.x + (outer.b.x - inner.b.x) * share, y: inner.b.y + (outer.b.y - inner.b.y) * share },
  });
  switch (opening.kind) {
    case "window":
    case "balcony":
      return [inner, across(0.5), outer];
    case "sliding":
    case "garage":
      return [across(0.5)];
    default:
      return [];
  }
}

const flip = (p: Vec): Point2 => ({ x: p.x, y: Object.is(-p.y, -0) ? 0 : -p.y });

/**
 * El plano dibujado como dibujo de CAD, en metros. Con `declare`, añade las
 * capas en las que se le dice al motor de planos qué hueco es cada uno, para
 * que no tenga que averiguarlo; en el archivo para un CAD no van.
 */
export function drawingToCad(drawing: PlanDrawing, declare: boolean): Drawing {
  const placed = placedOpenings(drawing);
  const items: DrawItem[] = [];
  const line = (layer: string, { a, b }: Line) => items.push({ type: "line", layer, a: flip(a), b: flip(b) });
  for (const wall of wallLines(drawing, placed)) line(DXF_LAYERS.walls, wall);
  for (const item of placed) {
    const layer = item.opening.kind === "window" || item.opening.kind === "balcony" ? DXF_LAYERS.windows : DXF_LAYERS.doors;
    for (const glass of openingLines(item)) line(layer, glass);
    if (declare) for (const face of [item.inner, item.outer]) line(DECLARED_OPENING_LAYERS[DECLARED[item.opening.kind]], face);
    for (const leaf of leavesOf(item)) {
      line(DXF_LAYERS.doors, { a: leaf.hinge, b: leaf.tip });
      items.push({ type: "arc", layer: DXF_LAYERS.doors, center: flip(leaf.hinge), radius: leaf.radius, ...sweepOf(leaf.hinge, leaf.latch, leaf.tip) });
    }
  }
  for (const room of drawing.rooms) {
    // Sin rótulo, lo que no llega a estancia no le presta su nombre a la de al lado.
    if (declare && !isReadable(room)) continue;
    items.push({ type: "text", layer: DXF_LAYERS.texts, position: flip(innerPoint(room.vertices)), height: 0.15, text: roomLabel(room), centered: true });
  }
  if (declare && drawing.rooms.length > 0) items.push({ type: "point", layer: DRAWN_PLAN_LAYER, position: flip(innerPoint(drawing.rooms[0].vertices)) });

  const used = new Map<string, LibraryBlock>();
  for (const point of drawing.points) {
    const block = findLibraryBlock(point.block);
    const spot = spotOf(drawing, point);
    if (!block || !spot) continue;
    used.set(block.name, block);
    items.push({
      type: "insert",
      layer: "telecom" in block.meaning ? DXF_LAYERS.telecom : DXF_LAYERS.electrical,
      name: block.name,
      position: flip(spot.position),
      // El eje Y del bloque mira hacia dentro de la estancia.
      rotationDeg: rotationOf(spot.facing),
      ...(point.circuit ? { attributes: { CIRCUITO: point.circuit } } : {}),
    });
  }
  return {
    insUnits: 6,
    layers: [...Object.values(DXF_LAYERS), ...(declare ? [DRAWN_PLAN_LAYER, ...Object.values(DECLARED_OPENING_LAYERS)] : [])].map((name) => ({ name })),
    blocks: [...used.values()].map((block) => ({ name: block.name, base: { x: 0, y: 0 }, items: block.items })),
    items,
  };
}

/** Giro de un bloque, en grados y con la Y hacia arriba, para que su eje Y mire hacia `facing` (con la Y hacia abajo). */
export function rotationOf(facing: Vec): number {
  const degrees = (Math.atan2(-facing.y, facing.x) * 180) / Math.PI - 90;
  const turned = ((degrees % 360) + 360) % 360;
  return Math.abs(turned - 360) < 1e-6 ? 0 : turned;
}

/** Ángulos del arco que barre la hoja, con la Y hacia arriba y en el sentido en que los escribe un DXF (antihorario). */
function sweepOf(centre: Vec, latch: Vec, tip: Vec): { startDeg: number; endDeg: number } {
  const angle = (p: Vec): number => ((Math.atan2(-(p.y - centre.y), p.x - centre.x) * 180) / Math.PI + 360) % 360;
  const [from, to] = [angle(latch), angle(tip)];
  // De los dos arcos entre esos ángulos, el de un cuarto de vuelta.
  return (to - from + 360) % 360 <= 180 ? { startDeg: from, endDeg: to } : { startDeg: to, endDeg: from };
}

/** Texto del DXF para el motor de planos. */
export const drawingToDxf = (drawing: PlanDrawing): string => writeDxf(drawingToCad(drawing, true), "\n");

/** Archivo para abrir en un CAD: R12, que lo leen todos. */
export const drawingToDxfFile = (drawing: PlanDrawing): Uint8Array<ArrayBuffer> => dxfBytes(writeDxf(drawingToCad(drawing, false), "\r\n", { r12: true }));
