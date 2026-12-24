// Ventanas dibujadas encima de un muro que sigue entero: el modelo 3D tiene que
// abrirlas donde están, con su ancho y con el grueso de su muro, y no inventar
// ninguna. En los planos al azar se sabe dónde va cada una; los demás son las
// formas de dibujarlas que se ven en planos de verdad.

import { describe, expect, it } from "vitest";
import { analyzePlan, type PlanAnalysis } from "@/lib/planos/analizar";
import { openAirRooms, type Opening } from "@/lib/planos/carpinteria";
import { analyzeBuilding } from "@/lib/planos/edificio";
import { EXAMPLE_BUILDINGS, exampleBuildingDxf } from "@/lib/planos/ejemplo-edificio";
import { EXAMPLE_PLANS, exampleDxf } from "@/lib/planos/ejemplos";
import { buildPlanScene, cellIndexAt, roomIdAt } from "@/lib/planos/escena";
import { writeDxf, type DrawItem } from "@/lib/planos/escribir-dxf";
import { generatePlan, type OpeningSpec, type PlanSpec } from "@/lib/planos/generador";
import { openDrawnWindows } from "@/lib/planos/ventanas";
import { randomPlanSpec } from "./aleatorio";

const isGlazed = (opening: Opening): boolean => opening.kind === "window" || opening.kind === "balcony";
const middleOf = (opening: Opening) => ({ x: (opening.a.x + opening.b.x) / 2, y: (opening.a.y + opening.b.y) / 2 });

/** Centro de un hueco del plano generado, en metros del dibujo. */
function centreOf(spec: PlanSpec, item: OpeningSpec) {
  const along = item.start + item.width / 2;
  const line = item.vertical ? spec.xs[item.line] : spec.ys[item.line];
  return { x: (item.vertical ? line : along) + spec.origin.x, y: (item.vertical ? along : line) + spec.origin.y };
}

const near = (opening: Opening, spot: { x: number; y: number }, reach: number): boolean => Math.hypot(middleOf(opening).x - spot.x, middleOf(opening).y - spot.y) <= reach;

/** Semillas de los planos al azar: con VENTANAS_DESDE y VENTANAS_HASTA se pueden probar muchas más. */
const FROM = Number(process.env.VENTANAS_DESDE ?? 1);
const TO = Number(process.env.VENTANAS_HASTA ?? 45);

describe("ventanas dibujadas sin cortar el muro", () => {
  for (const [name, hard] of [
    ["normales", false],
    ["difíciles", true],
  ] as const) {
    it(`planos al azar ${name}: cada una sale en su sitio y no hay ninguna de más`, () => {
      let found = 0;
      for (let seed = FROM; seed <= TO; seed++) {
        const spec = randomPlanSpec(seed, { hard });
        const analysis = analyzePlan(writeDxf(generatePlan(spec).drawing));
        const { openings } = buildPlanScene(analysis);
        const glazed = openings.filter(isGlazed);
        for (const window of spec.windows.filter((item) => item.symbol === "lines")) {
          const spot = centreOf(spec, window);
          // Una raya encima de otra, en la misma capa y sin grueso de muro, no se distingue de una repetida.
          if (spec.wallM === 0 && spec.naming.layers.wall === spec.naming.layers.window) continue;
          // Si a ninguno de los dos lados hay una estancia reconocida, no hay nada que alumbrar.
          const beside = [-1, 1].some((side) => roomIdAt(analysis.floor, spot.x + (window.vertical ? side * (spec.wallM / 2 + 0.12) : 0), spot.y + (window.vertical ? 0 : side * (spec.wallM / 2 + 0.12))) > 0);
          if (!beside) continue;
          const match = glazed.filter((opening) => near(opening, spot, 0.02));
          expect(match, `semilla ${seed}: ventana en ${spot.x.toFixed(2)}, ${spot.y.toFixed(2)}`).toHaveLength(1);
          expect(match[0].widthM).toBeCloseTo(window.width, 2);
          expect(match[0].thicknessM).toBeCloseTo(spec.wallM, 2);
          expect(match[0].facade).toBe(true);
          found++;
        }
        // Todas las que salen están en el plano (o son una puerta de la calle dibujada solo como un hueco).
        const drawn = [...spec.windows, ...spec.doors.filter((door) => door.symbol === "none")].map((item) => ({ spot: centreOf(spec, item), width: item.width }));
        for (const opening of glazed) {
          const known = drawn.some((item) => near(opening, item.spot, 0.12) && Math.abs(opening.widthM - item.width) < 0.25);
          expect(known, `semilla ${seed}: ${opening.kind} de más en ${middleOf(opening).x.toFixed(2)}, ${middleOf(opening).y.toFixed(2)}`).toBe(true);
        }
      }
      expect(found).toBeGreaterThan(TO - FROM);
    }, 300_000);
  }

  it("el bloque de ejemplo tiene las ventanas de su plano en las cuatro plantas", { timeout: 30_000 }, () => {
    const example = EXAMPLE_BUILDINGS[0];
    const { floors } = analyzeBuilding([{ name: example.fileName, source: exampleBuildingDxf(example) }]);
    const windows = floors.map((floor) => buildPlanScene(floor.analysis).openings.filter(isGlazed).length);
    const drawn = floors.map((floor) => floor.analysis.geometry.openings.length);
    // En la planta baja, además, la entrada de cada local, que es un hueco sin nada dibujado.
    expect(windows).toEqual([drawn[0] + 2, drawn[1], drawn[2], drawn[3]]);
    expect(drawn.every((count) => count > 10)).toBe(true);
  });

  it("no cambia el plano de los ejemplos que ya cortan el muro", () => {
    const analysis = analyzePlan(exampleDxf(EXAMPLE_PLANS[0]));
    const drawing = openDrawnWindows(analysis, openAirRooms(analysis.rooms));
    expect(drawing.windows.size).toBe(0);
    expect(drawing.walls).toEqual(analysis.geometry.walls);
    expect(drawing.closures).toEqual(analysis.geometry.closures);
  });
});

// ---------------------------------------------------------------------------
// Formas de dibujar
// ---------------------------------------------------------------------------

type Line = [number, number, number, number];
const WALL_M = 0.3;

/** Rectángulo cerrado, en cuatro líneas. */
const box = (x0: number, y0: number, x1: number, y1: number): Line[] => [
  [x0, y0, x1, y0],
  [x1, y0, x1, y1],
  [x1, y1, x0, y1],
  [x0, y1, x0, y0],
];

/** Dos estancias (10 × 4 m por dentro) con un tabique en x = 5 y su puerta: el salón a la izquierda y un dormitorio a la derecha. */
function twoRooms(windows: Line[], options: { walls?: Line[]; facade?: Line[]; left?: string; right?: string } = {}): PlanAnalysis {
  const t = WALL_M;
  const facade = options.facade ?? [[0, 0, 4.95, 0], [5.05, 0, 10, 0], [-t, -t, 10 + t, -t]];
  const walls: Line[] = [
    ...facade,
    [10, 0, 10, 4],
    [10, 4, 5.05, 4],
    [4.95, 4, 0, 4],
    [0, 4, 0, 0],
    [10 + t, -t, 10 + t, 4 + t],
    [10 + t, 4 + t, -t, 4 + t],
    [-t, 4 + t, -t, -t],
    // Tabique con un paso de 0,8 m arriba.
    [4.95, 0, 4.95, 3.1],
    [5.05, 0, 5.05, 3.1],
    [4.95, 3.1, 5.05, 3.1],
    [4.95, 3.9, 4.95, 4],
    [5.05, 3.9, 5.05, 4],
    [4.95, 3.9, 5.05, 3.9],
    ...(options.walls ?? []),
  ];
  const line = (layer: string, [ax, ay, bx, by]: Line): DrawItem => ({ type: "line", layer, a: { x: ax, y: ay }, b: { x: bx, y: by } });
  const text = (label: string, x: number): DrawItem => ({ type: "text", layer: "TEXTOS", position: { x, y: 2 }, text: label, height: 0.18, centered: true });
  return analyzePlan(
    writeDxf({
      insUnits: 6,
      layers: ["MUROS", "VENTANAS", "TEXTOS"].map((name) => ({ name })),
      blocks: [],
      items: [...walls.map((item) => line("MUROS", item)), ...windows.map((item) => line("VENTANAS", item)), text(options.left ?? "SALON", 2.5), text(options.right ?? "DORMITORIO", 7.5)],
    }),
  );
}

/** Ventanas de la escena, de izquierda a derecha: dónde empiezan, lo que miden y el grueso de su muro. */
function windowsOf(analysis: PlanAnalysis): Array<{ from: number; width: number; thickness: number; room: string; kind: string }> {
  return buildPlanScene(analysis)
    .openings.filter(isGlazed)
    .map((opening) => ({
      from: Number(Math.min(opening.a.x, opening.b.x).toFixed(2)),
      width: Number(opening.widthM.toFixed(2)),
      thickness: Number(opening.thicknessM.toFixed(2)),
      room: analysis.rooms.find((room) => room.id === opening.rooms[0])!.type,
      kind: opening.kind,
    }))
    .sort((p, q) => p.from - q.from);
}

describe("formas de dibujar una ventana", () => {
  const SMALL = { from: 1, width: 1.2, thickness: 0.3, room: "living", kind: "window" };

  it("un rectángulo con el marco y la hoja en medio", () => {
    expect(windowsOf(twoRooms([...box(1, -0.3, 2.2, 0), [1, -0.17, 2.2, -0.17], [1, -0.13, 2.2, -0.13]]))).toEqual([SMALL]);
  });

  it("dos hojas correderas que se montan en el centro", () => {
    expect(windowsOf(twoRooms([[1, -0.16, 1.63, -0.16], [1.57, -0.14, 2.2, -0.14]]))).toEqual([SMALL]);
  });

  it("dos ventanas en la misma pared, y una moldura corrida por encima de las dos", () => {
    const two = [SMALL, { ...SMALL, from: 3, width: 0.9 }];
    expect(windowsOf(twoRooms([[1, -0.15, 2.2, -0.15], [3, -0.15, 3.9, -0.15]]))).toEqual(two);
    expect(windowsOf(twoRooms([[1, -0.15, 2.2, -0.15], [3, -0.15, 3.9, -0.15], [0.2, -0.28, 4.8, -0.28]]))).toEqual(two);
  });

  it("el vierteaguas que sobresale de la fachada no la ensancha", () => {
    expect(windowsOf(twoRooms([[1, -0.15, 2.2, -0.15], [0.95, -0.34, 2.25, -0.34]]))).toEqual([SMALL]);
  });

  it("una ventana corrida que pasa por delante de un tabique son dos", () => {
    const windows = windowsOf(twoRooms([[3, -0.15, 7, -0.15]]));
    expect(windows.map((item) => item.room)).toEqual(["living", "bedroom"]);
    expect(windows[0].from).toBeCloseTo(3, 2);
    expect(windows[0].from + windows[0].width).toBeLessThanOrEqual(5);
    expect(windows[1].from).toBeGreaterThanOrEqual(5);
    expect(windows[1].from + windows[1].width).toBeCloseTo(7, 2);
  });

  it("un muro de dos hojas con cámara de aire se abre entero", () => {
    const analysis = twoRooms([[1, -0.15, 2.2, -0.15]], { walls: [[0, -0.1, 4.95, -0.1], [-0.3, -0.18, 10.3, -0.18]] });
    expect(windowsOf(analysis)).toEqual([SMALL]);
    // Ninguna de las cuatro líneas del muro se queda cruzando la ventana de arriba abajo.
    const crossing = buildPlanScene(analysis).faces.filter((face) => face.fromM === 0 && Math.min(face.a.x, face.b.x) < 1.55 && Math.max(face.a.x, face.b.x) > 1.65 && Math.max(face.a.y, face.b.y) < 0.01);
    expect(crossing).toEqual([]);
  });

  it("el rayado del muro no se queda flotando en la ventana", () => {
    const hatch = Array.from({ length: 30 }, (_, i): Line => [0.2 + i * 0.15, -0.29, 0.34 + i * 0.15, -0.01]);
    const analysis = twoRooms([[1, -0.15, 2.2, -0.15]], { walls: hatch });
    expect(windowsOf(analysis)).toEqual([SMALL]);
    const { walls } = openDrawnWindows(analysis, new Set());
    const inside = walls.filter((wall) => [wall.a, wall.b].every((point) => point.x > 1.001 && point.x < 2.199 && point.y < 0 && point.y > -0.3));
    expect(inside).toEqual([]);
  });

  it("una cristalera de 4 m en un hueco del muro, con sus jambas", () => {
    const facade: Line[] = [[0, 0, 0.4, 0], [4.4, 0, 4.95, 0], [5.05, 0, 10, 0], [-0.3, -0.3, 0.4, -0.3], [4.4, -0.3, 10.3, -0.3], [0.4, 0, 0.4, -0.3], [4.4, 0, 4.4, -0.3]];
    expect(windowsOf(twoRooms([[0.4, -0.15, 4.4, -0.15]], { facade }))).toEqual([{ from: 0.4, width: 4, thickness: 0.3, room: "living", kind: "balcony" }]);
  });

  it("la salida a una terraza es una balconera, y la ventana que da a ella también está", () => {
    // El tabique de x = 5 separa el dormitorio de la terraza.
    const analysis = twoRooms([], { left: "TERRAZA", right: "DORMITORIO" });
    const { openings } = buildPlanScene(analysis);
    expect(openAirRooms(analysis.rooms).size).toBe(1);
    const exit = openings.find((opening) => opening.rooms[1] !== 0)!;
    expect(exit.facade).toBe(true);
    expect(analysis.rooms.find((room) => room.id === exit.rooms[0])!.type).toBe("bedroom");
    const window: Line = [5, 1, 5, 2.4];
    const drawn = buildPlanScene(twoRooms([window], { left: "TERRAZA", right: "DORMITORIO" })).openings.filter((opening) => opening.kind === "window" && Math.abs(opening.a.y + opening.b.y - 3.4) < 0.05);
    expect(drawn).toHaveLength(1);
    expect(drawn[0].widthM).toBeCloseTo(1.4, 2);
    expect(drawn[0].rooms.every((id) => id > 0)).toBe(true);
    // Entre dos estancias de dentro, una raya en el tabique no es una ventana.
    expect(buildPlanScene(twoRooms([window])).openings.filter(isGlazed)).toHaveLength(0);
  });

  it("una estancia con el rótulo del salón y el de la terraza no está al aire libre", () => {
    const analysis = twoRooms([], { left: "TERRAZA" });
    expect(openAirRooms(analysis.rooms).size).toBe(1);
    const room = analysis.rooms.find((item) => openAirRooms(analysis.rooms).has(item.id))!;
    room.labels.push({ text: "SALON", type: "living", position: room.center });
    expect(openAirRooms(analysis.rooms).size).toBe(0);
  });

  it("el suelo de la ventana no es muro, pero no se atraviesa andando", () => {
    const analysis = twoRooms([[1, -0.15, 2.2, -0.15]]);
    const { threshold, walkable } = buildPlanScene(analysis);
    for (const y of [-0.25, -0.15, -0.05]) {
      const cell = cellIndexAt(analysis.floor, 1.6, y);
      expect(threshold[cell], `y = ${y}`).toBe(1);
      expect(walkable[cell]).toBe(0);
    }
    for (const x of [0.8, 2.4]) expect(threshold[cellIndexAt(analysis.floor, x, -0.15)]).toBe(0);
  });
});
