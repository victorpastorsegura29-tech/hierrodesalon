// Medir sobre el modelo: a qué se pega cada toque y cuánto mide cada cota.
//
// Un toque cae a unos píxeles de lo que se quiere medir. Aquí se busca lo que
// hay cerca, por orden: un mecanismo, una esquina, el punto que queda justo
// enfrente (en perpendicular, debajo o a la misma altura del primero), el canto
// de un muro y, si no hay nada, el sitio exacto de la pared, el suelo o el
// techo. Las esquinas salen de las caras de los muros, que llevan la medida del
// plano: por eso una cota entre dos esquinas mide lo que mide el plano.
//
// No usa three.js ni la página: solo cuentas, para poder probarlas.

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** A qué se ha pegado un punto. */
export type SnapKind = "mechanism" | "corner" | "aligned" | "edge" | "wall" | "floor" | "ceiling" | "tube";

/** Punto de una cota, en el mundo y sin separar las plantas (Y hacia arriba). */
export interface MeasurePoint extends Vec3 {
  kind: SnapKind;
  /** Cómo se nombra: «Esquina», «Suelo», «Base de enchufe 16 A»… */
  name: string;
  floorIndex: number;
}

/** Pared, suelo o techo que hay justo debajo del cursor. */
export interface SurfacePoint extends Vec3 {
  kind: "wall" | "floor" | "ceiling" | "tube";
  name: string;
  floorIndex: number;
  /** Hacia dónde mira la pared. */
  normal: { x: number; z: number } | null;
}

/** Vértice vertical de los muros: dónde está y a qué alturas (desde el suelo) tiene un canto. */
export interface WallCorner {
  x: number;
  z: number;
  heights: number[];
}

/** Lo de una planta que hace falta para buscar a qué pegarse. */
export interface SnapFloor {
  floorIndex: number;
  /** Suelo de la planta en el mundo, y cuánto ha subido al separarlas. */
  base: number;
  lift: number;
  /** Altura del corte desde su suelo (`Infinity` sin corte). */
  cut: number;
  ceiling: number;
  /** Caras de muro: ax, az, bx, bz, desde, hasta, tipo, nx, nz (ver `FloorBase.faces`). */
  faces: Float32Array;
  corners: readonly WallCorner[];
}

export interface NamedPoint extends Vec3 {
  name: string;
  floorIndex: number;
  /** Medio lado del símbolo o del aparato en la pantalla. */
  radiusPx: number;
}

/** Cómo se ve la escena desde la cámara. */
export interface SnapView {
  /** Rayo del cursor. */
  origin: Vec3;
  direction: Vec3;
  /** Punto de una planta en píxeles, o `null` si queda detrás de la cámara. */
  project: (point: Vec3, floorIndex: number) => { x: number; y: number } | null;
  /** `false` si una pared o el suelo lo tapan. */
  visible: (point: Vec3, floorIndex: number) => boolean;
}

export interface SnapReach {
  /** Píxeles a los que se pega a un punto (mecanismo, esquina o alineado) y a un canto. */
  point: number;
  edge: number;
}

/** Con el ratón se acierta más que con el dedo. */
export const MOUSE_REACH: SnapReach = { point: 11, edge: 7 };
export const TOUCH_REACH: SnapReach = { point: 24, edge: 15 };

/** Dos puntas de cara a menos de esto son la misma esquina. */
const SAME_CORNER_M = 0.004;
const SAME_HEIGHT_M = 0.002;
/** Coseno a partir del cual dos caras son la misma pared que sigue. */
const STRAIGHT_COS = 0.9995;
/** Lo que se penaliza, en píxeles, cada clase de sitio: a igual distancia gana el primero. */
const BIAS: Record<"mechanism" | "corner" | "aligned" | "edge", number> = { mechanism: 0, corner: 1, aligned: 3, edge: 100 };
/** Lo que se perdona, en píxeles, a la esquina que está justo encima o debajo del primer punto: medir una altura es lo más normal. */
const PLUMB_BONUS_PX = 7;
const PLUMB_M = 0.003;
/** Dos puntos a menos de esto no son una cota. */
export const MIN_MEASURE_M = 0.005;

const FACE_STRIDE = 9;

interface CornerEnd {
  dx: number;
  dz: number;
  from: number;
  to: number;
}

/**
 * Esquinas de los muros de una planta. Una pared sale partida en trozos: la
 * junta entre dos trozos seguidos de la misma pared no es una esquina.
 */
export function cornersOf(faces: Float32Array): WallCorner[] {
  const cellOf = (value: number) => Math.round(value / 0.01);
  const groups = new Map<string, Array<{ x: number; z: number; ends: CornerEnd[] }>>();
  const all: Array<{ x: number; z: number; ends: CornerEnd[] }> = [];
  const groupAt = (x: number, z: number) => {
    const cx = cellOf(x);
    const cz = cellOf(z);
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        const found = groups.get(`${cx + i},${cz + j}`)?.find((group) => Math.hypot(group.x - x, group.z - z) < SAME_CORNER_M);
        if (found) return found;
      }
    }
    const group = { x, z, ends: [] as CornerEnd[] };
    const key = `${cx},${cz}`;
    const list = groups.get(key);
    if (list) list.push(group);
    else groups.set(key, [group]);
    all.push(group);
    return group;
  };
  for (let i = 0; i < faces.length; i += FACE_STRIDE) {
    const [ax, az, bx, bz, from, to] = [faces[i], faces[i + 1], faces[i + 2], faces[i + 3], faces[i + 4], faces[i + 5]];
    const length = Math.hypot(bx - ax, bz - az);
    if (length < 1e-6 || to - from < SAME_HEIGHT_M) continue;
    const dx = (bx - ax) / length;
    const dz = (bz - az) / length;
    groupAt(ax, az).ends.push({ dx, dz, from, to });
    groupAt(bx, bz).ends.push({ dx: -dx, dz: -dz, from, to });
  }
  const corners: WallCorner[] = [];
  for (const { x, z, ends } of all) {
    const goesOn = ends.every((end) =>
      ends.some((other) => end.dx * other.dx + end.dz * other.dz < -STRAIGHT_COS && Math.abs(end.from - other.from) < SAME_HEIGHT_M && Math.abs(end.to - other.to) < SAME_HEIGHT_M),
    );
    const oneLine = ends.every((end) => Math.abs(end.dx * ends[0].dx + end.dz * ends[0].dz) > STRAIGHT_COS);
    if (goesOn && oneLine) continue;
    const heights: number[] = [];
    for (const end of ends) for (const height of [end.from, end.to]) if (!heights.some((known) => Math.abs(known - height) < SAME_HEIGHT_M)) heights.push(height);
    corners.push({ x, z, heights: heights.sort((a, b) => a - b) });
  }
  return corners;
}

interface Candidate {
  point: MeasurePoint;
  /** Píxeles hasta el cursor, con la penalización de su clase. */
  score: number;
}

/** Nombre del canto horizontal de un muro según su altura. */
function edgeName(height: number, floor: SnapFloor): string {
  if (height < SAME_HEIGHT_M) return "Encuentro con el suelo";
  if (height > floor.ceiling - 0.01) return "Encuentro con el techo";
  return "Canto";
}

/** Punto del tramo a–b más cercano al rayo del cursor (0–1 a lo largo). */
function closestToRay(view: SnapView, a: Vec3, b: Vec3): number {
  const [ux, uy, uz] = [b.x - a.x, b.y - a.y, b.z - a.z];
  const [wx, wy, wz] = [a.x - view.origin.x, a.y - view.origin.y, a.z - view.origin.z];
  const d = view.direction;
  const uu = ux * ux + uy * uy + uz * uz;
  const ud = ux * d.x + uy * d.y + uz * d.z;
  const uw = ux * wx + uy * wy + uz * wz;
  const dw = d.x * wx + d.y * wy + d.z * wz;
  const denominator = uu - ud * ud;
  if (denominator < 1e-12) return 0;
  return Math.min(1, Math.max(0, (ud * dw - uw) / denominator));
}

/**
 * A qué se pega un toque. `hit` es lo que hay justo debajo (o `null` en el
 * vacío) y `from`, el primer punto de la cota si ya se ha puesto.
 */
export function snapAt(
  view: SnapView,
  cursor: { x: number; y: number },
  reach: SnapReach,
  hit: SurfacePoint | null,
  floors: readonly SnapFloor[],
  mechanisms: readonly NamedPoint[],
  from: MeasurePoint | null,
): MeasurePoint | null {
  const candidates: Candidate[] = [];
  const consider = (point: Vec3, kind: "mechanism" | "corner" | "aligned" | "edge", name: string, floorIndex: number, limit: number, slack = 0) => {
    const screen = view.project(point, floorIndex);
    if (!screen) return;
    const gap = Math.hypot(screen.x - cursor.x, screen.y - cursor.y);
    if (gap > limit) return;
    const plumb = kind === "corner" && from !== null && Math.hypot(point.x - from.x, point.z - from.z) < PLUMB_M ? PLUMB_BONUS_PX : 0;
    candidates.push({ point: { x: point.x, y: point.y, z: point.z, kind, name, floorIndex }, score: Math.max(0, gap - slack) + BIAS[kind] - plumb });
  };
  for (const item of mechanisms) consider(item, "mechanism", item.name, item.floorIndex, Math.max(reach.point, item.radiusPx), item.radiusPx);

  for (const floor of floors) {
    const { base, lift, cut, floorIndex, faces } = floor;
    // Esquinas: sus vértices y, a lo alto, el canto.
    for (const corner of floor.corners) {
      const heights = corner.heights.filter((height) => height <= cut + SAME_HEIGHT_M);
      if (heights.length === 0) continue;
      const top = corner.heights[corner.heights.length - 1];
      if (top > cut + SAME_HEIGHT_M) heights.push(cut);
      for (const height of heights) consider({ x: corner.x, y: base + height, z: corner.z }, "corner", "Esquina", floorIndex, reach.point);
      const low = base + heights[0];
      const high = base + heights[heights.length - 1];
      if (high - low < SAME_HEIGHT_M) continue;
      const t = closestToRay(view, { x: corner.x, y: low + lift, z: corner.z }, { x: corner.x, y: high + lift, z: corner.z });
      consider({ x: corner.x, y: low + (high - low) * t, z: corner.z }, "edge", "Esquina", floorIndex, reach.edge);
      if (from && from.y > low && from.y < high) consider({ x: corner.x, y: from.y, z: corner.z }, "aligned", "Esquina, a la misma altura", floorIndex, reach.point);
    }
    // Cantos de las caras: abajo, arriba (o por donde corta) y los de los huecos.
    for (let i = 0; i < faces.length; i += FACE_STRIDE) {
      const [ax, az, bx, bz, bottom, top] = [faces[i], faces[i + 1], faces[i + 2], faces[i + 3], faces[i + 4], faces[i + 5]];
      if (bottom >= cut) continue;
      for (const height of [bottom, Math.min(top, cut)]) {
        const y = base + height;
        const t = closestToRay(view, { x: ax, y: y + lift, z: az }, { x: bx, y: y + lift, z: bz });
        const [dx, dz] = [bx - ax, bz - az];
        consider({ x: ax + dx * t, y, z: az + dz * t }, "edge", edgeName(height, floor), floorIndex, reach.edge);
        if (!from) continue;
        // El pie de la perpendicular desde el primer punto.
        const along = ((from.x - ax) * dx + (from.z - az) * dz) / (dx * dx + dz * dz);
        if (along > 0 && along < 1) consider({ x: ax + dx * along, y, z: az + dz * along }, "aligned", `${edgeName(height, floor)}, en perpendicular`, floorIndex, reach.point);
      }
    }
  }

  // Lo que queda enfrente del primer punto en la pared, el suelo o el techo que se toca.
  if (from && hit) {
    if (hit.kind === "floor" || hit.kind === "ceiling") {
      consider({ x: from.x, y: hit.y, z: from.z }, "aligned", hit.kind === "floor" ? "Suelo, justo debajo" : "Techo, justo encima", hit.floorIndex, reach.point);
    } else if (hit.kind === "wall" && hit.normal) {
      const { normal } = hit;
      const gap = (from.x - hit.x) * normal.x + (from.z - hit.z) * normal.z;
      if (Math.abs(gap) > MIN_MEASURE_M) {
        const foot = { x: from.x - normal.x * gap, y: from.y, z: from.z - normal.z * gap };
        consider(foot, "aligned", "Pared, en perpendicular", hit.floorIndex, reach.point);
      } else {
        // En la misma pared: a la misma altura o en la misma vertical.
        consider({ x: hit.x, y: from.y, z: hit.z }, "aligned", "Pared, a la misma altura", hit.floorIndex, reach.edge);
        consider({ x: from.x, y: hit.y, z: from.z }, "aligned", "Pared, en vertical", hit.floorIndex, reach.edge);
      }
    }
  }

  candidates.sort((a, b) => a.score - b.score);
  for (const { point } of candidates) {
    if (from && Math.hypot(point.x - from.x, point.y - from.y, point.z - from.z) < MIN_MEASURE_M) continue;
    if (view.visible(point, point.floorIndex)) return point;
  }
  return hit ? { x: hit.x, y: hit.y, z: hit.z, kind: hit.kind, name: hit.name, floorIndex: hit.floorIndex } : null;
}

export interface Measure {
  a: MeasurePoint;
  b: MeasurePoint;
}

/** Metros en línea recta, en horizontal y en vertical. */
export function measureOf({ a, b }: Measure): { straight: number; horizontal: number; vertical: number } {
  const horizontal = Math.hypot(b.x - a.x, b.z - a.z);
  const vertical = Math.abs(b.y - a.y);
  return { straight: Math.hypot(horizontal, vertical), horizontal, vertical };
}

/** Por debajo de esto una cota es del todo horizontal o vertical (medio centímetro). */
export const FLAT_M = 0.005;

/** `true` si la cota va inclinada: entonces se enseñan también sus dos catetos. */
export const isSlanted = (measure: Measure): boolean => {
  const { horizontal, vertical } = measureOf(measure);
  return horizontal >= FLAT_M && vertical >= FLAT_M;
};

/**
 * Vista plana: lo que se mide es lo que se ve. En planta los dos puntos van al
 * suelo, y en un alzado, los dos a la misma profundidad (`depth` es hacia dónde
 * se mira).
 */
export function flatten(point: MeasurePoint, from: MeasurePoint | null, view: { plan: number } | { depth: { x: number; z: number } } | null): MeasurePoint {
  if (!view) return point;
  if ("plan" in view) return { ...point, y: view.plan };
  if (!from) return point;
  const { depth } = view;
  const gap = (point.x - from.x) * depth.x + (point.z - from.z) * depth.z;
  return { ...point, x: point.x - depth.x * gap, z: point.z - depth.z * gap };
}
