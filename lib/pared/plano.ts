// La pared de una foto, como un plano en el espacio: con ella, cada punto de la
// foto tiene su sitio en la pared, en metros, y una pieza puesta ahí sale con su
// tamaño y su inclinación.
//
// Ejes de la cámara, los de three.js: X a la derecha, Y hacia arriba y Z hacia
// quien mira. La cámara está en el origen y mira hacia −Z.

export type Vec3 = readonly [x: number, y: number, z: number];

/** Un punto de la foto, en píxeles desde su esquina de arriba a la izquierda. */
export interface Spot {
  x: number;
  y: number;
}

/** Con qué se hizo la foto. */
export interface Lens {
  width: number;
  height: number;
  /** Distancia focal, en píxeles de la foto. */
  focalPx: number;
}

export interface WallPose {
  /** Hacia dónde queda «arriba» en la habitación, visto desde la cámara. */
  up: Vec3;
  /** Lo que está girada la pared, en radianes: 0, de frente; en positivo, su lado derecho se aleja. */
  turn: number;
  /** Lo lejos que está en el centro de la foto, en metros. */
  depthM: number;
}

export interface WallAxes {
  /** Hacia la derecha, a lo largo de la pared. */
  right: Vec3;
  up: Vec3;
  /** Hacia fuera, hacia quien mira. */
  out: Vec3;
}

/** Focal de la cámara principal de casi todos los móviles (26 mm equivalentes), en tantos por uno del lado largo. */
const PHONE_FOCAL = 0.75;
/** Hasta dónde se puede girar la pared: más allá se ve de canto. */
export const MAX_TURN = (75 * Math.PI) / 180;

export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const scale = (a: Vec3, by: number): Vec3 => [a[0] * by, a[1] * by, a[2] * by];
export const unit = (a: Vec3): Vec3 => scale(a, 1 / (Math.hypot(...a) || 1));

/** `focal`: la que apunta la cámara en la foto, en tantos por uno del lado largo; si no la apunta, la de un móvil. */
export const lensOf = (width: number, height: number, focal: number | null): Lens => ({ width, height, focalPx: (focal ?? PHONE_FOCAL) * Math.max(width, height) });

/** Hacia dónde sale un punto de la foto desde la cámara. */
export const rayOf = ({ width, height, focalPx }: Lens, { x, y }: Spot): Vec3 => [(x - width / 2) / focalPx, (height / 2 - y) / focalPx, -1];

/** Dónde cae en la foto un punto del espacio. */
export const spotOf = ({ width, height, focalPx }: Lens, [x, y, z]: Vec3): Spot => ({ x: width / 2 - (x / z) * focalPx, y: height / 2 + (y / z) * focalPx });

/** Las dos direcciones horizontales de referencia: la que cruza la foto y la que se aleja de la cámara. */
export function level(up: Vec3): { across: Vec3; away: Vec3 } {
  const across = unit([1 - up[0] * up[0], -up[0] * up[1], -up[0] * up[2]]);
  return { across, away: cross(up, across) };
}

export function wallAxes({ up, turn }: Pick<WallPose, "up" | "turn">): WallAxes {
  const { across, away } = level(up);
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  const right: Vec3 = [across[0] * c + away[0] * s, across[1] * c + away[1] * s, across[2] * c + away[2] * s];
  return { right, up, out: cross(right, up) };
}

/** Punto de la pared que se ve en ese punto de la foto. `null`: ahí la pared ya no está. */
export function onWall(lens: Lens, pose: WallPose, spot: Spot): Vec3 | null {
  const { out } = wallAxes(pose);
  const ray = rayOf(lens, spot);
  const facing = dot(ray, out);
  // De canto, un paso en la foto son metros en la pared.
  if (facing > -0.05) return null;
  return scale(ray, (-pose.depthM * out[2]) / facing);
}

/** Metros de pared entre dos puntos de la foto. */
export function metresBetween(lens: Lens, pose: WallPose, a: Spot, b: Spot): number | null {
  const [from, to] = [onWall(lens, pose, a), onWall(lens, pose, b)];
  return from && to ? Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]) : null;
}

/** La pared a la distancia justa para que de un punto a otro haya `metres`. */
export function fitMeasure(lens: Lens, pose: WallPose, a: Spot, b: Spot, metres: number): WallPose | null {
  const now = metresBetween(lens, pose, a, b);
  return now && metres > 0 ? { ...pose, depthM: (pose.depthM * metres) / now } : null;
}

/** Lo que ocupa algo en la pared, en metros, alrededor de un punto. */
export interface WallRect {
  left: number;
  right: number;
  bottom: number;
  top: number;
}

/**
 * Las cuatro esquinas, en la foto, de un rectángulo de la pared: desde la de
 * arriba a la izquierda, como las agujas del reloj. `null`: no se ve entero.
 */
export function rectOnWall(lens: Lens, pose: WallPose, spot: Spot, { left, right, bottom, top }: WallRect): Spot[] | null {
  const at = onWall(lens, pose, spot);
  if (!at) return null;
  const axes = wallAxes(pose);
  const spots: Spot[] = [];
  for (const [u, v] of [
    [left, top],
    [right, top],
    [right, bottom],
    [left, bottom],
  ]) {
    const point: Vec3 = [at[0] + axes.right[0] * u + axes.up[0] * v, at[1] + axes.right[1] * u + axes.up[1] * v, at[2] + axes.right[2] * u + axes.up[2] * v];
    // Detrás de la cámara o pegado a ella.
    if (point[2] > -0.05) return null;
    spots.push(spotOf(lens, point));
  }
  return spots;
}

/** El punto de la foto al que se llega moviéndose por la pared esos metros, hacia la derecha y hacia arriba. */
export function moveOnWall(lens: Lens, pose: WallPose, spot: Spot, rightM: number, upM: number): Spot | null {
  return rectOnWall(lens, pose, spot, { left: rightM, right: rightM, bottom: upM, top: upM })?.[0] ?? null;
}

/** Una línea recta de la pared, sin lo que queda detrás de la cámara. Los extremos, en metros desde el centro de la foto. */
export function lineOnWall(lens: Lens, pose: WallPose, from: readonly [number, number], to: readonly [number, number]): readonly [Spot, Spot] | null {
  const { right, up } = wallAxes(pose);
  const place = ([u, v]: readonly [number, number]): Vec3 => [right[0] * u + up[0] * v, right[1] * u + up[1] * v, right[2] * u + up[2] * v - pose.depthM];
  let [a, b] = [place(from), place(to)];
  const near = -pose.depthM * 0.1;
  if (a[2] > near && b[2] > near) return null;
  const cut = (inside: Vec3, outside: Vec3): Vec3 => {
    const share = (near - inside[2]) / (outside[2] - inside[2]);
    return [inside[0] + (outside[0] - inside[0]) * share, inside[1] + (outside[1] - inside[1]) * share, near];
  };
  if (a[2] > near) a = cut(b, a);
  else if (b[2] > near) b = cut(a, b);
  return [spotOf(lens, a), spotOf(lens, b)];
}
