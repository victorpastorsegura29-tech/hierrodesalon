// Qué hay debajo del dedo o del ratón en el cuadro en 3D. Se calcula con las
// medidas de las piezas proyectadas en la pantalla, sin leer nada de la tarjeta
// gráfica: así se prueba sin navegador (tests/cuadro/tocar3d.test.ts).

import type { Point3 } from "@/lib/cuadro/encaminado";
import { MM, type Scene3D } from "@/lib/cuadro/escena3d";

/** Lo que se ve: con la puerta cerrada, con la tapa puesta o sin tapa. */
export type PanelView = "puerta" | "tapa" | "abierto";

export type Target =
  | { kind: "terminal" | "lever" | "test" | "push" | "device" | "outlet" | "lamp"; id: string }
  | { kind: "wire"; index: number }
  | { kind: "door" };

/** Un punto del cuadro en la pantalla: dónde cae, y cuántos píxeles ocupa allí un milímetro. */
export interface Projected {
  x: number;
  y: number;
  scale: number;
}

export interface LeverBox {
  id: string;
  x: number;
  y: number;
  half: number;
}

export interface PickInput {
  scene: Scene3D;
  levers: readonly LeverBox[];
  tests: ReadonlyArray<{ id: string; x: number; y: number }>;
  /** Placas de debajo de la caja. */
  plate: { y: number; half: number; z: number };
  /** Eje de cada cable puesto; `null` si no se ha podido trazar. */
  wires: ReadonlyArray<{ points: readonly Point3[]; radius: number } | null>;
  view: PanelView;
  /** Hay una borna cogida: lo que se busca es la otra. */
  wiring: boolean;
  /** Posición de la cámara, en milímetros. */
  camera: Point3;
  project: (point: Point3) => Projected | null;
}

/** Holgura alrededor de cada cosa: más con el dedo que con el ratón. */
export interface Reach {
  terminal: number;
  control: number;
  wire: number;
}

export const MOUSE_REACH: Reach = { terminal: 11, control: 3, wire: 5 };
export const TOUCH_REACH: Reach = { terminal: 24, control: 8, wire: 13 };

/** Radio de una borna con su collar, y el de la punta de un conductor que sale de un tubo. */
const SCREW_RADIUS = 4.4;
const TIP_RADIUS = 2.4;
/** Alto de la mitad del hueco de una palanca. */
const LEVER_HALF_HEIGHT = 11;
const TEST_HALF = 5;

/** Si un tramo de la cámara a un punto atraviesa una caja recta antes de llegar. */
function crosses(camera: Point3, point: Point3, low: Point3, high: Point3): boolean {
  let [enter, leave] = [0, 1];
  for (let axis = 0; axis < 3; axis++) {
    const run = point[axis] - camera[axis];
    if (Math.abs(run) < 1e-9) {
      if (camera[axis] <= low[axis] || camera[axis] >= high[axis]) return false;
      continue;
    }
    const [a, b] = [(low[axis] - camera[axis]) / run, (high[axis] - camera[axis]) / run];
    enter = Math.max(enter, Math.min(a, b));
    leave = Math.min(leave, Math.max(a, b));
    if (enter >= leave) return false;
  }
  return true;
}

/** Si algún aparato, la pletina o una pared de la caja tapa un punto desde donde está la cámara. */
export function isHidden(scene: Scene3D, camera: Point3, point: Point3): boolean {
  const { box, bar } = scene;
  // Se separa un poco de su propia pieza: el tornillo está sobre la cara del aparato
  const run = Math.hypot(camera[0] - point[0], camera[1] - point[1], camera[2] - point[2]) || 1;
  const near = [0, 1, 2].map((axis) => point[axis] + ((camera[axis] - point[axis]) / run) * 1.2) as unknown as Point3;
  const half = MM.deviceHeight / 2;
  const window = MM.window / 2;
  for (const item of scene.devices) {
    if (crosses(camera, near, [item.x0, item.y - half, 16], [item.x1, item.y + half, MM.shoulder])) return true;
    if (crosses(camera, near, [item.x0, item.y - window, MM.shoulder], [item.x1, item.y + window, MM.nose])) return true;
  }
  if (crosses(camera, near, [bar.x0, bar.bottom, bar.back], [bar.x1, bar.top, bar.front])) return true;
  const { wall, cover } = MM;
  const [left, right, bottom, top] = [box.left, box.right, box.bottom, box.top];
  return (
    crosses(camera, near, [left - wall, bottom, 0], [left, top, cover]) ||
    crosses(camera, near, [right, bottom, 0], [right + wall, top, cover]) ||
    crosses(camera, near, [left, top, 0], [right, top + wall, cover]) ||
    crosses(camera, near, [left, bottom - wall, 0], [right, bottom, cover])
  );
}

/** Distancia de un punto a un tramo de la pantalla. */
function segmentDistance(x: number, y: number, a: Projected, b: Projected): { distance: number; at: number } {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const length = dx * dx + dy * dy;
  const at = length > 0 ? Math.min(1, Math.max(0, ((x - a.x) * dx + (y - a.y) * dy) / length)) : 0;
  return { distance: Math.hypot(x - a.x - dx * at, y - a.y - dy * at), at };
}

/** Si un punto de la pantalla cae dentro de un rectángulo del cuadro visto de lado. */
function insideFace(x: number, y: number, corners: ReadonlyArray<Projected | null>): boolean {
  let sign = 0;
  for (let at = 0; at < corners.length; at++) {
    const [a, b] = [corners[at], corners[(at + 1) % corners.length]];
    if (!a || !b) return false;
    const side = Math.sign((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x));
    if (side === 0) continue;
    if (sign !== 0 && side !== sign) return false;
    sign = side;
  }
  return true;
}

const facePoints = (x0: number, x1: number, y0: number, y1: number, z: number): Point3[] => [
  [x0, y0, z],
  [x1, y0, z],
  [x1, y1, z],
  [x0, y1, z],
];

interface Control {
  target: Target;
  score: number;
  /** Se ha tocado la pieza, no su alrededor. */
  on: boolean;
}

/** Borna, palanca, botón o pulsador más cercano al dedo, o `null`. */
function pickControl(input: PickInput, x: number, y: number, reach: Reach): Control | null {
  const { scene, project, view, camera } = input;
  let best = null as Control | null;
  // Cada cosa se mide con su propio tamaño: 0 en su centro y 1 en el borde de lo que se admite
  const offer = (target: Target, score: number, on = true) => {
    if (score <= 1 && (!best || score < best.score)) best = { target, score, on };
  };
  for (const lever of input.levers) {
    const at = project([lever.x, lever.y, MM.lever - 4]);
    if (at) offer({ kind: "lever", id: lever.id }, Math.max(Math.abs(x - at.x) / (lever.half * at.scale + reach.control), Math.abs(y - at.y) / (LEVER_HALF_HEIGHT * at.scale + reach.control)));
  }
  for (const test of input.tests) {
    const at = project([test.x, test.y, MM.nose + 3]);
    if (at) offer({ kind: "test", id: test.id }, Math.max(Math.abs(x - at.x), Math.abs(y - at.y)) / (TEST_HALF * at.scale + reach.control));
  }
  for (const outlet of scene.outlets) {
    if (outlet.kind !== "push") continue;
    const at = project([outlet.x, input.plate.y, input.plate.z]);
    if (at) offer({ kind: "push", id: outlet.id }, Math.max(Math.abs(x - at.x), Math.abs(y - at.y)) / (input.plate.half * at.scale + reach.control));
  }
  if (view === "abierto")
    for (const terminal of Object.values(scene.terminals)) {
      const at = project(terminal.face);
      if (!at) continue;
      const far = Math.hypot(x - at.x, y - at.y);
      const radius = (terminal.kind === "outlet" || terminal.kind === "arrival" ? TIP_RADIUS : SCREW_RADIUS) * at.scale;
      const score = far / Math.max(radius, reach.terminal);
      if (score <= 1 && (!best || score < best.score) && !isHidden(scene, camera, terminal.face)) offer({ kind: "terminal", id: terminal.id }, score, far <= radius);
    }
  return best;
}

/** Cable más cercano al dedo; entre dos igual de cerca, el de delante. `on`: se ha tocado el cable, no su alrededor. */
function pickWire(input: PickInput, x: number, y: number, reach: Reach): { index: number; on: boolean } | null {
  let best: { index: number; on: boolean } | null = null;
  let bestScore = Infinity;
  input.wires.forEach((wire, index) => {
    if (!wire) return;
    let before = input.project(wire.points[0]);
    for (let at = 1; at < wire.points.length; at++) {
      const after = input.project(wire.points[at]);
      if (before && after) {
        const { distance, at: share } = segmentDistance(x, y, before, after);
        const half = (wire.radius * (before.scale + after.scale)) / 2;
        const over = distance - half;
        if (over <= reach.wire) {
          const [a, b] = [wire.points[at - 1], wire.points[at]];
          const point = [0, 1, 2].map((axis) => a[axis] + (b[axis] - a[axis]) * share) as unknown as Point3;
          // Encima del cable cuenta la profundidad; al lado, la distancia
          const score = Math.max(0, over) * 10 - point[2] / 100;
          if (score < bestScore && !isHidden(input.scene, input.camera, point)) {
            bestScore = score;
            best = { index, on: over <= 0.5 };
          }
        }
      }
      before = after;
    }
  });
  return best;
}

export function pickTarget(input: PickInput, x: number, y: number, reach: Reach): Target | null {
  const { scene, project, view, plate } = input;
  const inside = (x0: number, x1: number, y0: number, y1: number, z: number) => insideFace(x, y, facePoints(x0, x1, y0, y1, z).map(project));
  const { box } = scene;
  if (view === "puerta" && inside(box.left, box.right, box.bottom, box.top, MM.door)) return { kind: "door" };
  const control = pickControl(view === "puerta" ? { ...input, levers: [], tests: [] } : input, x, y, reach);
  if (control && (control.on || input.wiring)) return control.target;
  // Al lado de una borna, pero justo encima de un cable: es el cable
  const wire = view === "abierto" ? pickWire(input, x, y, reach) : null;
  if (wire && (wire.on || !control)) return { kind: "wire", index: wire.index };
  if (control) return control.target;
  for (const outlet of scene.outlets) {
    if (outlet.kind === "push" || !inside(outlet.x - plate.half, outlet.x + plate.half, plate.y - plate.half, plate.y + plate.half, plate.z)) continue;
    return outlet.circuit ? { kind: "outlet", id: outlet.circuit.id } : { kind: "lamp", id: outlet.id };
  }
  if (view === "puerta") return null;
  const half = view === "abierto" ? MM.deviceHeight / 2 : MM.window / 2;
  for (const item of scene.devices) if (inside(item.x0, item.x1, item.y - half, item.y + half, view === "abierto" ? MM.shoulder : MM.nose)) return { kind: "device", id: item.device.id };
  return null;
}
