// Puertas y ventanas automáticas y el repaso del dibujo.

import { describe, expect, it } from "vitest";
import { checkDrawing } from "@/lib/planos/dibujo/comprobar";
import { addRoom, moveRoom, rectangleOutline } from "@/lib/planos/dibujo/estancias";
import { freeSpans, openingsOn, placedOpenings, removeOpening } from "@/lib/planos/dibujo/huecos";
import { newDrawing, type DrawnRoomKind, type PlanDrawing } from "@/lib/planos/dibujo/modelo";
import { edgesOf } from "@/lib/planos/dibujo/paredes";
import { DRAWING_TEMPLATES, drawingFromTemplate } from "@/lib/planos/dibujo/plantillas";
import { hasEntrance, placeDoors, placeWindows, unreachable } from "@/lib/planos/dibujo/puertas";
import { randomDrawing } from "./aleatorio";
import { differences } from "./comparar";

const now = new Date("2026-01-01T00:00:00Z");
const rooms = (list: ReadonlyArray<readonly [DrawnRoomKind, number, number, number, number]>): PlanDrawing =>
  list.reduce((drawing, [kind, x, y, w, h]) => addRoom(drawing, kind, rectangleOutline(x, y, w, h)).drawing, newDrawing("x", "Prueba", now));
const without = (drawing: PlanDrawing): PlanDrawing => ({ ...drawing, openings: [] });
const nameOf = (drawing: PlanDrawing, id: string): string => drawing.rooms.find((room) => room.id === id)?.name ?? "";

/** Con qué estancia se comunica cada una. */
const links = (drawing: PlanDrawing): string[] =>
  placedOpenings(drawing)
    .filter(({ other }) => other)
    .map(({ opening, room, other }) => `${opening.kind}: ${nameOf(drawing, room.id)} – ${nameOf(drawing, other!.id)}`)
    .sort();

describe("puertas automáticas", () => {
  it("une cada estancia con el pasillo, deja la entrada en el recibidor y saca la terraza del salón", () => {
    const piso = DRAWING_TEMPLATES.find((template) => template.id === "piso-3")!;
    const drawing = placeDoors(without(drawingFromTemplate(piso, "x", "Piso", now)));
    expect(unreachable(drawing)).toEqual([]);
    expect(hasEntrance(drawing)).toBe(true);
    expect(placedOpenings(drawing).filter(({ opening }) => opening.kind === "entrance").map(({ room, other }) => [room.name, other])).toEqual([["Recibidor", null]]);
    const pairs = links(drawing);
    for (const name of ["Dormitorio 1", "Dormitorio 2", "Dormitorio 3", "Baño 2"]) expect(pairs).toContain(`door: ${name} – Pasillo`);
    expect(pairs).toContain("balcony: Terraza – Salón");
    expect(pairs.filter((pair) => pair.startsWith("open"))).toHaveLength(1);
    expect(differences(drawing)).toEqual([]);
  });

  it("el lavadero va por la cocina aunque toque el pasillo", () => {
    const drawing = placeDoors(rooms([["corridor", 0, 0, 5, 1.2], ["kitchen", 0, 1.3, 3, 3], ["laundry", 3.1, 1.3, 1.5, 3]]));
    expect(links(drawing)).toContain("door: Lavadero – Cocina");
    expect(links(drawing)).not.toContain("door: Lavadero – Pasillo");
  });

  it("no toca las puertas que ya hay ni pone de más", () => {
    for (const template of DRAWING_TEMPLATES) {
      const drawing = drawingFromTemplate(template, "x", template.name, now);
      expect(placeDoors(drawing)).toEqual(drawing);
    }
    const drawing = placeDoors(without(drawingFromTemplate(DRAWING_TEMPLATES[2], "x", "Piso", now)));
    expect(placeDoors(drawing)).toEqual(drawing);
  });

  it("viviendas al azar sin puertas: se llega a todas las que tienen un tabique en común, y el motor las lee", () => {
    for (let seed = 1; seed <= 25; seed++) {
      const drawing = placeWindows(placeDoors(without(randomDrawing(seed, { hard: seed % 2 === 0 }))));
      for (const room of unreachable(drawing)) {
        // Solo se queda sin puerta la que no toca a ninguna otra por una pared de más de 60 cm.
        const widest = Math.max(0, ...edgesOf(room).flatMap((edge) => freeSpans(drawing, edge, "passage").filter((span) => span.backing.other).map((span) => span.to - span.from)));
        expect(widest, `semilla ${seed}, ${room.name}`).toBeLessThan(0.7);
      }
      expect(differences(drawing), `semilla ${seed}`).toEqual([]);
    }
  }, 60_000);

  it("pone ventana a las estancias que dan a la calle y a ninguna que ya la tenga", () => {
    const drawing = placeWindows(rooms([["living", 0, 0, 4, 4], ["bathroom", 4.1, 0, 2, 2], ["storage", 4.1, 2.1, 2, 1.9]]));
    const windows = placedOpenings(drawing).filter(({ opening }) => opening.kind === "window");
    expect(windows.map(({ room }) => room.name).sort()).toEqual(["Baño", "Salón"]);
    expect(placeWindows(drawing)).toEqual(drawing);
  });
});

describe("repaso del dibujo", () => {
  const ids = (drawing: PlanDrawing): string[] => checkDrawing(drawing).map((issue) => issue.id);

  it("una plantilla no tiene nada que arreglar", () => {
    for (const template of DRAWING_TEMPLATES) expect(checkDrawing(drawingFromTemplate(template, "x", template.name, now))).toEqual([]);
  });

  it("avisa si dos estancias se pisan, con lo que se pisan", () => {
    const issues = checkDrawing(rooms([["living", 0, 0, 4, 4], ["bedroom", 3.88, 0, 3, 3]]));
    expect(issues.find((issue) => issue.id === "overlap")).toMatchObject({ tone: "bad", message: "«Salón» y «Dormitorio 1» se pisan 12 cm. Separa una de las dos." });
  });

  it("avisa si no queda sitio para el tabique", () => {
    expect(ids(rooms([["living", 0, 0, 4, 4], ["bedroom", 4, 0, 3, 3]]))).toContain("noWall");
    expect(ids(rooms([["living", 0, 0, 4, 4], ["bedroom", 4.07, 0, 3, 3]]))).not.toContain("noWall");
  });

  it("avisa de la estancia sin puerta, de la que falta la entrada y de la que es demasiado estrecha", () => {
    const drawing = rooms([["living", 0, 0, 4, 4], ["storage", 4.1, 0, 0.6, 2]]);
    expect(ids(drawing)).toEqual(["tiny", "noEntrance", "noDoor"]);
    expect(ids(placeDoors(drawing))).toEqual(["tiny"]);
  });

  it("avisa de un hueco sin dibujar entre estancias", () => {
    const ring = rooms([["living", 0, 0, 6, 2], ["kitchen", 0, 4.2, 6, 2], ["corridor", 0, 2.1, 2, 2], ["bedroom", 4, 2.1, 2, 2]]);
    const gap = checkDrawing(ring).find((issue) => issue.id === "gap");
    expect(gap?.message).toBe("Queda un hueco de 2,5 m² sin dibujar entre las estancias. ¿Falta una o es un patio?");
    expect(gap?.at?.x).toBeCloseTo(3, 1);
  });

  it("avisa de la puerta que se queda sin muro al mover la estancia de al lado", () => {
    const drawing = placeDoors(rooms([["living", 0, 0, 4, 4], ["bedroom", 4.1, 0, 3, 3]]));
    const door = placedOpenings(drawing).find(({ other }) => other)!;
    const moved = moveRoom(drawing, "r6", { x: 0, y: 1.5 });
    const lost = checkDrawing(moved).find((issue) => issue.id === "lostOpening");
    // La puerta va en la pared del dormitorio y ahora pisa la esquina del salón: o se avisa o sigue teniendo muro.
    if (lost) expect(lost.opening).toBe(door.opening.id);
    else expect(placedOpenings(moved)).toHaveLength(drawing.openings.length);
    expect(ids(removeOpening(moved, door.opening.id))).toContain("noDoor");
    expect(edgesOf(drawing.rooms[0]).flatMap((edge) => openingsOn(drawing, edge)).length).toBeGreaterThan(0);
  });
});
