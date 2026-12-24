// Boceto de un plano dibujado aquí: muros macizos, huecos cortados, puertas con
// su barrido y los mecanismos con el circuito que les toca.

import { findLibraryBlock } from "../bloques";
import { openingLines } from "../dibujo/a-dxf";
import { roomArea } from "../dibujo/estancias";
import { boxOf, type Vec } from "../dibujo/geometria";
import { leavesOf, placedOpenings, type Leaf } from "../dibujo/huecos";
import { ROOM_KINDS, type PlanDrawing } from "../dibujo/modelo";
import { outlineOf } from "../dibujo/paredes";
import { circuitOf, spotOf } from "../dibujo/puntos";
import { degreesOf, PLAN_SKETCH_VERSION, type Path, type PlanSketch } from "./boceto";

/** Trozos con los que se dibuja el barrido de una puerta. */
const SWEEP_STEPS = 10;

/** Arco de la hoja, del cierre a la punta. */
export function sweepSpots({ hinge, latch, tip, radius }: Leaf): Vec[] {
  const from = Math.atan2(latch.y - hinge.y, latch.x - hinge.x);
  const to = Math.atan2(tip.y - hinge.y, tip.x - hinge.x);
  // De los dos arcos entre esos ángulos, el de un cuarto de vuelta.
  const turn = Math.atan2(Math.sin(to - from), Math.cos(to - from));
  return Array.from({ length: SWEEP_STEPS + 1 }, (_, step) => {
    const angle = from + (turn * step) / SWEEP_STEPS;
    return { x: hinge.x + radius * Math.cos(angle), y: hinge.y + radius * Math.sin(angle) };
  });
}

/** Esquina de arriba a la izquierda del boceto, en metros del dibujo. */
export function sketchOrigin(drawing: PlanDrawing): Vec {
  const box = boxOf(outlineOf(drawing).flatMap((loop) => loop.points));
  return { x: box.minX, y: box.minY };
}

/** El dibujo como boceto, o `null` si aún no hay estancias. */
export function sketchOfDrawing(drawing: PlanDrawing): PlanSketch | null {
  const loops = outlineOf(drawing);
  if (drawing.rooms.length === 0 || loops.length === 0) return null;
  const box = boxOf(loops.flatMap((loop) => loop.points));
  const mm = (p: Vec): [number, number] => [Math.round((p.x - box.minX) * 1000), Math.round((p.y - box.minY) * 1000)];
  const path = (points: ReadonlyArray<Vec>): Path => points.flatMap(mm);

  const placed = placedOpenings(drawing);
  const openings: Path[] = [];
  for (const item of placed) {
    const { inner, outer } = item;
    openings.push(path([inner.a, outer.a]), path([inner.b, outer.b]), ...openingLines(item).map(({ a, b }) => path([a, b])));
    for (const leaf of leavesOf(item)) openings.push(path([leaf.hinge, leaf.tip]), path(sweepSpots(leaf)));
  }
  return {
    version: PLAN_SKETCH_VERSION,
    floor: "",
    width: Math.max(1, Math.round((box.maxX - box.minX) * 1000)),
    height: Math.max(1, Math.round((box.maxY - box.minY) * 1000)),
    solid: {
      outline: loops.filter((loop) => !loop.hole).map((loop) => path(loop.points)),
      holes: loops.filter((loop) => loop.hole).map((loop) => path(loop.points)),
      gaps: placed.map(({ inner, outer }) => path([inner.a, inner.b, outer.b, outer.a])),
    },
    walls: [],
    openings,
    rooms: drawing.rooms.map((room) => ({
      name: room.name.trim() || ROOM_KINDS[room.kind].name,
      areaM2: Math.round(roomArea(room) * 100) / 100,
      open: ROOM_KINDS[room.kind].open === true,
      outline: path(room.vertices),
    })),
    points: drawing.points.flatMap((point) => {
      const spot = spotOf(drawing, point);
      const block = findLibraryBlock(point.block);
      if (!spot || !block) return [];
      const [x, y] = mm(spot.position);
      return [{ block: block.name, x, y, facing: degreesOf(spot.facing), circuit: circuitOf(drawing, point) ?? "" }];
    }),
    circuits: [],
    routeLevel: null,
  };
}
