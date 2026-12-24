// Por dónde va cada cable en el cuadro en tres dimensiones.
//
// El trazado es el de encaminado.ts, el mismo del esquema. Aquí, además, los
// tramos verticales van por delante y los horizontales por detrás: así se
// cruzan sin tocarse, como en un cuadro bien peinado.
//
// El cableado completo del reparto (`autoWire`) tiene su sitio reservado desde
// el principio, elegido para que los cables se crucen lo menos posible. Un
// cable de ese reparto va siempre por el mismo sitio, se ponga cuando se
// ponga. Los demás buscan hueco entre los que ya hay.

import { autoWire } from "./cablear";
import { Router, routesFrom, type Point3, type Route3D, type RouteField, type RouteWires, type WireEnds } from "./encaminado";
import { buildScene, MM, PLANE, type Scene3D, type Slack } from "./escena3d";
import type { ExtraItem, Panel } from "./modelo";
import { circuitSection, drawnSection } from "./secciones";

/** Planos de los tramos horizontales, del de delante al del fondo. */
const LANE_PLANES = [32, 27.6, 23.2, 18.8, 14.4, 10] as const;
/** Junto a los tubos, el segundo plano es el de las tierras: se salta. */
const EARTH_LANE_PLANES = [32, 23.2, 18.8, 14.4, 10] as const;
/** Planos de los tramos que pasan de una fila a otra. */
const RISER_PLANES = [PLANE.up, PLANE.down, 53, 60] as const;
/** Aire entre dos cables. */
const GAP = 0.5;
/** Lo que puede crecer una banda para que todos sus cables se vean en un solo plano, y cada lateral para que quepan los que bajan. */
const MAX_GROWTH = 100;
const SIDE_STEP = 10;
const MAX_SIDE_GROWTH = 40;
/** Lo que sale recto de la borna antes de doblar. */
const EXIT = 9;

// ---------------------------------------------------------------------------
// Grueso de los cables
// ---------------------------------------------------------------------------

/** Radio por fuera de un cable de cobre con aislamiento de PVC, en mm (medidas habituales redondeadas). */
const RADIUS_BY_SECTION: ReadonlyArray<readonly [sectionMm2: number, radius: number]> = [
  [1.5, 1.45],
  [2.5, 1.75],
  [4, 2.05],
  [6, 2.35],
  [10, 2.8],
  [16, 3.3],
];

const radiusOf = (sectionMm2: number) => (RADIUS_BY_SECTION.find(([section]) => section >= sectionMm2) ?? RADIUS_BY_SECTION[RADIUS_BY_SECTION.length - 1])[1];

function wireRadius(panel: Panel, scene: Scene3D, wire: WireEnds): number {
  const radius = radiusOf(drawnSection(panel, wire));
  const ends = [wire.a, wire.b];
  // El de un circuito va solo en su borna, menos en el puente de arriba del PIA
  if (circuitSection(panel, wire) !== null && !ends.some((id) => panel.terminals[id]?.side === "top")) return radius;
  // En cada borna caben dos cables: ninguno se dibuja más grueso de lo que le toca
  return Math.min(radius, ...ends.map((id) => scene.terminals[id]).filter((terminal) => terminal !== undefined).map((terminal) => (terminal.kind === "device" ? terminal.room / 4 - 0.12 : 3.6)));
}

// ---------------------------------------------------------------------------
// Dónde va cada uno
// ---------------------------------------------------------------------------

/** Por dónde pueden ir los cables: una zona por banda y, al final, la que queda entre los tubos y la pletina. */
function fieldOf(scene: Scene3D): RouteField {
  const last = scene.bands.length - 1;
  const row = scene.rows[0];
  const regions = [
    ...scene.bands.map((band, index) => ({ bottom: index === last ? scene.bar.top + 4 : band.bottom + EXIT, top: band.top - EXIT, planes: LANE_PLANES })),
    { bottom: MM.stubEarth + 6, top: scene.bar.bottom - 7.5, planes: EARTH_LANE_PLANES },
  ];
  return {
    terminals: scene.terminals,
    open: scene.rows.map((item) => item.free),
    regions,
    earth: scene.bands.map((_, index) => (index === last ? regions.length - 1 : -1)),
    sides: [{ id: "left", x0: scene.box.left + 0.8, x1: row.x0 - 2, inner: "right" }],
    right: { id: "right", x0: row.x1 + 2, x1: scene.box.right - 0.8, inner: "left" },
    riserPlanes: RISER_PLANES,
    gap: GAP,
  };
}

export interface Panel3D {
  scene: Scene3D;
  /** Recorrido de cada cable, en el mismo orden. `null` si alguna de sus bornas no está en el cuadro. */
  route: RouteWires;
}

/**
 * Monta el cuadro en tres dimensiones y reserva el sitio de los cables de su
 * reparto. Si no caben a la vista, la caja se hace un poco más ancha o las
 * filas se separan un poco más.
 */
export function buildPanel3D(panel: Panel, extras: readonly ExtraItem[], breakerModules: 1 | 2 = 1): Panel3D {
  const reference = autoWire(panel, extras);
  const attempt = (slack: Slack) => {
    const scene = buildScene(panel, breakerModules, slack);
    const router = new Router(fieldOf(scene), (wire) => wireRadius(panel, scene, wire));
    return { slack, scene, router, solved: router.solve(reference) };
  };
  let best = attempt({ bands: [], side: 0 });
  // Primero, el ancho; con los cables ya en su sitio se ve cuánto falta de alto
  for (let side = SIDE_STEP; best.solved.tight.size > 0 && side <= MAX_SIDE_GROWTH; side += SIDE_STEP) best = attempt({ bands: [], side });
  const bands = best.scene.bands.map((_, index) => Math.min(MAX_GROWTH, Math.ceil(best.solved.missing[index])));
  if (bands.some((extra) => extra > 0)) best = attempt({ ...best.slack, bands });
  const { scene, router, solved } = best;
  return { scene, route: routesFrom(router, solved.plans) };
}

// ---------------------------------------------------------------------------
// Curvas
// ---------------------------------------------------------------------------

const mix = (a: Point3, b: Point3, t: number): Point3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const distance = (a: Point3, b: Point3) => Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);

/** Radio con el que se dobla un cable (los gruesos doblan más abierto). */
const bendOf = (radius: number) => 5.5 + radius * 1.4;

function bezier(p0: Point3, p1: Point3, p2: Point3, p3: Point3, t: number): Point3 {
  const u = 1 - t;
  const [a, b, c, d] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
  return [a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0], a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1], a * p0[2] + b * p1[2] + c * p2[2] + d * p3[2]];
}

/**
 * Puntos del eje del cable con las esquinas dobladas. En cada codo el cable
 * gira y cambia de plano a la vez, como al peinarlo a mano.
 */
export function tracePath(route: Route3D, stepsPerBend = 7): Point3[] {
  const { runs } = route;
  const bend = bendOf(route.radius);
  const lengths = runs.map((run) => distance(run.from, run.to));
  const points: Point3[] = [];
  const push = (point: Point3) => {
    const last = points[points.length - 1];
    if (!last || distance(last, point) > 0.05) points.push(point);
  };
  if (runs.length === 1) {
    const { from, to } = runs[0];
    if (Math.abs(from[2] - to[2]) < 0.2 && Math.abs(from[0] - to[0]) < 0.2) return [from, mix(from, to, 0.5), to];
    // Recto a la vista, pero sale y entra en planos distintos: una curva muy tendida
    const third = (to[1] - from[1]) / 2.6;
    const steps = stepsPerBend * 2;
    return Array.from({ length: steps + 1 }, (_, index) => bezier(from, [from[0], from[1] + third, from[2]], [to[0], to[1] - third, to[2]], to, index / steps));
  }
  push(runs[0].from);
  for (let index = 0; index + 1 < runs.length; index++) {
    const before = runs[index];
    const after = runs[index + 1];
    // Las puntas guardan un trozo recto junto a la borna; los tramos de en medio se reparten entre sus dos codos
    const roomBefore = index === 0 ? Math.max(lengths[index] - 2, lengths[index] * 0.6) : lengths[index] / 2;
    const roomAfter = index + 2 === runs.length ? Math.max(lengths[index + 1] - 2, lengths[index + 1] * 0.6) : lengths[index + 1] / 2;
    const cutBefore = Math.min(bend, roomBefore);
    const cutAfter = Math.min(bend, roomAfter);
    const start = lengths[index] > 0 ? mix(before.to, before.from, cutBefore / lengths[index]) : before.to;
    const end = lengths[index + 1] > 0 ? mix(after.from, after.to, cutAfter / lengths[index + 1]) : after.from;
    push(start);
    const pull = 0.6;
    const p1 = mix(start, before.to, pull);
    const p2 = mix(end, after.from, pull);
    for (let step = 1; step <= stepsPerBend; step++) push(bezier(start, p1, p2, end, step / stepsPerBend));
  }
  push(runs[runs.length - 1].to);
  return points;
}
