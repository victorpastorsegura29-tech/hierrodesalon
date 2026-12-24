// Guardar y leer los dibujos, y deshacer y rehacer.

import { describe, expect, it } from "vitest";
import { placeMissing } from "@/lib/planos/dibujo/colocar";
import { renameRoom } from "@/lib/planos/dibujo/estancias";
import { parseDrawing, parseDrawings, withDrawing, withoutDrawing } from "@/lib/planos/dibujo/guardar";
import { commit, MAX_STEPS, redo, settle, startHistory, undo } from "@/lib/planos/dibujo/historia";
import type { PlanDrawing } from "@/lib/planos/dibujo/modelo";
import { DRAWING_TEMPLATES, drawingFromTemplate } from "@/lib/planos/dibujo/plantillas";
import { randomDrawing } from "./aleatorio";

const now = new Date("2026-01-01T00:00:00Z");
const piso = (id = "x"): PlanDrawing => placeMissing(drawingFromTemplate(DRAWING_TEMPLATES[2], id, "Piso", now));

describe("guardar dibujos", () => {
  it("lo que se guarda es lo que se lee", () => {
    const drawings = [piso("a"), ...[1, 2, 3, 4, 5].map((seed) => placeMissing(randomDrawing(seed, { hard: true })))];
    const read = parseDrawings(JSON.stringify(drawings));
    for (const drawing of drawings) expect(read.find((item) => item.id === drawing.id)).toEqual(drawing);
  });

  it("si algo está mal se quita solo eso", () => {
    const drawing = piso();
    const broken = JSON.parse(JSON.stringify(drawing));
    broken.points[0].block = "BLOQUE_QUE_NO_EXISTE";
    broken.points[1].roomId = "r999";
    broken.points[1].edge = "v999";
    broken.openings[0].width = "ancha";
    broken.underlay = { imageId: 3 };
    broken.seq = 1;
    const read = parseDrawing(broken)!;
    expect(read.rooms).toEqual(drawing.rooms);
    expect(read.points).toEqual(drawing.points.slice(2));
    expect(read.openings).toEqual(drawing.openings.slice(1));
    expect(read.underlay).toBeUndefined();
    // La cuenta no puede repetir nombres que ya están puestos.
    expect(read.seq).toBeGreaterThanOrEqual(drawing.seq);
    expect(parseDrawing({ ...broken, version: 9 })).toBeNull();
    expect(parseDrawings("esto no es JSON")).toEqual([]);
    expect(parseDrawings(null)).toEqual([]);
  });

  it("una estancia ilegible se lleva sus puertas y sus mecanismos", () => {
    const drawing = piso();
    const broken = JSON.parse(JSON.stringify(drawing));
    const gone = broken.rooms[0].id;
    broken.rooms[0].vertices = [];
    const read = parseDrawing(broken)!;
    expect(read.rooms).toHaveLength(drawing.rooms.length - 1);
    expect(read.openings.some((item) => item.roomId === gone)).toBe(false);
    expect(read.points.some((item) => item.roomId === gone)).toBe(false);
  });

  it("la lista lleva el más reciente primero y no repite", () => {
    const [a, b] = [piso("a"), { ...piso("b"), updatedAt: "2026-02-01T00:00:00.000Z" }];
    expect(parseDrawings(JSON.stringify([a, b])).map((item) => item.id)).toEqual(["b", "a"]);
    const next = withDrawing([b, a], { ...a, name: "Otro" });
    expect(next.map((item) => [item.id, item.name])).toEqual([["a", "Otro"], ["b", "Piso"]]);
    expect(withoutDrawing(next, "a").map((item) => item.id)).toEqual(["b"]);
  });
});

describe("deshacer y rehacer", () => {
  const named = (drawing: PlanDrawing, name: string): PlanDrawing => renameRoom(drawing, drawing.rooms[0].id, name);

  it("va y vuelve, y lo que se teclea seguido es un solo paso", () => {
    const start = piso();
    let history = startHistory(start);
    history = commit(history, named(history.present, "S"), "nombre");
    history = commit(history, named(history.present, "Sa"), "nombre");
    history = commit(history, named(history.present, "Sala"), "nombre");
    expect(history.past).toHaveLength(1);
    history = commit(settle(history), named(history.present, "Sala 2"), "nombre");
    expect(history.past).toHaveLength(2);
    history = undo(history);
    expect(history.present.rooms[0].name).toBe("Sala");
    history = undo(history);
    expect(history.present).toBe(start);
    expect(undo(history)).toBe(history);
    history = redo(redo(history));
    expect(history.present.rooms[0].name).toBe("Sala 2");
    expect(redo(history)).toBe(history);
    // Un cambio nuevo después de deshacer olvida lo que se podía rehacer.
    history = commit(undo(history), named(history.present, "Otra"));
    expect(history.future).toEqual([]);
  });

  it("no guarda pasos vacíos ni más de la cuenta", () => {
    const start = piso();
    let history = startHistory(start);
    expect(commit(history, start)).toBe(history);
    for (let i = 0; i < MAX_STEPS + 20; i++) history = commit(history, named(history.present, `Sala ${i}`));
    expect(history.past).toHaveLength(MAX_STEPS);
  });
});
