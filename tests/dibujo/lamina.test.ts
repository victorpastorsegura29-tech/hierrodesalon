// Láminas en papel y DXF de un plano: que lo impreso sea el plano. Se miran las
// cuentas (escala, cotas, símbolos, metros) y que nada se salga de la hoja, con
// pisos tipo, planos de ejemplo y viviendas al azar.

import { describe, expect, it } from "vitest";
import type { DocPage, PageItem } from "@/lib/documentos/pagina";
import { textWidth } from "@/lib/documentos/texto";
import { analyzePlan } from "@/lib/planos/analizar";
import { drawingToDxf, drawingToDxfFile } from "@/lib/planos/dibujo/a-dxf";
import { placeMissing } from "@/lib/planos/dibujo/colocar";
import { insidePolygon } from "@/lib/planos/dibujo/geometria";
import type { PlanDrawing } from "@/lib/planos/dibujo/modelo";
import { DRAWING_TEMPLATES, drawingFromTemplate } from "@/lib/planos/dibujo/plantillas";
import { spotOf } from "@/lib/planos/dibujo/puntos";
import { placeDoors, placeWindows } from "@/lib/planos/dibujo/puertas";
import { decodeDxfBytes } from "@/lib/planos/dxf";
import { EXAMPLE_PLANS, exampleDxf } from "@/lib/planos/ejemplos";
import { aciOf, circuitLayer, measuredCad, measuredDxfFile } from "@/lib/planos/lamina/a-dxf";
import { chain, countNumbers, planSketchSchema, slim, spotsOf, type PlanSketch, type Stroke } from "@/lib/planos/lamina/boceto";
import { dimensionsOf } from "@/lib/planos/lamina/cotas";
import { sketchOfDrawing, sketchOrigin } from "@/lib/planos/lamina/de-dibujo";
import { sketchOfAnalysis } from "@/lib/planos/lamina/de-medicion";
import { buildPlanSheets, fitSheet, legendOf, pointsPerMillimeter, titleBlockItems, type SheetSpec } from "@/lib/planos/lamina/hoja";
import { spreadAlong } from "@/lib/planos/lamina/pintar";
import { between, randomDrawing, randomFrom } from "./aleatorio";

const NOW = new Date("2026-12-24T10:00:00Z");
const info = { site: "C/ Mayor, 12", holder: "Ana Pérez", author: "Instalaciones Ejemplo, S. L.", date: "2026-12-24" };
const spec = (extra: Partial<SheetSpec> = {}): SheetSpec => ({ paper: "A4", scale: "auto", kinds: ["distribucion", "instalacion"], info, ...extra });

const furnished = (drawing: PlanDrawing): PlanDrawing => placeMissing(placeWindows(placeDoors(drawing)), { extras: new Set(["telecom", "airConditioning"] as const) });
const flats = DRAWING_TEMPLATES.map((template) => placeMissing(drawingFromTemplate(template, template.id, template.name, NOW), { extras: new Set(["telecom"] as const) }));

/** Lo que ocupa una pieza de la hoja. */
function extentOf(item: PageItem): { x0: number; y0: number; x1: number; y1: number } {
  switch (item.kind) {
    case "text": {
      const width = textWidth(item.text, item.size, item.font);
      if (item.vertical) {
        const from = item.align === "center" ? item.y + width / 2 : item.align === "right" ? item.y + width : item.y;
        return { x0: item.x - item.size * 0.8, y0: from - width, x1: item.x + item.size * 0.2, y1: from };
      }
      const from = item.align === "center" ? item.x - width / 2 : item.align === "right" ? item.x - width : item.x;
      return { x0: from, y0: item.y - item.size * 0.8, x1: from + width, y1: item.y + item.size * 0.2 };
    }
    case "line":
      return { x0: Math.min(item.x1, item.x2), y0: Math.min(item.y1, item.y2), x1: Math.max(item.x1, item.x2), y1: Math.max(item.y1, item.y2) };
    case "rect":
    case "image":
      return { x0: item.x, y0: item.y, x1: item.x + item.w, y1: item.y + item.h };
    case "circle":
      return { x0: item.cx - item.r, y0: item.cy - item.r, x1: item.cx + item.r, y1: item.cy + item.r };
    case "polyline": {
      const spots = spotsOf([...item.points]);
      return { x0: Math.min(...spots.map((p) => p.x)), y0: Math.min(...spots.map((p) => p.y)), x1: Math.max(...spots.map((p) => p.x)), y1: Math.max(...spots.map((p) => p.y)) };
    }
  }
}

/** Piezas que se salen del marco de la hoja o que llevan un número que no lo es. */
const outside = (page: DocPage): PageItem[] =>
  page.items.filter((item) => {
    const { x0, y0, x1, y1 } = extentOf(item);
    return !(x0 >= 27.4 && y0 >= 27.4 && x1 <= page.width - 27.4 && y1 <= page.height - 27.4);
  });

const lengthOf = (sketch: PlanSketch, circuit: number): number =>
  sketch.circuits[circuit].runs.reduce((sum, run) => {
    const spots = spotsOf(run);
    return sum + spots.slice(1).reduce((total, p, index) => total + Math.hypot(p.x - spots[index].x, p.y - spots[index].y), 0);
  }, 0) / 1000;

describe("líneas del boceto", () => {
  it("enlaza los tramos sin perder ni un metro", () => {
    const random = randomFrom(5);
    for (let round = 0; round < 60; round++) {
      // Una escalera al azar troceada, con los trozos barajados y alguno repetido.
      const strokes: Stroke[] = [];
      let at = { x: 0, y: 0 };
      let total = 0;
      for (let step = 0; step < 12; step++) {
        const [dx, dy] = step % 2 === 0 ? [Math.round(between(random, 200, 3000)), 0] : [0, Math.round(between(random, 200, 3000))];
        const middle = { x: at.x + Math.round(dx / 2), y: at.y + Math.round(dy / 2) };
        const end = { x: at.x + dx, y: at.y + dy };
        strokes.push({ a: at, b: middle }, random() < 0.5 ? { a: end, b: middle } : { a: middle, b: end });
        total += dx + dy;
        at = end;
      }
      const shuffled = [...strokes, strokes[3]].map((stroke) => ({ stroke, order: random() })).sort((a, b) => a.order - b.order);
      const lines = chain(shuffled.map((item) => item.stroke));
      expect(lines).toHaveLength(1);
      expect(lines[0]).toHaveLength(13 * 2);
      const spots = spotsOf(lines[0]);
      expect(spots.slice(1).reduce((sum, p, index) => sum + Math.hypot(p.x - spots[index].x, p.y - spots[index].y), 0)).toBeCloseTo(total, 6);
    }
  });

  it("cierra los lazos y respeta los cruces", () => {
    const square: Stroke[] = [
      { a: { x: 0, y: 0 }, b: { x: 1000, y: 0 } },
      { a: { x: 1000, y: 0 }, b: { x: 1000, y: 1000 } },
      { a: { x: 1000, y: 1000 }, b: { x: 0, y: 1000 } },
      { a: { x: 0, y: 1000 }, b: { x: 0, y: 0 } },
    ];
    expect(chain(square)).toHaveLength(1);
    // Con un muro que sale de una esquina, el lazo se corta ahí.
    const lines = chain([...square, { a: { x: 1000, y: 0 }, b: { x: 2000, y: 0 } }]);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.flat().length).toBeLessThan(16);
  });

  it("un plano con demasiado detalle se aligera por lo más menudo", () => {
    const base = sketchOfDrawing(flats[3])!;
    const crumbs = Array.from({ length: 2000 }, (_, index) => [index, 0, index + 3, 0]);
    const heavy: PlanSketch = { ...base, solid: null, walls: [...crumbs, [0, 0, 9000, 0]], openings: [] };
    const light = slim(heavy, 2000);
    expect(countNumbers(light)).toBeLessThanOrEqual(2000);
    expect(light.walls).toContainEqual([0, 0, 9000, 0]);
    expect(slim(base)).toBe(base);
  });
});

describe("símbolos de una misma pared", () => {
  it("se separan lo justo, sin cambiar de orden ni salirse de la pared", () => {
    const random = randomFrom(11);
    for (let round = 0; round < 300; round++) {
      const count = 2 + Math.floor(random() * 7);
      const list = Array.from({ length: count }, () => ({ at: between(random, 0, 100), half: between(random, 2, 5) }));
      const needed = list.reduce((sum, item) => sum + 2 * item.half, 0);
      const moved = spreadAlong(list, { from: -2, to: 102 });
      const order = list.map((_, index) => index).sort((a, b) => list[a].at - list[b].at);
      order.slice(1).forEach((index, i) => {
        const before = order[i];
        expect(moved[index] - moved[before]).toBeGreaterThanOrEqual(list[index].half + list[before].half - 1e-6);
      });
      if (needed <= 104) {
        expect(moved[order[0]] - list[order[0]].half).toBeGreaterThanOrEqual(-2 - 1e-6);
        expect(moved[order[count - 1]] + list[order[count - 1]].half).toBeLessThanOrEqual(102 + 1e-6);
      }
    }
    // Los que ya caben no se tocan.
    expect(spreadAlong([{ at: 10, half: 3 }, { at: 30, half: 3 }], { from: 0, to: 50 })).toEqual([10, 30]);
  });
});

describe("láminas en papel", () => {
  it("a la escala que dicen, con sus cotas y con todo dentro de la hoja", () => {
    for (const drawing of flats) {
      const sketch = sketchOfDrawing(drawing)!;
      for (const paper of ["A4", "A3"] as const) {
        const { scale, fits } = fitSheet(sketch, paper, "auto");
        expect(fits).toBe(true);
        const file = buildPlanSheets([{ sketch, dimensions: (pt) => dimensionsOf(drawing, pt) }], spec({ paper }));
        expect(file.pages).toHaveLength(2);
        for (const page of file.pages) expect(outside(page)).toEqual([]);
        // El contorno impreso mide lo que tiene que medir a esa escala.
        const walls = file.pages[0].items.find((item) => item.kind === "polyline" && item.closed && item.fill);
        const { x0, x1 } = extentOf(walls!);
        expect((x1 - x0) / (72 / 25.4)).toBeCloseTo(sketch.width / scale, 1);
        // Y la cota de fuera dice esa misma medida.
        const texts = file.pages[0].items.flatMap((item) => (item.kind === "text" ? [item.text] : []));
        expect(texts).toContain((sketch.width / 1000).toLocaleString("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
        expect(texts.join(" ")).toContain(`1:${scale} (${paper})`);
      }
    }
  });

  it("la leyenda cuenta todos los mecanismos y los metros son los de la medición", () => {
    for (const drawing of flats) {
      const analysis = analyzePlan(drawingToDxf(drawing));
      const sketch = sketchOfAnalysis(analysis, { drawing })!;
      expect(legendOf(sketch).reduce((sum, row) => sum + row.count, 0)).toBe(drawing.points.length);
      expect(planSketchSchema.parse(JSON.parse(JSON.stringify(sketch)))).toEqual(sketch);
      expect(sketch.circuits.map((circuit) => circuit.id)).toEqual(analysis.circuits.map((circuit) => circuit.id));
      sketch.circuits.forEach((circuit, index) => {
        // El trazado dibujado mide lo mismo que los metros en horizontal del circuito.
        expect(Math.abs(lengthOf(sketch, index) - analysis.circuits[index].horizontalM)).toBeLessThan(0.05 + analysis.circuits[index].horizontalM * 0.005);
        expect(circuit.conduitM).toBeCloseTo(analysis.circuits[index].conduitOrderM, 1);
      });
      const pages = buildPlanSheets([{ sketch }], spec({ kinds: ["instalacion"] })).pages;
      for (const page of pages) expect(outside(page)).toEqual([]);
      const texts = pages.flatMap((page) => page.items.flatMap((item) => (item.kind === "text" ? [item.text] : [])));
      for (const circuit of sketch.circuits) expect(texts.filter((text) => text === circuit.id).length).toBeGreaterThanOrEqual(2);
    }
  });

  it("los planos ajenos también salen, con sus estancias y sus símbolos", () => {
    for (const plan of EXAMPLE_PLANS) {
      const analysis = analyzePlan(exampleDxf(plan));
      const sketch = sketchOfAnalysis(analysis)!;
      expect(sketch.solid).toBeNull();
      expect(sketch.rooms).toHaveLength(analysis.rooms.length);
      expect(sketch.points.length).toBe(analysis.points.filter((point) => point.kind !== "ignored").length);
      for (const room of sketch.rooms) {
        const outline = spotsOf(room.outline);
        const area = Math.abs(outline.reduce((sum, p, index) => sum + p.x * outline[(index + 1) % outline.length].y - outline[(index + 1) % outline.length].x * p.y, 0)) / 2 / 1e6;
        expect(Math.abs(area - room.areaM2)).toBeLessThan(0.25 + room.areaM2 * 0.05);
      }
      for (const page of buildPlanSheets([{ sketch }], spec({ kinds: ["instalacion"] })).pages) expect(outside(page)).toEqual([]);
    }
  });

  it("una escala que no cabe se avisa y una vivienda alta se pone en vertical", () => {
    const sketch = sketchOfDrawing(flats[3])!;
    expect(fitSheet(sketch, "A4", 20).fits).toBe(false);
    expect(fitSheet(sketch, "A4", 200)).toEqual({ landscape: true, scale: 200, fits: true });
    const tall: PlanSketch = { ...sketch, width: 5000, height: 16000 };
    expect(fitSheet(tall, "A4", "auto").landscape).toBe(false);
  });

  const from = Number(process.env.DIBUJOS_DESDE ?? 1);
  const to = Number(process.env.DIBUJOS_HASTA ?? 14);
  it("viviendas al azar: nada fuera de la hoja y cada nombre dentro de su estancia", () => {
    for (let seed = from; seed <= to; seed++) {
      for (const hard of [false, true]) {
        const drawing = furnished(randomDrawing(seed, { hard }));
        const sketch = sketchOfDrawing(drawing)!;
        for (const paper of ["A4", "A3"] as const) {
          const file = buildPlanSheets([{ sketch, dimensions: (pt) => dimensionsOf(drawing, pt) }], spec({ paper }));
          const name = `semilla ${seed}${hard ? "h" : ""} en ${paper}`;
          for (const page of file.pages) expect(outside(page), name).toEqual([]);
          const { scale, landscape } = fitSheet(sketch, paper, "auto");
          expect(file.pages[0].width > file.pages[0].height, name).toBe(landscape);
          // Superficies impresas: cada una, dentro del contorno de su estancia.
          const page = file.pages[0];
          const k = pointsPerMillimeter(scale);
          const wall = extentOf(page.items.find((item) => item.kind === "polyline" && item.closed && item.fill)!);
          const minX = Math.min(...sketch.solid!.outline[0].filter((_, index) => index % 2 === 0));
          const minY = Math.min(...sketch.solid!.outline[0].filter((_, index) => index % 2 === 1));
          const [left, top] = [wall.x0 - minX * k, wall.y0 - minY * k];
          for (const item of page.items) {
            if (item.kind !== "text" || item.align !== "center" || !item.text.endsWith(" m²")) continue;
            const inside = sketch.rooms.some((room) => insidePolygon(spotsOf(room.outline), { x: (item.x - left) / k, y: (item.y - 2 - top) / k }));
            expect(inside, `${name}: ${item.text}`).toBe(true);
          }
        }
      }
    }
  }, 60_000);
});

describe("trazado sobre un plano girado", () => {
  it("vuelve a la postura del dibujo", () => {
    // El piso de dos dormitorios, girado 17° antes de medirlo.
    const angle = (17 * Math.PI) / 180;
    const straight = flats[2];
    const drawing: PlanDrawing = {
      ...straight,
      rooms: straight.rooms.map((room) => ({ ...room, vertices: room.vertices.map((vertex) => ({ ...vertex, x: vertex.x * Math.cos(angle) - vertex.y * Math.sin(angle), y: vertex.x * Math.sin(angle) + vertex.y * Math.cos(angle) })) })),
      points: straight.points.map((point) => (point.x === undefined || point.y === undefined ? point : { ...point, x: point.x * Math.cos(angle) - point.y * Math.sin(angle), y: point.x * Math.sin(angle) + point.y * Math.cos(angle) })),
    };
    const analysis = analyzePlan(drawingToDxf(drawing));
    expect(Math.abs(analysis.alignment.angleDeg)).toBeGreaterThan(1);
    const sketch = sketchOfAnalysis(analysis, { drawing })!;
    const alone = sketchOfDrawing(drawing)!;
    const origin = sketchOrigin(drawing);
    // Cada mecanismo cae donde está en el dibujo y mira al mismo sitio.
    const shift = { x: sketch.solid!.outline[0][0] - alone.solid!.outline[0][0], y: sketch.solid!.outline[0][1] - alone.solid!.outline[0][1] };
    for (const point of drawing.points) {
      const spot = spotOf(drawing, point)!;
      const [x, y] = [(spot.position.x - origin.x) * 1000 + shift.x, (spot.position.y - origin.y) * 1000 + shift.y];
      const near = sketch.points.filter((item) => item.block === point.block && Math.hypot(item.x - x, item.y - y) < 12);
      expect(near.length, `${point.block} en ${Math.round(x)}, ${Math.round(y)}`).toBeGreaterThan(0);
      const facing = (Math.atan2(spot.facing.y, spot.facing.x) * 180) / Math.PI;
      if (point.edge !== undefined) expect(near.some((item) => Math.abs(Math.sin(((item.facing - facing) * Math.PI) / 360)) < 0.02)).toBe(true);
    }
  });
});

describe("DXF del plano medido", () => {
  it("se vuelve a leer igual: mismas estancias, mismos puntos y un color por circuito", () => {
    for (const drawing of flats) {
      const analysis = analyzePlan(drawingToDxf(drawing));
      const again = analyzePlan(decodeDxfBytes(measuredDxfFile([{ analysis }], drawing)));
      // Igual que el dibujo sin circuitos: lo que se añade no cambia los muros ni los rótulos.
      const plain = analyzePlan(decodeDxfBytes(drawingToDxfFile(drawing)));
      expect(again.rooms.map((room) => [room.name, room.areaM2])).toEqual(plain.rooms.map((room) => [room.name, room.areaM2]));
      expect(again.points).toHaveLength(analysis.points.length);
      expect(again.unknownBlocks).toEqual([]);
      const cad = measuredCad([{ analysis }], drawing);
      for (const circuit of analysis.circuits) {
        const layer = circuitLayer(circuit.id);
        expect(cad.layers.find((item) => item.name === layer)?.color).toBeGreaterThan(9);
        const drawn = cad.items.reduce((sum, item) => (item.type === "line" && item.layer === layer ? sum + Math.hypot(item.b.x - item.a.x, item.b.y - item.a.y) : sum), 0);
        expect(drawn).toBeCloseTo(circuit.segments.reduce((sum, { a, b }) => sum + Math.hypot(b.x - a.x, b.y - a.y), 0), 6);
      }
    }
  });

  it("un plano ajeno sale con sus muros en su sitio", () => {
    const analysis = analyzePlan(exampleDxf(EXAMPLE_PLANS[0]));
    const again = analyzePlan(decodeDxfBytes(measuredDxfFile([{ analysis }])));
    expect(again.rooms.map((room) => room.name.toLowerCase()).sort()).toEqual(analysis.rooms.map((room) => room.name.toLowerCase()).sort());
    expect(again.points).toHaveLength(analysis.points.length);
  });

  it("nombres de capa y colores que admite cualquier CAD", () => {
    expect(circuitLayer("C7 (2)")).toBe("CIRCUITO_C7_2");
    expect(circuitLayer("Oficina de administración y gerencia · AE12")).toMatch(/^CIRCUITO_[A-Z0-9_]{1,22}$/);
    expect(circuitLayer("Oficina de administración y gerencia · AE12")).toContain("AE12");
    expect(aciOf("#ff0000")).toBe(10);
    expect(aciOf("#0000ff")).toBe(170);
    expect(aciOf("#00ff00")).toBe(90);
  });
});

describe("el cajetín", () => {
  const TITLE = "Instalación eléctrica y de telecomunicaciones. Vivienda 1ºC";
  const LONG = { ...info, site: "Avenida de la Constitución de 1812, número 124, escalera derecha, planta 3.ª, puerta B, 30800 Lorca (Murcia)", holder: "Comunidad de propietarios del edificio Mirador de la Sierra de Almenara" };

  it.each([
    ["A4 apaisado", 842, 595],
    ["A4 de pie", 595, 842],
    ["A3 apaisado", 1191, 842],
  ])("en %s lleva el título entero y cada renglón queda en su casilla", (_, width, height) => {
    for (const data of [info, LONG]) {
      const items = titleBlockItems(width, height, { info: data, title: TITLE, scale: "1:50 (A4)", sheet: "1 de 2" });
      const texts = items.filter((item) => item.kind === "text");
      expect(texts.map((item) => item.text).join(" ")).toContain(TITLE);
      const rules = items.filter((item) => item.kind === "line" && item.y1 === item.y2).map((item) => (item.kind === "line" ? item.y1 : 0));
      for (const item of texts) {
        const { y0, y1 } = extentOf(item);
        expect(y1, item.text).toBeLessThanOrEqual(height - 28);
        expect(rules.some((y) => y > y0 + 0.5 && y < y1 - 0.5), `«${item.text}» pisa una raya`).toBe(false);
        expect(texts.some((other) => other !== item && other.x === item.x && extentOf(other).y0 < y1 - 1.5 && extentOf(other).y1 > y0 + 1.5), `«${item.text}» pisa otro renglón`).toBe(false);
      }
    }
  });
});
