// Lo que se dibuja a mano tiene que ser exactamente lo que lee el motor de
// planos: las mismas estancias, con su nombre, su tipo y su superficie, y las
// mismas puertas y ventanas. Más dibujos con DIBUJOS_DESDE y DIBUJOS_HASTA.

import { describe, expect, it } from "vitest";
import { analyzePlan, type PlanAnalysis } from "@/lib/planos/analizar";
import type { OpeningKind } from "@/lib/planos/carpinteria";
import { normalizeName } from "@/lib/planos/clasificar";
import { buildPlanScene } from "@/lib/planos/escena";
import { roomAt } from "@/lib/planos/estancias";
import { drawingToDxf, isReadable, roomLabel } from "@/lib/planos/dibujo/a-dxf";
import { innerPoint } from "@/lib/planos/dibujo/geometria";
import { isOpenAir, placedOpenings } from "@/lib/planos/dibujo/huecos";
import { OPENING_KINDS, ROOM_KINDS, type DrawnOpeningKind, type PlanDrawing } from "@/lib/planos/dibujo/modelo";
import { roomArea } from "@/lib/planos/dibujo/estancias";
import { randomDrawing } from "./aleatorio";

const from = Number(process.env.DIBUJOS_DESDE ?? 1);
const until = (short: number): number => (process.env.DIBUJOS_HASTA ? Number(process.env.DIBUJOS_HASTA) : from + short - 1);

/** Diferencias entre lo dibujado y lo que lee el motor (vacío si cuadra). */
export function differences(drawing: PlanDrawing): string[] {
  const problems: string[] = [];
  const analysis = analyzePlan(drawingToDxf(drawing));
  if (analysis.unit !== "m") problems.push(`unidad ${analysis.unit}`);
  // Lo más estrecho que un armario no llega a estancia: se avisa en el dibujo.
  const rooms = drawing.rooms.filter(isReadable);
  if (analysis.rooms.length !== rooms.length) problems.push(`estancias: ${rooms.length} dibujadas y ${analysis.rooms.length} leídas`);
  const seen = new Set<number>();
  for (const room of rooms) {
    const spot = innerPoint(room.vertices);
    const id = roomAt(analysis.floor, { x: spot.x, y: -spot.y }, 0);
    const found = id ? analysis.rooms[id - 1] : undefined;
    if (!found) {
      problems.push(`«${room.name}» no se detecta`);
      continue;
    }
    if (seen.has(id)) problems.push(`«${room.name}» sale unida a otra`);
    seen.add(id);
    const area = roomArea(room);
    if (Math.abs(found.areaM2 - area) > Math.max(0.03, 0.004 * area)) problems.push(`«${room.name}»: ${found.areaM2.toFixed(3)} m² leídos y son ${area.toFixed(3)}`);
    if (normalizeName(found.name) !== normalizeName(roomLabel(room))) problems.push(`«${room.name}» se lee «${found.name}»`);
    if (found.type !== ROOM_KINDS[room.kind].type) problems.push(`«${room.name}» es ${ROOM_KINDS[room.kind].type} y se lee ${found.type}`);
  }
  problems.push(...openingDifferences(drawing, analysis));
  return problems;
}

/** Lo que tiene que levantar el 3D en cada tipo de hueco. */
const IN_3D: Record<DrawnOpeningKind, OpeningKind> = {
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

function openingDifferences(drawing: PlanDrawing, analysis: PlanAnalysis): string[] {
  const problems: string[] = [];
  const left = [...buildPlanScene(analysis).openings];
  const placed = placedOpenings(drawing);
  if (placed.length !== drawing.openings.length) problems.push(`${drawing.openings.length - placed.length} huecos sin muro`);
  for (const { opening, room, other, inner, outer } of placed) {
    // Los de una estancia que el lector no cuenta pueden salir de otra manera o no salir.
    const doubtful = !isReadable(room) || (other !== null && !isReadable(other));
    const middle = { x: (inner.a.x + inner.b.x + outer.a.x + outer.b.x) / 4, y: -(inner.a.y + inner.b.y + outer.a.y + outer.b.y) / 4 };
    const index = left.findIndex((item) => Math.hypot((item.a.x + item.b.x) / 2 - middle.x, (item.a.y + item.b.y) / 2 - middle.y) < 0.03);
    const name = `${OPENING_KINDS[opening.kind].name.toLowerCase()} de ${opening.width} m en «${room.name}»`;
    if (index < 0) {
      if (!doubtful) problems.push(`falta la ${name}`);
      continue;
    }
    const [found] = left.splice(index, 1);
    if (doubtful) continue;
    // Una corredera o un paso que dan fuera se levantan como una puerta acristalada.
    const outside = other === null || isOpenAir(other) !== isOpenAir(room);
    const expected = outside && IN_3D[opening.kind] === "passage" ? "balcony" : IN_3D[opening.kind];
    if (found.kind !== expected) problems.push(`${name}: sale como ${found.kind}`);
    if (Math.abs(found.widthM - opening.width) > 0.01) problems.push(`${name}: sale de ${found.widthM.toFixed(3)} m`);
    if (found.leaves.length !== (OPENING_KINDS[opening.kind].leaf ?? 0)) problems.push(`${name}: ${found.leaves.length} hojas`);
  }
  if (left.length > 0) problems.push(`sobran ${left.length} huecos (${left.map((item) => `${item.kind} ${item.widthM.toFixed(2)}`).join(", ")})`);
  return problems;
}

describe("del dibujo al motor de planos", () => {
  it("viviendas al azar", () => {
    const failed: string[] = [];
    for (let seed = from; seed <= until(20); seed++) {
      const problems = differences(randomDrawing(seed));
      if (problems.length > 0) failed.push(`semilla ${seed}: ${problems.slice(0, 5).join(" | ")}`);
    }
    expect(failed).toEqual([]);
  }, 600_000);

  it("viviendas con esquinas quitadas y pilares", () => {
    const failed: string[] = [];
    for (let seed = from; seed <= until(20); seed++) {
      const problems = differences(randomDrawing(seed, { hard: true }));
      if (problems.length > 0) failed.push(`semilla ${seed}: ${problems.slice(0, 5).join(" | ")}`);
    }
    expect(failed).toEqual([]);
  }, 600_000);
});
