// Los mecanismos que pone la herramienta: que cumplan la tabla 2 de la
// ITC-BT-25, que estén en un sitio en el que se puedan poner y que el motor de
// planos los lea en su estancia y en su circuito.

import { describe, expect, it } from "vitest";
import { PANEL_FORBIDDEN_ROOMS } from "@/lib/normativa/itc-bt-25";
import { analyzePlan } from "@/lib/planos/analizar";
import { findLibraryBlock } from "@/lib/planos/bloques";
import { drawingToDxf, isReadable, READABLE_WIDTH_M, roomLabel } from "@/lib/planos/dibujo/a-dxf";
import { clearAuto, placeMissing, replaceAuto, type Extra } from "@/lib/planos/dibujo/colocar";
import { ACCESS_REACH_M, accessDistance, allNeeds, darkAccesses, entranceNeeds } from "@/lib/planos/dibujo/exigencias";
import { distance, insidePolygon } from "@/lib/planos/dibujo/geometria";
import { DRAWING_TEMPLATES, drawingFromTemplate } from "@/lib/planos/dibujo/plantillas";
import { isOpenAir, openingsOn } from "@/lib/planos/dibujo/huecos";
import { ROOM_KINDS, type DrawnRoom, type PlanDrawing } from "@/lib/planos/dibujo/modelo";
import { edgeById, edgesOf, onEdge } from "@/lib/planos/dibujo/paredes";
import { circuitOf, goesHigh, isWallBlock, mountSpans, pointKindOf, spotOf } from "@/lib/planos/dibujo/puntos";
import { normalizeName } from "@/lib/planos/clasificar";
import { differences } from "./comparar";
import { randomDrawing } from "./aleatorio";

const from = Number(process.env.DIBUJOS_DESDE ?? 1);
const until = (short: number): number => (process.env.DIBUJOS_HASTA ? Number(process.env.DIBUJOS_HASTA) : from + short - 1);
const ALL: ReadonlySet<Extra> = new Set<Extra>(["telecom", "heating", "airConditioning", "dryer"]);

/** Accesos de un pasillo sin interruptor aunque tienen pared cerca donde ponerlo. */
const avoidable = (drawing: PlanDrawing, room: DrawnRoom): boolean =>
  darkAccesses(drawing, room).some((access) =>
    edgesOf(room).some((edge) =>
      mountSpans(drawing, edge, true, 0.15).some((span) => {
        for (let at = span.from; at <= span.to; at += 0.05) if (accessDistance(access, onEdge(edge, at)) <= ACCESS_REACH_M) return true;
        return false;
      }),
    ),
  );

/** Una cocina casi sin paredes, un cuarto que es todo puertas o una terraza toda acristalada, en los que no cabe lo que pide la tabla. */
const cramped = (drawing: PlanDrawing, room: DrawnRoom): boolean =>
  edgesOf(room).reduce((sum, edge) => sum + mountSpans(drawing, edge, true, 0.1).reduce((total, span) => total + span.to - span.from, 0), 0) < (room.kind === "kitchen" ? 2.5 : isOpenAir(room) ? 0.2 : 0.7);

/** Hay alguna estancia en la que se pueda poner el cuadro (una casa de solo dormitorios y baños no la tiene). */
const allowsPanel = (drawing: PlanDrawing): boolean => drawing.rooms.some((room) => !isOpenAir(room) && !PANEL_FORBIDDEN_ROOMS.includes(ROOM_KINDS[room.kind].table));

/** Lo que falta para cumplir la tabla pudiendo ponerlo. */
function missing(drawing: PlanDrawing): string[] {
  const list = allNeeds(drawing).flatMap(({ room, needs }) =>
    needs
      .filter((need) => need.placed < need.needed && !cramped(drawing, room) && (room.kind !== "corridor" || need.id !== "switch" || avoidable(drawing, room)))
      .map((need) => `«${room.name}»: ${need.id} ${need.placed} de ${need.needed}`),
  );
  const { panel, panelForbiddenIn, bell } = entranceNeeds(drawing);
  if (panel.placed < panel.needed && allowsPanel(drawing)) list.push("sin cuadro");
  if (panelForbiddenIn) list.push(`cuadro en «${panelForbiddenIn.name}»`);
  if (bell && bell.placed < bell.needed) list.push("sin timbre");
  return list;
}

/** Mecanismos en un sitio imposible. */
function misplaced(drawing: PlanDrawing): string[] {
  const list: string[] = [];
  for (const point of drawing.points) {
    const block = findLibraryBlock(point.block);
    const room = drawing.rooms.find((item) => item.id === point.roomId);
    const spot = spotOf(drawing, point);
    if (!block || !room || !spot) {
      list.push(`${point.block} sin sitio`);
      continue;
    }
    const name = `${block.name} en «${room.name}»`;
    if (!isWallBlock(block)) {
      if (!insidePolygon(room.vertices, spot.position)) list.push(`${name}: fuera de la estancia`);
      continue;
    }
    const edge = edgeById(room, point.edge!);
    if (!edge) {
      list.push(`${name}: sin pared`);
      continue;
    }
    if (point.at! < -1e-6 || point.at! > edge.length + 1e-6) list.push(`${name}: fuera de su pared`);
    const over = openingsOn(drawing, edge).find(({ opening, span }) => (goesHigh(point.block) || opening.kind !== "window") && point.at! > span.from - 0.01 && point.at! < span.to + 0.01);
    // Si la pared de la entrada es toda hueco, el timbre no tiene otro sitio.
    if (over && !(point.outside && mountSpans(drawing, edge, true, 0.1).length === 0)) list.push(`${name}: encima de una ${over.opening.kind}`);
    const twin = drawing.points.find((other) => other.id > point.id && other.roomId === room.id && other.edge === point.edge && !other.outside && !point.outside && Math.abs(other.at! - point.at!) < 0.1);
    if (twin) list.push(`${name}: pegado a ${twin.block}`);
  }
  return list;
}

/** Diferencias entre los mecanismos dibujados y los que lee el motor de planos. */
function misread(drawing: PlanDrawing): string[] {
  const list: string[] = [];
  const analysis = analyzePlan(drawingToDxf(drawing));
  const left = [...analysis.points];
  // Sin cuadro no hay circuitos que comparar.
  const wired = drawing.points.some((point) => pointKindOf(point.block) === "panel");
  for (const point of drawing.points) {
    const block = findLibraryBlock(point.block)!;
    const spot = spotOf(drawing, point)!;
    const room = drawing.rooms.find((item) => item.id === point.roomId)!;
    const meaning = pointKindOf(point.block)!;
    const index = left.findIndex((item) => item.kind === meaning && distance(item.position, { x: spot.position.x, y: -spot.position.y }) < 0.01);
    const name = `${block.name} en «${room.name}»`;
    if (index < 0) {
      list.push(`${name}: no se lee`);
      continue;
    }
    const [found] = left.splice(index, 1);
    if (!isReadable(room)) continue;
    // En un rincón más estrecho que un armario, el lector lo cuenta en la estancia de al lado.
    const narrow = point.edge !== undefined && !insidePolygon(room.vertices, { x: spot.position.x + spot.facing.x * READABLE_WIDTH_M, y: spot.position.y + spot.facing.y * READABLE_WIDTH_M });
    if (!point.outside && !narrow && normalizeName(found.roomName) !== normalizeName(roomLabel(room))) list.push(`${name}: se lee en «${found.roomName}»`);
    const code = analysis.circuits.find((circuit) => circuit.id === found.circuitId)?.code ?? null;
    // El plano reparte en más circuitos si hace falta (C6, C7, C12): se compara la familia.
    const family: Record<string, string> = { C6: "C1", C7: "C2", C12: circuitOf(drawing, point) ?? "" };
    if (wired && meaning !== "panel" && (code === null ? null : (family[code] ?? code)) !== circuitOf(drawing, point)) list.push(`${name}: va al ${code} y es del ${circuitOf(drawing, point)}`);
  }
  if (left.length > 0) list.push(`sobran ${left.map((item) => item.kind).join(", ")}`);
  if (analysis.unknownBlocks.length > 0) list.push(`bloques sin reconocer: ${analysis.unknownBlocks.map((item) => item.name).join(", ")}`);
  return list;
}

/** Los mecanismos sin su nombre interno, que cambia al volver a ponerlos. */
const unnamed = (drawing: PlanDrawing) => drawing.points.map((point) => ({ ...point, id: "" }));

describe("mecanismos automáticos", () => {
  it.each(DRAWING_TEMPLATES.map((template) => [template.name, template] as const))("%s: sale completa y se lee igual", (_, template) => {
    const bare = drawingFromTemplate(template, "x", template.name, new Date("2026-01-01T00:00:00Z"));
    expect(bare.openings).toHaveLength(template.openings.length);
    expect(differences(bare)).toEqual([]);
    for (const extras of [new Set<Extra>(), ALL]) {
      const drawing = placeMissing(bare, { extras });
      expect(missing(drawing)).toEqual([]);
      expect(misplaced(drawing)).toEqual([]);
      expect(misread(drawing)).toEqual([]);
      expect(differences(drawing)).toEqual([]);
      // Con todo puesto no añade nada más, y volver a empezar da lo mismo.
      expect(placeMissing(drawing, { extras })).toEqual(drawing);
      expect(unnamed(replaceAuto(drawing, { extras }))).toEqual(unnamed(drawing));
      expect(clearAuto(drawing).points).toEqual([]);
    }
  });

  it("viviendas al azar", () => {
    const failed: string[] = [];
    for (let seed = from; seed <= until(20); seed++) {
      for (const hard of [false, true]) {
        const drawing = placeMissing(randomDrawing(seed, { hard }), { extras: seed % 2 === 0 ? ALL : undefined });
        const problems = [...missing(drawing), ...misplaced(drawing), ...misread(drawing)];
        if (problems.length > 0) failed.push(`semilla ${seed}${hard ? " difícil" : ""}: ${problems.slice(0, 5).join(" | ")}`);
      }
    }
    expect(failed).toEqual([]);
  }, 600_000);
});
