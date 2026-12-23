// El modelo 3D tiene que enseñar lo mismo que se mide. Aquí se comprueba que
// las piezas que se preparan para dibujar (tubos, bajadas, mecanismos y muros)
// salen de la medición sin cambiarla: los metros de tubo dibujados en planta
// son los medidos, cada punto tiene su bajada y todo el tubo de un circuito
// queda unido desde el cuadro.

import { describe, expect, it } from "vitest";
import { analyzePlan, type PlanAnalysis } from "@/lib/planos/analizar";
import { openAirRooms } from "@/lib/planos/carpinteria";
import { EXAMPLE_PLANS, exampleDxf } from "@/lib/planos/ejemplos";
import {
  buildPlanScene,
  cellIndexAt,
  drawnWireRadiusM,
  MANIFOLD_PITCH_M,
  roomIdAt,
  WALL_CLEARANCE_M,
  WALL_HUG_REACH_M,
  WALL_SNAP_M,
  type Point3,
  type TubeRun,
  type WallFace,
} from "@/lib/planos/escena";
import { writeDxf } from "@/lib/planos/escribir-dxf";
import { generatePlan } from "@/lib/planos/generador";
import type { PlanOptions } from "@/lib/planos/parametros";
import { openDrawnWindows } from "@/lib/planos/ventanas";
import { randomPlanSpec } from "./aleatorio";

/** Holgura al unir tramos: el trazado ajusta los puntos a su red con 1 mm de tolerancia. */
const JOIN_M = 0.003;

const planLength = (run: TubeRun): number => Math.hypot(run.b.x - run.a.x, run.b.y - run.a.y);
const length3 = (run: TubeRun): number => Math.hypot(run.b.x - run.a.x, run.b.y - run.a.y, run.b.h - run.a.h);

/** Distancia de un punto a un tramo, en el espacio. */
function gapToRun(point: Point3, run: TubeRun): number {
  const dx = run.b.x - run.a.x;
  const dy = run.b.y - run.a.y;
  const dh = run.b.h - run.a.h;
  const squared = dx * dx + dy * dy + dh * dh;
  const t = squared < 1e-12 ? 0 : Math.max(0, Math.min(1, ((point.x - run.a.x) * dx + (point.y - run.a.y) * dy + (point.h - run.a.h) * dh) / squared));
  return Math.hypot(point.x - (run.a.x + dx * t), point.y - (run.a.y + dy * t), point.h - (run.a.h + dh * t));
}

/**
 * Distancia entre los ejes de dos tramos, en el espacio. Dos tubos se tocan si
 * una punta de uno llega al otro, o si se cruzan (en una esquina interior, dos
 * tramos apoyados cada uno en su pared se cruzan a un radio de sus puntas).
 */
function gapBetween(first: TubeRun, second: TubeRun): number {
  let gap = Math.min(gapToRun(first.a, second), gapToRun(first.b, second), gapToRun(second.a, first), gapToRun(second.b, first));
  // Punto de cada eje más cercano al otro, si cae dentro de los dos tramos.
  const u = { x: first.b.x - first.a.x, y: first.b.y - first.a.y, h: first.b.h - first.a.h };
  const v = { x: second.b.x - second.a.x, y: second.b.y - second.a.y, h: second.b.h - second.a.h };
  const w = { x: first.a.x - second.a.x, y: first.a.y - second.a.y, h: first.a.h - second.a.h };
  const uu = u.x * u.x + u.y * u.y + u.h * u.h;
  const uv = u.x * v.x + u.y * v.y + u.h * v.h;
  const vv = v.x * v.x + v.y * v.y + v.h * v.h;
  const uw = u.x * w.x + u.y * w.y + u.h * w.h;
  const vw = v.x * w.x + v.y * w.y + v.h * w.h;
  const denominator = uu * vv - uv * uv;
  if (denominator > 1e-12 * uu * vv) {
    const s = (uv * vw - vv * uw) / denominator;
    const t = (uu * vw - uv * uw) / denominator;
    if (s >= 0 && s <= 1 && t >= 0 && t <= 1) gap = Math.min(gap, Math.hypot(w.x + u.x * s - v.x * t, w.y + u.y * s - v.y * t, w.h + u.h * s - v.h * t));
  }
  return gap;
}

/**
 * Dice si el tubo de un tramo va metido en una pared: corta a lo largo alguna
 * cara de muro (el eje queda a menos de un radio de ella, o por detrás, dentro
 * del alcance con el que los tubos se apoyan en las paredes) y no está apoyado
 * en ninguna. Solo cuentan las caras que dan a una estancia por un único lado,
 * paralelas al tramo y junto a él al menos 6 cm.
 *
 * Un tramo largo puede ir junto a una pared que da a una estancia por un lado
 * y, más adelante, a otra por el lado contrario: el tubo va entonces apoyado
 * en la parte más larga y eso no es un fallo.
 */
function sunkInWall(run: TubeRun, faces: WallFace[], radiusM: number): boolean {
  const length = planLength(run);
  if (length < 1e-6) return false;
  const ux = (run.b.x - run.a.x) / length;
  const uy = (run.b.y - run.a.y) / length;
  let crossed = 0;
  let seated = 0;
  for (const face of faces) {
    if ((face.side !== "left" && face.side !== "right") || run.a.h < face.fromM || run.a.h > face.toM) continue;
    const fx = face.b.x - face.a.x;
    const fy = face.b.y - face.a.y;
    const faceLength = Math.hypot(fx, fy);
    if (faceLength < 1e-6 || Math.abs(fx * uy - fy * ux) / faceLength > 1e-4) continue;
    const alongA = (face.a.x - run.a.x) * ux + (face.a.y - run.a.y) * uy;
    const alongB = (face.b.x - run.a.x) * ux + (face.b.y - run.a.y) * uy;
    if (Math.min(length, Math.max(alongA, alongB)) - Math.max(0, Math.min(alongA, alongB)) < 0.06) continue;
    // Distancia del eje del tubo a la cara, positiva hacia la estancia.
    const sign = face.side === "left" ? 1 : -1;
    const toRoom = (((run.a.x - face.a.x) * -fy + (run.a.y - face.a.y) * fx) / faceLength) * sign;
    if (Math.abs(toRoom - radiusM - WALL_CLEARANCE_M) < 1e-6) seated++;
    else if (toRoom < radiusM - 1e-9 && toRoom > -(radiusM + WALL_HUG_REACH_M) - 1e-9) crossed++;
  }
  return crossed > 0 && seated === 0;
}

/** Número de grupos de tramos que quedan sueltos entre sí (1 = todo unido). */
function looseGroups(runs: TubeRun[]): number {
  const parent = runs.map((_, index) => index);
  const find = (index: number): number => {
    while (parent[index] !== index) {
      parent[index] = parent[parent[index]];
      index = parent[index];
    }
    return index;
  };
  for (let i = 0; i < runs.length; i++) {
    for (let j = i + 1; j < runs.length; j++) {
      if (gapBetween(runs[i], runs[j]) <= JOIN_M) parent[find(i)] = find(j);
    }
  }
  return new Set(runs.map((_, index) => find(index))).size;
}

function checkScene(analysis: PlanAnalysis) {
  const scene = buildPlanScene(analysis);
  const ceiling = analysis.options.ceilingHeightM;
  const nominal = analysis.options.routeLevel === "ceiling" ? ceiling : 0;
  const sourceById = new Map(analysis.points.map((point) => [point.id, point]));
  const drawnById = new Map(scene.points.map((point) => [point.id, point]));

  expect(scene.circuits.map((circuit) => circuit.id)).toEqual(analysis.circuits.map((circuit) => circuit.id));
  expect(scene.points.map((point) => point.id)).toEqual(analysis.points.map((point) => point.id));

  // Cada circuito va a su propia altura, cerca del techo o del suelo.
  const levels = scene.circuits.map((circuit) => circuit.levelM);
  expect(new Set(levels).size).toBe(levels.length);
  let moved = 0;
  let sunk = 0;

  scene.circuits.forEach((drawn, index) => {
    const circuit = analysis.circuits[index];
    const offset = Math.abs(drawn.levelM - nominal);
    expect(offset).toBeGreaterThan(0);
    expect(offset).toBeLessThanOrEqual(0.5);
    expect(drawn.conduitRadiusM).toBeCloseTo(circuit.conduitMm / 2000, 12);
    expect(drawn.wireRadiusM).toBeGreaterThan(0);
    expect(drawn.wireRadiusM).toBeLessThan(drawn.conduitRadiusM / 3);

    // Lo dibujado en planta es exactamente lo medido en planta: cada tramo
    // medido tiene su tramo dibujado, con el mismo largo y la misma dirección.
    // Como mucho está trasladado de lado para apoyar el tubo en la cara de una
    // pared, y entonces el tubo ya no la atraviesa.
    const route = drawn.runs.filter((run) => run.part === "route");
    expect(route).toHaveLength(circuit.segments.length);
    expect(route.reduce((sum, run) => sum + planLength(run), 0)).toBeCloseTo(circuit.horizontalM, 6);
    const maxShift = 2 * drawn.conduitRadiusM + WALL_HUG_REACH_M + WALL_CLEARANCE_M;
    route.forEach((run, k) => {
      const segment = circuit.segments[k];
      expect(run.a.h).toBe(drawn.levelM);
      expect(run.b.h).toBe(drawn.levelM);
      const move = { x: run.a.x - segment.a.x, y: run.a.y - segment.a.y };
      expect(run.b.x - segment.b.x).toBeCloseTo(move.x, 9);
      expect(run.b.y - segment.b.y).toBeCloseTo(move.y, 9);
      const length = Math.hypot(segment.b.x - segment.a.x, segment.b.y - segment.a.y);
      expect((move.x * (segment.b.x - segment.a.x) + move.y * (segment.b.y - segment.a.y)) / length).toBeCloseTo(0, 9);
      expect(Math.hypot(move.x, move.y)).toBeLessThanOrEqual(maxShift + 1e-9);
      if (Math.hypot(move.x, move.y) > 1e-9) moved++;
      if (sunkInWall(run, scene.faces, drawn.conduitRadiusM)) sunk++;
    });

    // Una subida desde el cuadro y una bajada por cada punto, verticales, y cada
    // una se diferencia de la medida solo en lo que su nivel se separa del techo.
    const risers = drawn.runs.filter((run) => run.part === "riser");
    const drops = drawn.runs.filter((run) => run.part === "drop");
    expect(risers).toHaveLength(1);
    expect(risers[0].pointId).toBe(circuit.panelId);
    expect(drops.map((run) => run.pointId)).toEqual(circuit.pointIds);
    let measuredVertical = 0;
    for (const run of [...risers, ...drops]) {
      const source = sourceById.get(run.pointId!)!;
      const measured = Math.abs(nominal - source.heightM);
      measuredVertical += measured;
      expect(planLength(run)).toBeCloseTo(0, 9);
      expect(Math.abs(length3(run) - measured)).toBeLessThanOrEqual(offset + 1e-9);
      // Va del nivel del circuito a la altura a la que se dibuja el mecanismo
      // (la subida del cuadro, al revés: del cuadro al nivel).
      const [atLevel, atPoint] = run.part === "riser" ? [run.b, run.a] : [run.a, run.b];
      expect(atPoint.h).toBeCloseTo(drawnById.get(run.pointId!)!.position.h, 9);
      expect(atLevel.h).toBe(drawn.levelM);
    }
    expect(measuredVertical).toBeCloseTo(circuit.verticalM, 6);

    // Los enlaces que solo existen en el dibujo son cortos y horizontales.
    const panel = drawnById.get(circuit.panelId)!;
    for (const run of drawn.runs.filter((item) => item.part === "link")) {
      expect(run.a.h).toBe(drawn.levelM);
      expect(run.b.h).toBe(drawn.levelM);
      // Sin punto al lado, el enlace solo une dos tramos apoyados en paredes distintas.
      const reach = run.pointId === null ? 0 : run.pointId === circuit.panelId ? WALL_SNAP_M + (panel.widthM ?? 0) / 2 : WALL_SNAP_M;
      expect(length3(run)).toBeLessThanOrEqual(reach + 2 * maxShift + 0.03);
    }

    // Todo el tubo del circuito queda unido, del cuadro al último punto.
    expect(looseGroups(drawn.runs.filter((run) => length3(run) > 1e-9))).toBe(1);
  });

  // Ningún tramo se queda con el tubo medio metido en la cara de una pared.
  expect(sunk).toBe(0);

  // Los tubos que salen de un mismo cuadro no van unos encima de otros.
  for (const panel of scene.points.filter((point) => point.kind === "panel")) {
    const feet = scene.circuits.filter((circuit) => panel.circuitIds.includes(circuit.id)).map((circuit) => circuit.runs.find((run) => run.part === "riser")!.a);
    for (let i = 0; i < feet.length; i++) {
      for (let j = i + 1; j < feet.length; j++) expect(Math.hypot(feet[i].x - feet[j].x, feet[i].y - feet[j].y)).toBeGreaterThan(MANIFOLD_PITCH_M * 0.6);
    }
  }

  // Mecanismos: en la pared más cercana y mirando hacia una estancia.
  for (const drawn of scene.points) {
    const source = sourceById.get(drawn.id)!;
    expect(drawn.kind).toBe(source.kind);
    expect(drawn.position.h).toBeGreaterThanOrEqual(0);
    expect(drawn.position.h).toBeLessThanOrEqual(ceiling);
    if (drawn.kind === "light") {
      expect(drawn.mount).toBe("ceiling");
      expect(drawn.position.h).toBe(ceiling);
    }
    if (drawn.mount !== "wall") {
      expect(drawn.position.x).toBe(source.position.x);
      expect(drawn.position.y).toBe(source.position.y);
      continue;
    }
    const facing = drawn.facing!;
    expect(Math.hypot(facing.x, facing.y)).toBeCloseTo(1, 9);
    expect(Math.hypot(drawn.position.x - source.position.x, drawn.position.y - source.position.y)).toBeLessThanOrEqual(WALL_SNAP_M + 1e-9);
    const front = [0.05, 0.09, 0.14].flatMap((reach) =>
      [0, -0.06, 0.06].map((along) => roomIdAt(analysis.floor, drawn.position.x + facing.x * reach - facing.y * along, drawn.position.y + facing.y * reach + facing.x * along)),
    );
    expect(front.some((id) => id > 0)).toBe(true);
  }

  // Muros: las caras cubren toda la longitud dibujada (menos las ventanas que van encima del muro), ni más ni menos.
  const { walls } = openDrawnWindows(analysis, openAirRooms(analysis.rooms));
  const wallLength = walls.reduce((sum, wall) => sum + Math.hypot(wall.b.x - wall.a.x, wall.b.y - wall.a.y), 0);
  const faceLength = scene.faces.filter((face) => face.fromM === 0).reduce((sum, face) => sum + Math.hypot(face.b.x - face.a.x, face.b.y - face.a.y), 0);
  expect(faceLength).toBeCloseTo(wallLength, 6);
  for (const face of scene.faces) {
    expect(face.toM).toBe(ceiling);
    expect(face.fromM).toBeLessThan(face.toM);
  }

  // Se puede caminar por todas las estancias y por el suelo de los huecos, y por nada más.
  const { roomIds, inside } = analysis.floor;
  const wrong = { roomNotWalkable: 0, thresholdInRoomOrOutside: 0, walkableElsewhere: 0 };
  for (let i = 0; i < roomIds.length; i++) {
    if (roomIds[i] > 0 && scene.walkable[i] !== 1) wrong.roomNotWalkable++;
    if (scene.threshold[i] === 1 && (roomIds[i] !== 0 || inside[i] !== 1)) wrong.thresholdInRoomOrOutside++;
    if (scene.walkable[i] === 1 && roomIds[i] === 0 && scene.threshold[i] !== 1) wrong.walkableElsewhere++;
  }
  expect(wrong).toEqual({ roomNotWalkable: 0, thresholdInRoomOrOutside: 0, walkableElsewhere: 0 });
  return { scene, moved };
}

const fromSeed = (seed: number, hard: boolean, options: Partial<PlanOptions> = {}): PlanAnalysis => analyzePlan(writeDxf(generatePlan(randomPlanSpec(seed, { hard })).drawing), options);

describe("escena del modelo 3D", () => {
  for (const example of EXAMPLE_PLANS) {
    it(`${example.name}: lo dibujado coincide con lo medido`, () => {
      const { scene, moved } = checkScene(analyzePlan(exampleDxf(example)));
      // En los ejemplos todos los mecanismos están dibujados sobre una pared,
      // así que parte del recorrido va junto a ellas y se dibuja apoyado.
      expect(scene.points.filter((point) => point.kind !== "light").every((point) => point.mount === "wall")).toBe(true);
      expect(moved).toBeGreaterThan(0);
    });

    it(`${example.name}: con los tubos por el suelo y otra altura de techo`, () => {
      checkScene(analyzePlan(exampleDxf(example), { routeLevel: "floor", ceilingHeightM: 3 }));
      checkScene(analyzePlan(exampleDxf(example), { ceilingHeightM: 2.2 }));
    });
  }

  it("el piso de ejemplo tiene sus puertas y ventanas como huecos de paso", () => {
    const analysis = analyzePlan(exampleDxf(EXAMPLE_PLANS[0]));
    const scene = buildPlanScene(analysis);
    // Cada cierre de hueco queda sobre suelo de paso, salvo el de una ventana con antepecho, que no se atraviesa.
    let walls = 0;
    for (const closure of analysis.geometry.closures) {
      const middle = { x: (closure.a.x + closure.b.x) / 2, y: (closure.a.y + closure.b.y) / 2 };
      const window = scene.openings.some((opening) => opening.sillM > 0 && Math.hypot((opening.a.x + opening.b.x) / 2 - middle.x, (opening.a.y + opening.b.y) / 2 - middle.y) < 0.3);
      const index = cellIndexAt(analysis.floor, middle.x, middle.y);
      expect(index).toBeGreaterThanOrEqual(0);
      expect(scene.walkable[index]).toBe(window ? 0 : 1);
      if (window) walls++;
    }
    expect(walls).toBeGreaterThan(0);
    // Hay dinteles sobre los huecos, vidrio en las ventanas y una hoja por puerta.
    expect(scene.faces.some((face) => face.fromM > 0)).toBe(true);
    expect(scene.glass.length).toBeGreaterThan(0);
    expect(scene.leaves.length).toBe(analysis.geometry.doorLeaves.length);
    // Desde fuera se ve el interior: las caras de fachada que dan a la calle no dan a ninguna estancia.
    expect(scene.faces.some((face) => face.side === "none")).toBe(true);
    expect(scene.faces.some((face) => face.side === "left" || face.side === "right")).toBe(true);
  });

  for (const [seed, hard] of [
    [3, false],
    [41, false],
    [207, false],
    [12, true],
    [96, true],
    [333, true],
  ] as const) {
    it(`plano al azar ${seed}${hard ? " (difícil)" : ""}: lo dibujado coincide con lo medido`, () => {
      checkScene(fromSeed(seed, hard));
      checkScene(fromSeed(seed, hard, { routeLevel: "floor" }));
    }, 30000);
  }

  it("los tres conductores caben dentro del tubo dibujado", () => {
    for (const [sectionMm2, conduitMm] of [
      [1.5, 16],
      [2.5, 20],
      [4, 20],
      [6, 25],
      [10, 20],
      [25, 32],
    ]) {
      const radius = drawnWireRadiusM(sectionMm2, conduitMm / 2000);
      expect(radius).toBeGreaterThan(0.0005);
      expect(radius).toBeLessThanOrEqual((conduitMm / 2000) * 0.24 + 1e-12);
    }
    // Con sitio de sobra, el conductor se dibuja con el diámetro de su cobre más el aislamiento.
    expect(drawnWireRadiusM(1.5, 0.008)).toBeCloseTo((Math.sqrt(1.5 / Math.PI) + 0.8) / 1000, 9);
  });
});
