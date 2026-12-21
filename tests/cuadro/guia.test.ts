// Guía de cableado, plantillas y caja recomendada: lo que ahorra toques en /cuadro.

import { describe, expect, it } from "vitest";
import { addKit, autoWire } from "@/lib/cuadro/cablear";
import { runChecks } from "@/lib/cuadro/comprobar";
import { defaultDesign, isSavable, setupOf, starterWires } from "@/lib/cuadro/diseno";
import { editorReducer, hintText, initialEditor, type EditorAction, type EditorState } from "@/lib/cuadro/editor";
import { nextGuideWire, planGuide } from "@/lib/cuadro/guia";
import { enclosureLine, moduleCount, recommendEnclosure } from "@/lib/cuadro/material";
import { buildPanel } from "@/lib/cuadro/modelo";
import { setupFromDwelling } from "@/lib/cuadro/origen";
import { findTemplate, TEMPLATES } from "@/lib/cuadro/plantillas";
import type { Wire } from "@/lib/cuadro/red";
import { isPowered, settle } from "@/lib/cuadro/simular";

const NOW = 1_800_000_000_000;
const run = (state: EditorState, ...actions: EditorAction[]) => actions.reduce(editorReducer, state);
const panel = buildPanel(setupOf(defaultDesign()), []);
const errors = (wires: readonly Wire[], board = panel) => runChecks(board, wires).filter((check) => check.level === "err");
const allPowered = (wires: readonly Wire[], board = panel) => {
  const { sim } = settle(board, wires, {}, NOW);
  return board.leaves.every((leaf) => isPowered(sim, leaf));
};

describe("guía de cableado", () => {
  it("desde los cables de partida faltan los demás, en el orden en que se cablea", () => {
    const plan = planGuide(panel, starterWires(), []);
    expect(plan.blocked).toBe(0);
    expect(plan.wires).toHaveLength(autoWire(panel, []).length - starterWires().length);
    expect(plan.wires[0]).toEqual({ a: "ID1.Lb", b: "P-C1.Lt", color: "L" });
    const done = [...starterWires(), ...plan.wires];
    expect(errors(done)).toEqual([]);
    expect(allPowered(done)).toBe(true);
  });

  it("con el cuadro entero no falta nada", () => {
    expect(planGuide(panel, autoWire(panel, []), [])).toEqual({ wires: [], blocked: 0 });
    expect(nextGuideWire(panel, autoWire(panel, []), [])).toBeNull();
  });

  it("respeta lo que ya está puesto de otra manera: quien cablea en estrella no repite puentes", () => {
    // C1 y C2 alimentados los dos desde debajo del diferencial, sin puente entre ellos
    const star: Wire[] = [
      ...starterWires(),
      { a: "ID1.Lb", b: "P-C1.Lt", color: "L" },
      { a: "ID1.Nb", b: "P-C1.Nt", color: "N" },
      { a: "ID1.Lb", b: "P-C2.Lt", color: "L" },
      { a: "ID1.Nb", b: "P-C2.Nt", color: "N" },
    ];
    const plan = planGuide(panel, star, []);
    expect(plan.wires.some((wire) => wire.b === "P-C2.Lt" || wire.b === "P-C2.Nt")).toBe(false);
    const done = [...star, ...plan.wires];
    for (const wire of star) expect(done).toContainEqual(wire);
    expect(errors(done)).toEqual([]);
    expect(allPowered(done)).toBe(true);
    // Ninguna borna queda con más de dos cables
    const perTerminal = new Map<string, number>();
    for (const wire of done) for (const id of [wire.a, wire.b]) perTerminal.set(id, (perTerminal.get(id) ?? 0) + 1);
    for (const [id, count] of perTerminal) expect(count, id).toBeLessThanOrEqual(id.startsWith("TB.") ? 1 : 2);
  });

  it("si la borna de la referencia está llena, saca el puente de otra de la misma red", () => {
    // Debajo del diferencial ya hay dos cables de fase: a C1 y a C3
    const busy: Wire[] = [...starterWires(), { a: "ID1.Lb", b: "P-C1.Lt", color: "L" }, { a: "ID1.Lb", b: "P-C3.Lt", color: "L" }];
    const plan = planGuide(panel, busy, []);
    expect(plan.blocked).toBe(0);
    const done = [...busy, ...plan.wires];
    expect(done.filter((wire) => wire.a === "ID1.Lb" || wire.b === "ID1.Lb")).toHaveLength(2);
    expect(errors(done)).toEqual([]);
    expect(allPowered(done)).toBe(true);
  });

  it("completa también los ejemplos con telerruptor y automático de escalera", () => {
    const first = addKit(panel, [], autoWire(panel, []), "esc", 0);
    const second = addKit(first.panel, first.extras, first.wires, "tel", first.seq);
    const plan = planGuide(second.panel, starterWires(), second.extras);
    const done = [...starterWires(), ...plan.wires];
    expect(plan.blocked).toBe(0);
    expect(errors(done, second.panel)).toEqual([]);
  });

  it("«Siguiente cable» primero enseña el cable y a la segunda lo pone", () => {
    let state = initialEditor(defaultDesign(), NOW);
    state = run(state, { type: "nextWire", now: NOW });
    expect(state.design.wires).toHaveLength(5);
    expect(state.guide?.wire).toEqual({ a: "ID1.Lb", b: "P-C1.Lt", color: "L" });
    expect(state.guide?.left).toBe(25);
    const board = buildPanel(setupOf(state.design), state.design.extras);
    expect(hintText(board, state, settle(board, state.design.wires, state.design.states, NOW).sim)).toBe(
      "Siguiente cable: de «ID1, borna L de abajo» a «C1, borna L de arriba», marrón. Pulsa «Poner este cable» o toca tú las dos bornas. Después quedan 24.",
    );
    state = run(state, { type: "nextWire", now: NOW });
    expect(state.design.wires).toHaveLength(6);
    expect(state.guide?.left).toBe(24);
    // Si la persona pone a mano el cable propuesto, la guía pasa al siguiente
    const proposed = state.guide?.wire;
    if (!proposed) throw new Error("sin cable propuesto");
    state = run(state, { type: "terminal", id: proposed.a, now: NOW }, { type: "terminal", id: proposed.b, now: NOW });
    expect(state.guide?.left).toBe(23);
    // Hasta el final
    for (let index = 0; index < 40 && state.guide; index++) state = run(state, { type: "nextWire", now: NOW });
    expect(state.guide).toBeNull();
    expect(state.design.wires).toHaveLength(30);
    expect(state.message).toEqual({ tone: "ok", text: "No falta ningún cable: el cuadro está cableado entero." });
    // Tocar el fondo cierra la guía
    const open = run(initialEditor(defaultDesign(), NOW), { type: "nextWire", now: NOW }, { type: "background" });
    expect(open.guide).toBeNull();
  });

  it("«Completar» pone lo que falta, deja lo de la persona y se deshace de una vez", () => {
    let state = initialEditor(defaultDesign(), NOW);
    state = run(state, { type: "terminal", id: "ID1.Lb", now: NOW }, { type: "terminal", id: "P-C5.Lt", now: NOW });
    const mine = state.design.wires[5];
    state = run(state, { type: "completeWires", now: NOW });
    expect(state.design.wires).toContainEqual(mine);
    expect(state.message?.tone).toBe("ok");
    expect(state.message?.text).toMatch(/^Puestos los \d+ cables que faltaban; los tuyos siguen donde estaban\.$/);
    expect(state.burst).toBe(6);
    const board = buildPanel(setupOf(state.design), state.design.extras);
    expect(errors(state.design.wires, board)).toEqual([]);
    expect(allPowered(state.design.wires, board)).toBe(true);
    expect(run(state, { type: "undo", now: NOW }).design.wires).toHaveLength(6);
    expect(run(state, { type: "completeWires", now: NOW }).message?.text).toBe("No falta ningún cable: el cuadro está cableado entero.");
  });

  it("si un cable de la persona provoca un fallo, «Completar» lo dice", () => {
    let state = initialEditor(defaultDesign(), NOW);
    // Fase de C1 colgada antes del diferencial
    state = run(state, { type: "terminal", id: "IGA.Lb", now: NOW }, { type: "terminal", id: "P-C1.Lt", now: NOW }, { type: "completeWires", now: NOW });
    expect(state.message?.tone).not.toBe("ok");
    expect(state.message?.text).toMatch(/Ha saltado|Quedan? \d+ fallos?/);
  });
});

describe("plantillas", () => {
  it.each(TEMPLATES.map((template) => [template.id, template] as const))("%s: se puede guardar y se cablea sin fallos", (_id, template) => {
    const design = template.build();
    expect(isSavable(design)).toBe(true);
    expect(design.source).toBe(template.kind);
    expect(design.wires).toEqual(starterWires());
    const board = buildPanel(setupOf(design), design.extras);
    const wires = autoWire(board, design.extras);
    expect(errors(wires, board)).toEqual([]);
    expect(allPowered(wires, board)).toBe(true);
  });

  it("cada una da la instalación que dice", () => {
    const setup = (id: string) => {
      const template = findTemplate(id);
      if (!template) throw new Error(id);
      return setupOf(template.build());
    };
    expect(setup("piso").high).toBe(false);
    expect(setup("piso-clima").high).toBe(true);
    expect(setup("piso-clima").circuits.map((circuit) => circuit.name)).toEqual(expect.arrayContaining(["C8", "C9"]));
    expect(setup("unifamiliar").circuits.some((circuit) => circuit.ev)).toBe(true);
    expect(setup("unifamiliar").mainBreakerA).toBe(40);
    expect(setup("estudio").circuits.map((circuit) => circuit.name)).toEqual(["C1", "C2", "C3", "C4", "C5"]);
    expect(setup("local").kind).toBe("premises");
    expect(setup("oficina").circuits).toHaveLength(8);
    expect(new Set(TEMPLATES.map((template) => template.id)).size).toBe(TEMPLATES.length);
  });
});

describe("caja recomendada", () => {
  it("vivienda básica: 9 módulos, 11 con la reserva, caja de 12", () => {
    const advice = recommendEnclosure(panel);
    expect(advice).toEqual({ used: 9, needed: 11, box: { modules: 12, rows: 1, perRow: 12 } });
    expect(enclosureLine(advice)).toBe("1 × Caja de distribución de 12 módulos (1 fila de 12), IP30 e IK07 como mínimo (ITC-BT-17, apdo. 1.2)");
  });

  it("con PIA de dos módulos hace falta la de 24", () => {
    expect(moduleCount(panel, 2)).toBe(14);
    const advice = recommendEnclosure(panel, 2);
    expect(advice.needed).toBe(17);
    expect(advice.box?.modules).toBe(24);
    expect(enclosureLine(advice)).toContain("24 módulos (2 filas de 12)");
  });

  it("una vivienda grande pide una caja mayor y un cuadro enorme, armario", () => {
    const high = buildPanel(setupFromDwelling({ ...defaultDesign().dwelling, areaM2: 180, lightPoints: 34, heating: true, airConditioning: true, dryer: true, ev: true, splitC4: true }), []);
    const advice = recommendEnclosure(high);
    expect(advice.used).toBe(moduleCount(high));
    expect(advice.box?.modules).toBe(36);
    const huge = recommendEnclosure(high, 2);
    expect(huge.box?.modules ?? 0).toBeGreaterThanOrEqual(36);
    const none = { used: 70, needed: 84, box: null };
    expect(enclosureLine(none)).toBe("Caja o armario para 84 módulos o más, en varias filas, IP30 e IK07 como mínimo (ITC-BT-17, apdo. 1.2)");
  });
});
