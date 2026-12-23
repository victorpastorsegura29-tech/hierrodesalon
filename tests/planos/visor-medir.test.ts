// Medir sobre el modelo 3D: a qué se pega cada toque y cuánto mide cada cota.
// Se toca como se toca de verdad, a unos píxeles de lo que se quiere medir, y
// lo medido tiene que ser lo que mide el plano.

import { describe, expect, it } from "vitest";
import { analyzeBuilding } from "@/lib/planos/edificio";
import { EXAMPLE_PLANS, exampleDxf } from "@/lib/planos/ejemplos";
import { writeDxf } from "@/lib/planos/escribir-dxf";
import { generatePlan } from "@/lib/planos/generador";
import { buildFloorData, buildingFrame, placerOf, POINT_OUT_M, SceneCache, type FloorBase, type FloorInstall, type Placer } from "@/app/planos/visor/datos";
import {
  cornersOf,
  flatten,
  isSlanted,
  measureOf,
  MOUSE_REACH,
  snapAt,
  TOUCH_REACH,
  type MeasurePoint,
  type NamedPoint,
  type SnapFloor,
  type SnapView,
  type SurfacePoint,
  type Vec3,
} from "@/app/planos/visor/medir";
import { layoutMeasures, type MeasureView } from "@/app/planos/visor/medir-vista";
import { randomPlanSpec } from "./aleatorio";

interface Model {
  base: FloorBase;
  install: FloorInstall;
  floor: SnapFloor;
  place: Placer;
  mechanisms: NamedPoint[];
}

function modelOf(source: string): Model {
  const building = analyzeBuilding([{ name: "vivienda.dxf", source }]);
  const cache = new SceneCache(building);
  const base = buildFloorData(building, { floorIndex: 0, part: "base" }, cache);
  const install = buildFloorData(building, { floorIndex: 0, part: "electric" }, cache);
  if (!("base" in base) || !("install" in install)) throw new Error("Faltan datos");
  return {
    base: base.base,
    install: install.install,
    place: placerOf(building.floors[0], buildingFrame(building)),
    floor: { floorIndex: 0, base: base.base.elevation, lift: 0, cut: Infinity, ceiling: base.base.ceilingM, faces: base.base.faces, corners: cornersOf(base.base.faces) },
    mechanisms: install.install.points.map((point) => ({ x: point.x - point.fx * POINT_OUT_M, y: point.y, z: point.z - point.fz * POINT_OUT_M, name: point.kind, floorIndex: 0, radiusPx: 7 })),
  };
}

const example = modelOf(exampleDxf(EXAMPLE_PLANS[0]));

const SCREEN = { width: 1100, height: 700 };

/** Cámara de verdad (perspectiva de 60°) con las cuentas justas para probar. Lo que tapa una pared no se ve. */
function camera(eye: Vec3, target: Vec3, faces: Float32Array | null = null) {
  const minus = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
  const cross = (a: Vec3, b: Vec3): Vec3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
  const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;
  const unit = (a: Vec3): Vec3 => {
    const length = Math.hypot(a.x, a.y, a.z);
    return { x: a.x / length, y: a.y / length, z: a.z / length };
  };
  const forward = unit(minus(target, eye));
  const right = unit(cross(forward, { x: 0, y: 1, z: 0 }));
  const up = cross(right, forward);
  const focal = SCREEN.height / 2 / Math.tan(Math.PI / 6);
  const project = (point: Vec3) => {
    const to = minus(point, eye);
    const depth = dot(to, forward);
    return depth <= 0.05 ? null : { x: SCREEN.width / 2 + (dot(to, right) / depth) * focal, y: SCREEN.height / 2 - (dot(to, up) / depth) * focal };
  };
  /** Si alguna pared corta la línea del ojo al punto (a más de 4 cm de él, como en el visor). */
  const visible = (point: Vec3): boolean => {
    const to = minus(point, eye);
    const far = 1 - 0.04 / Math.hypot(to.x, to.y, to.z);
    for (let i = 0; faces && i < faces.length; i += 9) {
      const [ax, az, bx, bz, from, top] = faces.subarray(i, i + 6);
      const [sx, sz] = [bx - ax, bz - az];
      const denominator = to.x * sz - to.z * sx;
      if (Math.abs(denominator) < 1e-9) continue;
      const t = ((ax - eye.x) * sz - (az - eye.z) * sx) / denominator;
      const u = ((ax - eye.x) * to.z - (az - eye.z) * to.x) / denominator;
      const height = eye.y + to.y * t;
      if (t > 0 && t < far && u > 0 && u < 1 && height > from && height < top) return false;
    }
    return true;
  };
  const view = (cursor: { x: number; y: number }): SnapView => {
    const [px, py] = [(cursor.x - SCREEN.width / 2) / focal, -(cursor.y - SCREEN.height / 2) / focal];
    const direction = unit({ x: forward.x + right.x * px + up.x * py, y: forward.y + right.y * px + up.y * py, z: forward.z + right.z * px + up.z * py });
    return { origin: eye, direction, project, visible };
  };
  return { project, view };
}

type Camera = ReturnType<typeof camera>;

/** Toca a `off` píxeles de un sitio y devuelve a qué se pega. */
function tapNear(model: Model, eye: Camera, at: Vec3, off: { x: number; y: number }, from: MeasurePoint | null = null, hit: SurfacePoint | null = null, reach = MOUSE_REACH, mechanisms: NamedPoint[] = []) {
  const screen = eye.project(at)!;
  const cursor = { x: screen.x + off.x, y: screen.y + off.y };
  return snapAt(eye.view(cursor), cursor, reach, hit, [model.floor], mechanisms, from);
}

describe("esquinas de los muros", () => {
  /** Cara de muro con el formato de `FloorBase.faces`. */
  const face = (ax: number, az: number, bx: number, bz: number, from = 0, to = 2.5) => [ax, az, bx, bz, from, to, 0, 0, 1];

  it("salen donde el muro dobla, y no donde una pared sale partida en trozos", () => {
    const corners = cornersOf(new Float32Array([...face(0, 0, 2, 0), ...face(2, 0, 5, 0), ...face(5, 0, 5, 4), ...face(5, 4, 0, 4), ...face(0, 4, 0, 0)]));
    expect(corners.map(({ x, z }) => `${x},${z}`).sort()).toEqual(["0,0", "0,4", "5,0", "5,4"]);
    for (const corner of corners) expect(corner.heights).toEqual([0, 2.5]);
  });

  it("una ventana tiene las suyas, a la altura del alféizar y del dintel", () => {
    const corners = cornersOf(new Float32Array([...face(0, 0, 1, 0), ...face(1, 0, 2, 0, 0, 1), ...face(1, 0, 2, 0, 2.1, 2.5), ...face(2, 0, 4, 0)]));
    const jamb = corners.find(({ x }) => x === 1)!;
    expect(jamb.heights.map((height) => Math.round(height * 100) / 100)).toEqual([0, 1, 2.1, 2.5]);
  });

  it("las del piso de ejemplo están donde dice el plano", () => {
    const { place, floor } = example;
    // Las cuatro del salón (muros exteriores de 15 cm, por dentro).
    for (const [x, y] of [
      [5.675, 4.875],
      [10.325, 4.875],
      [10.325, 8.525],
      [5.675, 8.525],
    ]) {
      const gap = Math.min(...floor.corners.map((corner) => Math.hypot(corner.x - place.x(x), corner.z - place.z(y))));
      expect(gap).toBeLessThan(0.002);
    }
  });
});

/** Un sitio del piso de ejemplo: X e Y del plano y altura desde el suelo. */
const at = (x: number, y: number, h: number): Vec3 => ({ x: example.place.x(x), y: example.place.y(h), z: example.place.z(y) });
/** Alguien de pie en ese sitio del plano, mirando a un punto. */
const standing = (x: number, y: number, target: Vec3): Camera => camera(at(x, y, 1.6), target, example.base.faces);

describe("medidas conocidas del piso de ejemplo", () => {
  const { floor } = example;
  /** De dónde a dónde (en el plano y con su altura), desde qué sitio se mira y cuánto mide. */
  const KNOWN: Array<[string, [number, number, number], [number, number, number], [number, number], { straight: number; horizontal: number; vertical: number }]> = [
    ["ancho de la cocina", [0.075, 8.525, 2.5], [3.325, 8.525, 2.5], [1.7, 6.2], { straight: 3.25, horizontal: 3.25, vertical: 0 }],
    ["fondo de la cocina", [0.075, 4.875, 0], [0.075, 8.525, 0], [2.4, 6.7], { straight: 3.65, horizontal: 3.65, vertical: 0 }],
    ["largo del salón", [5.675, 8.525, 0], [10.325, 8.525, 0], [8, 6], { straight: 4.65, horizontal: 4.65, vertical: 0 }],
    ["alto del dormitorio 1", [0.075, 0.075, 0], [0.075, 0.075, 2.5], [2.4, 2.4], { straight: 2.5, horizontal: 0, vertical: 2.5 }],
    ["diagonal del dormitorio principal", [5.675, 0.075, 0], [10.325, 3.325, 2.5], [8, 1.7], { straight: Math.hypot(4.65, 3.25, 2.5), horizontal: Math.hypot(4.65, 3.25), vertical: 2.5 }],
  ];

  it.each(KNOWN)("%s, tocando a unos píxeles de cada punta", (_, from, to, stand, known) => {
    expect(floor.ceiling).toBeCloseTo(2.5, 6);
    let worst = 0;
    for (const reach of [MOUSE_REACH, TOUCH_REACH]) {
      // El dedo falla más que el ratón.
      const off = reach.point * 0.4;
      for (let i = 0; i < 8; i++) {
        const wobble = { x: Math.cos(i * 0.785) * off, y: Math.sin(i * 0.785) * off };
        const a = tapNear(example, standing(...stand, at(...from)), at(...from), wobble, null, null, reach);
        const b = tapNear(example, standing(...stand, at(...to)), at(...to), { x: -wobble.y, y: wobble.x }, a, null, reach);
        expect([a?.kind, b?.kind]).toEqual(["corner", "corner"]);
        const measure = measureOf({ a: a!, b: b! });
        for (const key of ["straight", "horizontal", "vertical"] as const) worst = Math.max(worst, Math.abs(measure[key] - known[key]));
      }
    }
    // Lo aceptado son 2 cm; pegándose a las esquinas no hay ni 2 mm.
    expect(worst).toBeLessThan(0.002);
  });

  it("al medir una altura gana la esquina que está justo encima, no la de fuera del muro", () => {
    // Desde lejos, la esquina de dentro y la de fuera del muro quedan a pocos píxeles.
    const eye = camera({ x: 4, y: 12, z: 12 }, { x: 0, y: 1, z: 0 });
    const start: MeasurePoint = { ...at(10.325, 8.525, 0), kind: "corner", name: "Esquina", floorIndex: 0 };
    const end = tapNear(example, eye, at(10.325, 8.525, 2.5), { x: 4, y: -3 }, start)!;
    expect(measureOf({ a: start, b: end })).toMatchObject({ vertical: 2.5 });
    expect(measureOf({ a: start, b: end }).horizontal).toBeLessThan(0.002);
  });

  it("de una base de enchufe al suelo mide su altura, y en vertical", () => {
    const socket = example.mechanisms.find((item) => item.name === "socket")!;
    const point = example.install.points.find((item) => item.kind === "socket")!;
    const height = socket.y - floor.base;
    expect(height).toBeGreaterThan(0.1);
    // Un metro delante del enchufe.
    const eye = camera({ x: socket.x + point.fx, y: floor.base + 1.6, z: socket.z + point.fz }, { x: socket.x, y: floor.base + 0.3, z: socket.z }, example.base.faces);
    const start = tapNear(example, eye, socket, { x: 4, y: -3 }, null, null, MOUSE_REACH, example.mechanisms)!;
    expect(start).toMatchObject({ kind: "mechanism", name: "socket" });
    const foot = { x: socket.x, y: floor.base, z: socket.z };
    const hit: SurfacePoint = { x: foot.x + point.fx * 0.02, y: floor.base, z: foot.z + point.fz * 0.02, kind: "floor", name: "Suelo", floorIndex: 0, normal: null };
    const end = tapNear(example, eye, foot, { x: 3, y: 2 }, start, hit)!;
    const measure = measureOf({ a: start, b: end });
    expect(measure.vertical).toBeCloseTo(height, 6);
    expect(measure.horizontal).toBeLessThan(0.002);
    expect(isSlanted({ a: start, b: end })).toBe(false);
  });

  it("de una pared a la de enfrente se pega a la perpendicular", () => {
    // Un sitio cualquiera de la pared izquierda de la cocina, a 1,30 m del suelo.
    const start: MeasurePoint = { ...at(0.075, 6.9, 1.3), kind: "wall", name: "Pared", floorIndex: 0 };
    const facing = at(3.325, 6.9, 1.3);
    const hit: SurfacePoint = { ...at(3.325, 6.96, 1.34), kind: "wall", name: "Pared", floorIndex: 0, normal: { x: -1, z: 0 } };
    const end = tapNear(example, standing(1, 6.5, facing), facing, { x: 5, y: -4 }, start, hit)!;
    expect(end).toMatchObject({ kind: "aligned", name: "Pared, en perpendicular" });
    const measure = measureOf({ a: start, b: end });
    expect(measure.straight).toBeCloseTo(3.25, 3);
    expect(measure.vertical).toBeLessThan(1e-6);
  });
});

describe("a qué se pega un toque", () => {
  const { floor } = example;

  it("un mecanismo gana a la esquina que tenga al lado, y lo que está tapado no cuenta", () => {
    const corner = at(5.675, 4.875, 0);
    const near: NamedPoint = { x: corner.x + 0.02, y: corner.y, z: corner.z - 0.02, name: "Base de enchufe", floorIndex: 0, radiusPx: 9 };
    const eye = standing(8, 7, corner);
    expect(tapNear(example, eye, corner, { x: 0, y: 0 }, null, null, MOUSE_REACH, [near])?.name).toBe("Base de enchufe");
    expect(tapNear(example, eye, corner, { x: 0, y: 0 })?.kind).toBe("corner");
    // La misma esquina, desde la cocina: hay dos paredes en medio.
    const other = tapNear(example, standing(1, 7, corner), corner, { x: 0, y: 0 });
    if (other) expect(Math.hypot(other.x - corner.x, other.z - corner.z)).toBeGreaterThan(0.5);
  });

  it("lejos de todo, vale el sitio exacto que se toca", () => {
    const spot = at(8, 6.7, 0);
    const hit: SurfacePoint = { ...spot, kind: "floor", name: "Suelo", floorIndex: 0, normal: null };
    const eye = standing(8, 5.2, spot);
    expect(tapNear(example, eye, spot, { x: 0, y: 0 }, null, hit)).toEqual({ ...spot, kind: "floor", name: "Suelo", floorIndex: 0 });
    expect(tapNear(example, eye, spot, { x: 0, y: 0 })).toBeNull();
  });

  it("con el corte puesto se mide por donde corta y no se pega a lo que no se ve", () => {
    const cut: Model = { ...example, floor: { ...floor, cut: 1.2 } };
    const top = at(0.075, 8.525, 2.5);
    expect(tapNear(cut, standing(1.7, 6.2, top), top, { x: 0, y: 0 })?.kind).not.toBe("corner");
    const edge = at(0.075, 8.525, 1.2);
    const found = tapNear(cut, standing(1.7, 6.2, edge), edge, { x: 2, y: 1 })!;
    expect(found.kind).toBe("corner");
    expect(found.y - floor.base).toBeCloseTo(1.2, 6);
  });

  it("no se queda pegado al primer punto", () => {
    const start: MeasurePoint = { ...at(0.075, 8.525, 0), kind: "corner", name: "Esquina", floorIndex: 0 };
    const found = tapNear(example, standing(1.7, 6.2, start), start, { x: 1, y: 1 }, start);
    if (found) expect(measureOf({ a: start, b: found }).straight).toBeGreaterThan(0.004);
  });

  it("en planta y en alzado se mide lo que se ve", () => {
    const a: MeasurePoint = { x: 0, y: 1.1, z: 0, kind: "mechanism", name: "Interruptor", floorIndex: 0 };
    const b: MeasurePoint = { x: 3, y: 2.5, z: 4, kind: "corner", name: "Esquina", floorIndex: 0 };
    const flat = { a: flatten(a, null, { plan: 0 }), b: flatten(b, a, { plan: 0 }) };
    expect(measureOf(flat)).toEqual({ straight: 5, horizontal: 5, vertical: 0 });
    // De frente (se mira hacia −Z): el fondo no cuenta.
    const front = { a, b: flatten(b, a, { depth: { x: 0, z: -1 } }) };
    expect(measureOf(front).horizontal).toBeCloseTo(3, 9);
    expect(measureOf(front).vertical).toBeCloseTo(1.4, 9);
  });

  it("en planos al azar, vistos en planta, de esquina a esquina mide lo que mide el plano", () => {
    let measured = 0;
    for (let seed = 3; seed < 240; seed += 23) {
      const model = modelOf(writeDxf(generatePlan(randomPlanSpec(seed)).drawing));
      const { corners, base } = model.floor;
      expect(corners.length).toBeGreaterThan(7);
      // Vista en planta a 100 píxeles por metro.
      const tap = (corner: { x: number; z: number }, from: MeasurePoint | null) => {
        const cursor = { x: corner.x * 100 + 2, y: corner.z * 100 - 1.5 };
        const view: SnapView = { origin: { x: cursor.x / 100, y: 50, z: cursor.y / 100 }, direction: { x: 0, y: -1, z: 0 }, project: (point) => ({ x: point.x * 100, y: point.z * 100 }), visible: () => true };
        return flatten(snapAt(view, cursor, MOUSE_REACH, null, [model.floor], [], from)!, from, { plan: base });
      };
      // Sin otra esquina a menos de 8 cm: a esta escala, el dedo no las distingue.
      const alone = corners.filter((corner) => corners.every((other) => other === corner || Math.hypot(other.x - corner.x, other.z - corner.z) > 0.08));
      for (let i = 0; i < alone.length; i += 3) {
        const [p, q] = [alone[i], alone[(i * 7 + 3) % alone.length]];
        const known = Math.hypot(p.x - q.x, p.z - q.z);
        if (known < 0.4) continue;
        const a = tap(p, null);
        expect(Math.abs(measureOf({ a, b: tap(q, a) }).straight - known)).toBeLessThan(0.02);
        measured++;
      }
    }
    expect(measured).toBeGreaterThan(60);
  }, 30_000);
});

describe("dibujo de las cotas", () => {
  /** Vista de frente a 100 píxeles por metro. */
  const view: MeasureView = {
    width: 600,
    height: 400,
    point: (point) => ({ x: point.x * 100, y: 400 - point.y * 100 }),
    segment: (a, b) => [
      { x: a.x * 100, y: 400 - a.y * 100 },
      { x: b.x * 100, y: 400 - b.y * 100 },
    ],
  };
  const point = (x: number, y: number, kind: MeasurePoint["kind"] = "corner"): MeasurePoint => ({ x, y, z: 0, kind, name: "Esquina", floorIndex: 0 });
  const box = ({ x, y, width, height }: { x: number; y: number; width: number; height: number }) => ({ left: x - width / 2, right: x + width / 2, top: y - height / 2, bottom: y + height / 2 });

  it("una inclinada lleva sus dos catetos y ninguna etiqueta pisa a otra", () => {
    const drawing = layoutMeasures(view, { measures: [{ a: point(1, 0.5), b: point(5, 3.5) }], pending: null, preview: null });
    expect(drawing.lines.map((line) => line.leg)).toEqual([false, true, true]);
    expect(drawing.labels.map((label) => label.text)).toEqual(["5,00 m", "4,00 m", "3,00 m"]);
    expect(drawing.marks).toHaveLength(2);
    const boxes = drawing.labels.map(box);
    boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => expect(a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top).toBe(false)));
  });

  it("una recta no los lleva, y la que se está poniendo se enseña hasta el cursor", () => {
    expect(layoutMeasures(view, { measures: [{ a: point(1, 1), b: point(5, 1) }], pending: null, preview: null }).lines).toHaveLength(1);
    const live = layoutMeasures(view, { measures: [], pending: point(1, 1), preview: point(2, 1, "floor") });
    expect(live.labels.map((label) => label.text)).toEqual(["1,00 m"]);
    expect(live.marks.map((mark) => [mark.ghost, mark.exact])).toEqual([
      [false, true],
      [true, false],
    ]);
  });

  it("la etiqueta no se sale de la vista aunque la cota siga por fuera", () => {
    const { labels } = layoutMeasures(view, { measures: [{ a: point(4, 2), b: point(40, 2) }], pending: null, preview: null });
    expect(labels).toHaveLength(1);
    expect(box(labels[0]).right).toBeLessThanOrEqual(600);
    expect(box(labels[0]).left).toBeGreaterThanOrEqual(400);
  });
});
