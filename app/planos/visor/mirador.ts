// Desde dónde se ve mejor una estancia al recorrerla por dentro.
//
// Al entrar en una habitación (o al tocarla en el plano de situación) lo que se
// quiere ver es la habitación: de pared a pared, con sus ventanas y sus
// mecanismos, y no la hoja de una puerta a un palmo. Se prueban muchos sitios
// en los que cabe una persona y se mira cuánto se vería desde cada uno hacia
// cada lado; gana el que más enseña. Solo cuentas, en el plano (X y Z del mundo).

export interface Spot {
  x: number;
  z: number;
}

export interface RoomSight {
  /** Caja de la estancia. */
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  areaM2: number;
  /** Si ese sitio es de la estancia. */
  inRoom: (x: number, z: number) => boolean;
  /** Si cabe una persona. */
  canStand: (x: number, z: number) => boolean;
  /** Mueble a menos de `margin` metros: cualquiera, o solo los que tapan la vista. */
  furniture: (x: number, z: number, margin: number, tall: boolean) => boolean;
  /** Hojas de puerta que tapan la vista: ax, az, bx, bz por hoja. */
  leaves: readonly (readonly [number, number, number, number])[];
  /** Lo que se quiere que salga: ventanas y mecanismos, con lo que cuenta cada uno. */
  sights: readonly { x: number; z: number; weight: number }[];
  /** Medio ángulo de lo que se ve a lo ancho, en radianes. */
  halfAngle: number;
}

export interface Viewpoint extends Spot {
  /** Hacia dónde se mira, en radianes desde +X hacia +Z. */
  angle: number;
}

/** Direcciones en las que se mira cuánto hay hasta la pared. */
const RAYS = 48;
const STEP_M = 0.1;
/** A partir de aquí da igual que haya más sitio. */
const FAR_M = 9;
/** Una puerta, un armario o una pared a menos de esto tapa su trozo de la imagen. */
const IN_THE_WAY_M = 0.9;
/** Cuánto pierde lo que queda en el borde de la imagen (el coseno de esto es lo que cuenta allí). */
const EDGE_FADE = 1.25;
/** Lo que se quiere tener libre delante: una pared más cerca que esto llena la imagen. */
const CLEAR_AHEAD_M = 1.5;

/** Distancia desde un punto, en una dirección, hasta una hoja de puerta. */
function leafDistance(x: number, z: number, dx: number, dz: number, leaf: readonly [number, number, number, number]): number {
  const [ax, az, bx, bz] = leaf;
  const sx = bx - ax;
  const sz = bz - az;
  const denominator = dx * sz - dz * sx;
  if (Math.abs(denominator) < 1e-9) return Infinity;
  const t = ((ax - x) * sz - (az - z) * sx) / denominator;
  const u = ((ax - x) * dz - (az - z) * dx) / denominator;
  return t > 0 && u >= 0 && u <= 1 ? t : Infinity;
}

function toLeaf(x: number, z: number, [ax, az, bx, bz]: readonly [number, number, number, number]): number {
  const [dx, dz] = [bx - ax, bz - az];
  const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1e-9)));
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
}

/** Por dónde pasa la vista: 1 en las casillas de la estancia sin muebles altos. */
interface SightGrid {
  open: Uint8Array;
  nx: number;
  nz: number;
}

function sightGrid(room: RoomSight): SightGrid {
  const nx = Math.max(1, Math.ceil((room.maxX - room.minX) / STEP_M));
  const nz = Math.max(1, Math.ceil((room.maxZ - room.minZ) / STEP_M));
  const open = new Uint8Array(nx * nz);
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const x = room.minX + (i + 0.5) * STEP_M;
      const z = room.minZ + (j + 0.5) * STEP_M;
      if (room.inRoom(x, z) && !room.furniture(x, z, 0, true)) open[j * nx + i] = 1;
    }
  }
  return { open, nx, nz };
}

/** El sitio y la dirección que más enseñan de la estancia, o `null` si no se cabe en ella. */
export function bestViewpoint(room: RoomSight): Viewpoint | null {
  const spacing = Math.max(0.2, Math.sqrt(room.areaM2) / 14);
  const grid = sightGrid(room);
  // Primero, sitios sin nada alrededor; si no los hay, donde se quepa.
  for (const fits of [
    (x: number, z: number) => !room.furniture(x, z, 0.3, false) && !room.furniture(x, z, 0.5, true),
    (x: number, z: number) => !room.furniture(x, z, 0.12, false),
    (x: number, z: number) => !room.furniture(x, z, 0.12, true),
    () => true,
  ]) {
    let best: (Viewpoint & { score: number }) | null = null;
    for (let z = room.minZ + spacing / 2; z < room.maxZ; z += spacing) {
      for (let x = room.minX + spacing / 2; x < room.maxX; x += spacing) {
        if (!room.inRoom(x, z) || !room.canStand(x, z) || !fits(x, z)) continue;
        if (room.leaves.some((leaf) => toLeaf(x, z, leaf) < 0.35)) continue;
        const found = lookAround(room, grid, x, z);
        if (!best || found.score > best.score) best = { x, z, ...found };
      }
    }
    if (best) return { x: best.x, z: best.z, angle: best.angle };
  }
  return null;
}

/** Desde un sitio, hacia dónde se ve más. */
function lookAround(room: RoomSight, { open, nx, nz }: SightGrid, x: number, z: number): { angle: number; score: number } {
  const reach = new Float64Array(RAYS);
  for (let ray = 0; ray < RAYS; ray++) {
    const angle = (ray / RAYS) * Math.PI * 2;
    const [dx, dz] = [Math.cos(angle), Math.sin(angle)];
    let limit = FAR_M;
    for (const leaf of room.leaves) limit = Math.min(limit, leafDistance(x, z, dx, dz, leaf));
    let d = 0;
    while (d + STEP_M < limit) {
      const i = Math.floor((x + dx * (d + STEP_M) - room.minX) / STEP_M);
      const j = Math.floor((z + dz * (d + STEP_M) - room.minZ) / STEP_M);
      if (i < 0 || j < 0 || i >= nx || j >= nz || open[j * nx + i] === 0) break;
      d += STEP_M;
    }
    reach[ray] = d;
  }
  const span = Math.max(1, Math.round((room.halfAngle / (Math.PI * 2)) * RAYS));
  // Lo que queda hacia el centro de la imagen cuenta más que lo del borde: un pasillo se mira a lo largo.
  const centered = (off: number) => Math.cos(Math.min(1, off) * EDGE_FADE);
  const middle = Math.max(1, Math.round(span / 3));
  let best = { angle: 0, score: -Infinity };
  for (let i = 0; i < RAYS; i++) {
    let area = 0;
    let ahead = Infinity;
    let covered = 0;
    let whole = 0;
    for (let k = -span; k <= span; k++) {
      const d = reach[(i + k + RAYS) % RAYS];
      const weight = centered(Math.abs(k) / span);
      area += d * d * weight;
      whole += weight;
      if (d < IN_THE_WAY_M) covered += weight;
      if (Math.abs(k) <= middle) ahead = Math.min(ahead, d);
    }
    area *= Math.PI / RAYS;
    const angle = (i / RAYS) * Math.PI * 2;
    let sights = 0;
    for (const sight of room.sights) {
      const [dx, dz] = [sight.x - x, sight.z - z];
      let off = Math.abs(Math.atan2(dz, dx) - angle) % (Math.PI * 2);
      if (off > Math.PI) off = Math.PI * 2 - off;
      if (off > room.halfAngle * 0.85) continue;
      // Tiene que verse: hasta la pared en la que está no hay nada en medio.
      const ray = Math.round(((Math.atan2(dz, dx) + Math.PI * 2) / (Math.PI * 2)) * RAYS) % RAYS;
      if (reach[ray] + 0.45 < Math.hypot(dx, dz)) continue;
      sights += sight.weight * centered(off / room.halfAngle);
    }
    const score = area * (0.35 + 0.65 * Math.min(1, ahead / CLEAR_AHEAD_M)) * (1 - 0.6 * (covered / whole)) * (1 + sights);
    if (score > best.score) best = { angle, score };
  }
  return best;
}
