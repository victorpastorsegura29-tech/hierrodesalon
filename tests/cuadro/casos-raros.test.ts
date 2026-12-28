// Errores de cableado que antes pasaban por buenos, ejemplos a medias y
// cuadros grandes que no cabían en el papel.

import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { addKit, autoWire } from "@/lib/cuadro/cablear";
import { runChecks, sortChecks } from "@/lib/cuadro/comprobar";
import { defaultDesign, parseDesign, setupOf, withPlan, type CuadroDesign } from "@/lib/cuadro/diseno";
import { editorReducer, initialEditor, type EditorAction, type EditorState } from "@/lib/cuadro/editor";
import { budgetLines } from "@/lib/cuadro/entrega";
import { materialLines } from "@/lib/cuadro/material";
import { buildPanel, type Panel } from "@/lib/cuadro/modelo";
import { setupFromDwelling, setupFromPremises, type PlanSnapshot } from "@/lib/cuadro/origen";
import { cuadroPdf } from "@/lib/cuadro/pdf";
import type { Wire } from "@/lib/cuadro/red";
import { settle } from "@/lib/cuadro/simular";
import { hex, pdfDrawing } from "../marca/leer-pdf";

const NOW = 1_800_000_000_000;
const basic = buildPanel(setupOf(defaultDesign()), []);
const wired = autoWire(basic, []);

/** Cambia el cable que va de `a` a `b` por otro (o lo quita). */
const swap = (wires: readonly Wire[], a: string, b: string, ...instead: Wire[]): Wire[] => {
  const rest = wires.filter((wire) => !((wire.a === a && wire.b === b) || (wire.a === b && wire.b === a)));
  expect(rest).toHaveLength(wires.length - 1);
  return [...rest, ...instead];
};
const checkOf = (panel: Panel, wires: readonly Wire[], start: string) => runChecks(panel, wires).find((check) => check.title.startsWith(start));
const run = (state: EditorState, ...actions: EditorAction[]) => actions.reduce(editorReducer, state);
const editorWith = (wires: Wire[], design: CuadroDesign = defaultDesign()) => initialEditor({ ...design, wires }, NOW);

describe("un circuito colgado de la salida de otro", () => {
  it("es un fallo aunque tenga su propio PIA", () => {
    const feed = wired.find((wire) => wire.b === "P-C2.Lt")!;
    const chained = swap(wired, feed.a, feed.b, { a: "P-C1.Lb", b: "P-C2.Lt", color: "L" });
    const check = checkOf(basic, chained, "C2 ·");
    expect(check?.level).toBe("err");
    expect(check?.text).toContain("ambién por el PIA de C1");
    expect(checkOf(basic, chained, "C1 ·")?.level).toBe("ok");
  });
});

describe("recarga de coche", () => {
  const panel = buildPanel(setupFromDwelling({ ...defaultDesign().dwelling, ev: true }), []);
  it("dice que falta la protección contra sobretensiones, y la lleva a la lista y al presupuesto", () => {
    expect(checkOf(panel, autoWire(panel, []), "C13 ·")?.text).toContain("sobretensiones temporales y transitorias");
    expect(materialLines(panel).join("\n")).toContain("ITC-BT-52, apdo. 6.4");
    expect(budgetLines(panel, 1, { "base-surge": 90 }).find((line) => line.catalogId === "base-surge")).toMatchObject({ quantity: 1, price: 90 });
  });
  it("sin recarga no se añade nada", () => {
    expect(materialLines(basic).join("\n")).not.toContain("sobretensiones");
    expect(budgetLines(basic, 1, {}).some((line) => line.catalogId === "base-surge")).toBe(false);
  });
});

describe("PDF de un cuadro grande", () => {
  const pdfOf = async (count: number) => {
    const circuits = Array.from({ length: count }, (_, index) => ({ id: `L${index + 1}`, use: "Tomas", breakerA: 16, sectionMm2: 2.5 }));
    const panel = buildPanel(setupFromPremises({ mainBreakerA: 63, rcdRatingA: null, circuits }), []);
    const wires = autoWire(panel, []);
    return cuadroPdf({ name: "Nave", panel, wires, checks: sortChecks(runChecks(panel, wires)), breakerModules: 1, date: new Date("2026-12-21T12:00:00") });
  };
  /** Alto al que se escribe cada texto, en puntos desde el pie de la hoja. */
  const heightsOf = (drawing: string, text: string) => [...drawing.matchAll(new RegExp(`1 0 0 1 [\\d.-]+ ([\\d.-]+) Tm\\s*<${hex(text)}> Tj`, "g"))].map((match) => Number(match[1]));

  it("el esquema trae todos los circuitos, sin pisar el pie de la hoja", async () => {
    for (const count of [34, 35, 40]) {
      const drawing = pdfDrawing(await pdfOf(count));
      for (let index = 1; index <= count; index++) {
        const heights = heightsOf(drawing, `L${index}`);
        // Una vez en el esquema y otra en la tabla
        expect(heights, `L${index} de ${count}`).toHaveLength(2);
        for (const height of heights) expect(height, `L${index} de ${count}`).toBeGreaterThan(48);
      }
    }
  }, 60_000);

  it("la primera hoja no se queda solo con el título", async () => {
    for (const count of [14, 18, 24]) {
      const bytes = await pdfOf(count);
      const drawing = pdfDrawing(bytes);
      // La llegada se dibuja debajo del título, no en lo alto de otra hoja
      const [height] = heightsOf(drawing, "Llegada · 230 V");
      expect(height, `${count} circuitos`).toBeLessThan(720);
      expect((await PDFDocument.load(bytes)).getPageCount()).toBeLessThanOrEqual(3);
    }
  }, 60_000);
});

describe("fase a tierra antes del diferencial", () => {
  it("avisa de que en la realidad puede no saltar nada", () => {
    const state = editorWith([...wired, { a: "IGA.Lb", b: "TB.C1", color: "L" }]);
    expect(state.message?.text).toContain("puede que no salte nada");
    expect(state.message?.text).toContain("partes metálicas");
  });
  it("en la llegada no promete que salten los fusibles", () => {
    const state = editorWith([...wired, { a: "S.L", b: "TB.C1", color: "L" }]);
    expect(state.message?.text).toContain("antes de cualquier protección");
    expect(state.message?.text).toContain("Puede que tampoco salten los fusibles");
  });
  it("después del diferencial, salta el diferencial y se dice igual que antes", () => {
    const state = editorWith([...wired, { a: "P-C1.Lb", b: "TB.C1", color: "L" }]);
    expect(state.message?.text).toMatch(/^Fase unida a tierra: ha saltado ID1\./);
  });
});

describe("neutro unido a tierra", () => {
  const text = (terminal: string) => checkOf(basic, [...wired, { a: terminal, b: "TB.C1", color: "N" }], "Neutro unido a tierra")?.text;
  it("solo dice que salta el diferencial si la unión está por debajo de él", () => {
    expect(text("IGA.Nb")).toContain("no salta");
    expect(settle(basic, [...wired, { a: "IGA.Nb", b: "TB.C1", color: "N" }], {}, NOW).events).toEqual([]);
    expect(text("P-C1.Nb")).toContain("hace saltar ID1");
    expect(settle(basic, [...wired, { a: "P-C1.Nb", b: "TB.C1", color: "N" }], {}, NOW).events[0]?.device.id).toBe("ID1");
  });
});

describe("botón de prueba", () => {
  const press = (wires: Wire[]) => run(editorWith(wires), { type: "test", id: "ID1", now: NOW });
  const upL: Wire = { a: "IGA.Lb", b: "ID1.Lt", color: "L" };
  const upN: Wire = { a: "IGA.Nb", b: "ID1.Nt", color: "N" };
  it("sin neutro no salta", () => {
    const state = press([{ a: "S.L", b: "IGA.Lt", color: "L" }, { a: "S.N", b: "IGA.Nt", color: "N" }, upL]);
    expect(state.message?.text).toContain("no el neutro");
    expect(state.design.states.ID1?.on).not.toBe(false);
  });
  it("con la fase y el neutro cambiados sí salta", () => {
    const state = press([{ a: "S.L", b: "IGA.Lt", color: "L" }, { a: "S.N", b: "IGA.Nt", color: "N" }, { ...upL, b: "ID1.Nt" }, { ...upN, b: "ID1.Lt" }]);
    expect(state.message?.text).toContain("ID1 ha saltado");
  });
});

describe("PIA añadido para un punto de luz", () => {
  const kit = addKit(basic, [], wired, "esc", 0);
  const withRating = (ratingA: number) => {
    const extras = kit.extras.map((item) => (item.kind === "pia" ? { ...item, ratingA } : item));
    const panel = buildPanel(basic.setup, extras);
    return runChecks(panel, kit.wires).find((check) => panel.leaves.some((leaf) => leaf.field && check.title.startsWith(`${leaf.name} ·`)));
  };
  it("el del ejemplo está bien", () => expect(withRating(10)?.level).toBe("ok"));
  it("uno de 40 A no protege el cable de la luz y pasa del IGA de 25 A", () => {
    const check = withRating(40);
    expect(check?.level).toBe("err");
    expect(check?.text).toContain("no protege el cable");
    expect(check?.text).toContain("más que el IGA de 25 A");
  });
});

describe("sección del plano", () => {
  const plan = (sectionMm2: number): PlanSnapshot => ({
    createdAt: "2026-12-21T10:00:00.000Z",
    unitName: "Vivienda A",
    dwelling: true,
    areaM2: 90,
    gradeName: "Básica",
    high: false,
    mainBreakerA: 25,
    rcdCount: 1,
    circuits: [{ code: "C2", name: "Tomas", baseCode: "C2", lighting: false, breakerA: 16, sectionMm2, conduitMm: 20 }],
  });
  const checkPlan = (design: CuadroDesign) => {
    const panel = buildPanel(setupOf(design), []);
    return checkOf(panel, autoWire(panel, []), "C2 ·");
  };
  it("avisa si a mano se pone menos cable del que calculó el plano, también tras medir otra vez", () => {
    const measured = withPlan(defaultDesign(), plan(4));
    expect(checkPlan(measured)?.level).toBe("ok");
    const thin = { ...measured, overrides: { ...measured.overrides, plan: { C2: { sectionMm2: 2.5 } } } };
    expect(checkPlan(thin)?.level).toBe("warn");
    expect(checkPlan(thin)?.text).toContain("el plano calculó 4 mm²");
    const again = withPlan({ ...measured, overrides: { ...measured.overrides, plan: { C2: { sectionMm2: 4 } } } }, plan(6));
    expect(checkPlan(again)?.text).toContain("el plano calculó 6 mm²");
    // Lo guardado no lleva nada nuevo: se vuelve a abrir igual
    expect(parseDesign(JSON.stringify(thin))).toEqual(thin);
  });
});

describe("«Cablear todo» con un ejemplo al que le falta una pieza", () => {
  it("conserva los cables que tenía y no dice que está entero", () => {
    let state = run(editorWith(wired), { type: "addKit", kind: "esc", now: NOW });
    const pushes = state.design.extras.filter((item) => item.kind === "push");
    state = run(state, { type: "removeExtra", id: pushes[1].id, now: NOW });
    const before = state.design.wires.length;
    const again = run(state, { type: "autoWire", now: NOW });
    expect(again.design.wires).toHaveLength(before);
    expect(again.message?.text).toContain("menos «Escalera con automático»");
    expect(again.message?.text).not.toContain("cableado entero");
    // La luz sigue encendiendo al pulsar el que queda
    const lamp = again.design.extras.find((item) => item.kind === "lamp")!;
    const pressed = run(again, { type: "press", id: pushes[0].id, pressed: true, now: NOW }, { type: "press", id: pushes[0].id, pressed: false, now: NOW });
    expect(pressed.message?.text).toContain("Encendido");
    expect(runChecks(buildPanel(setupOf(again.design), again.design.extras), again.design.wires).filter((check) => check.level === "err")).toEqual([]);
    expect(lamp).toBeDefined();
  });
});
