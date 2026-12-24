// Qué símbolos tapan las paredes. La tarjeta gráfica solo sabe recortar cada
// símbolo píxel a píxel, y uno que asoma por detrás de una pared salía cortado
// por la mitad. Aquí se mira si la pared tapa su mecanismo: si lo tapa, el
// símbolo se apaga entero; si no, se ve entero.

import * as THREE from "three";
import type { MergedLayer } from "./capas";
import type { MeshChunk } from "./piezas";

/** Lo que tarda un símbolo en apagarse o encenderse, en segundos. */
const FADE_S = 0.14;
/** Con más cruces de rayos y paredes que estos, moviendo la cámara no se mira en todas las imágenes. */
const HEAVY = 60_000;

export interface SightFloor {
  /** Caras de muro de la planta (ver `facesData` en `obra.ts`), o nada si no se ven. */
  faces: Float32Array | null;
  /** Suelo de la planta en el mundo, ya separada, y altura a la que se corta. */
  base: number;
  lift: number;
  cutY: number;
  /** Con la fachada puesta: sus paños si se ve por arriba, o `closed` si tiene otra planta encima y no se ve nada. */
  front?: Float32Array | null;
  closed?: boolean;
}

export interface Sight {
  eye: THREE.Vector3;
  /** En las vistas sin perspectiva no hay ojo: se mira en esta dirección. */
  forward: THREE.Vector3;
  ortho: boolean;
  /** Dentro de la casa las paredes se ven macizas por los dos lados. */
  interior: boolean;
  floors: readonly SightFloor[];
}

/** ¿Tapa alguna cara de muro lo que hay en (x, y, z) mirando desde (ex, ey, ez)? */
export function hiddenByWalls(faces: Float32Array, base: number, cutY: number, interior: boolean, ex: number, ey: number, ez: number, x: number, y: number, z: number): boolean {
  const rx = x - ex;
  const rz = z - ez;
  for (let i = 0; i < faces.length; i += 9) {
    const kind = faces[i + 6];
    const ax = faces[i];
    const az = faces[i + 1];
    if (!interior) {
      // En la maqueta solo se pintan las caras que miran hacia aquí (las de fuera, nunca).
      if (kind === 2) continue;
      if (kind === 0 && (ex - ax) * faces[i + 7] + (ez - az) * faces[i + 8] <= 0) continue;
    }
    const sx = faces[i + 2] - ax;
    const sz = faces[i + 3] - az;
    const denominator = rx * sz - rz * sx;
    if (Math.abs(denominator) < 1e-12) continue;
    const t = ((ax - ex) * sz - (az - ez) * sx) / denominator;
    if (t <= 0 || t >= 0.9999) continue;
    const u = ((ax - ex) * rz - (az - ez) * rx) / denominator;
    if (u < 0 || u > 1) continue;
    const height = ey + (y - ey) * t;
    if (height >= base + faces[i + 4] && height <= Math.min(cutY, base + faces[i + 5])) return true;
  }
  return false;
}

/** Símbolos de una capa y cuánto se ve cada uno (atributo `aSeen`). */
export class SymbolSight {
  private spots: Array<{ start: number; floorIndex: number; positions: Float32Array }> = [];
  private goal: number[] = [];
  private turn = 0;
  private settled = false;

  constructor(private layer: MergedLayer) {}

  /** Añade a la capa los símbolos de una planta. */
  add(chunk: MeshChunk, floorIndex: number, model: string, remap: (local: number) => number) {
    const start = this.layer.vertexCount;
    const seen = new Float32Array(chunk.count).fill(1);
    this.layer.append({ ...chunk, attributes: { ...chunk.attributes, aSeen: seen } }, floorIndex, model, remap);
    if (chunk.count === 0) return;
    this.spots.push({ start, floorIndex, positions: chunk.attributes.position });
    for (let i = 0; i < chunk.count; i++) this.goal[start + i] = 1;
    this.settled = false;
  }

  /** Pone al día los símbolos. Devuelve `true` mientras alguno esté cambiando. */
  update(sight: Sight, moved: boolean, dt: number, instant: boolean): boolean {
    if (this.spots.length === 0 || (!moved && this.settled)) return false;
    const attribute = this.layer.geometry.getAttribute("aSeen") as THREE.BufferAttribute;
    const seen = attribute.array as Float32Array;
    const work = this.spots.reduce((sum, spot) => sum + (spot.positions.length / 3) * ((sight.floors[spot.floorIndex]?.faces?.length ?? 0) / 9), 0);
    this.turn++;
    const look = !moved || work < HEAVY || this.turn % 4 === 0;
    let changed = false;
    let pending = moved && !look;
    for (const { start, floorIndex, positions } of this.spots) {
      const floor = sight.floors[floorIndex];
      for (let i = 0; i < positions.length / 3; i++) {
        const index = start + i;
        if (look) {
          const x = positions[i * 3];
          const y = positions[i * 3 + 1] + (floor?.lift ?? 0);
          const z = positions[i * 3 + 2];
          const [ex, ey, ez] = sight.ortho ? [x - sight.forward.x * 500, y - sight.forward.y * 500, z - sight.forward.z * 500] : [sight.eye.x, sight.eye.y, sight.eye.z];
          const behind = (faces: Float32Array | null | undefined) => !!faces && hiddenByWalls(faces, floor.base, floor.cutY, sight.interior, ex, ey, ez, x, y, z);
          this.goal[index] = floor?.closed || behind(floor?.faces) || behind(floor?.front) ? 0 : 1;
        }
        const goal = this.goal[index];
        if (seen[index] === goal) continue;
        const step = instant ? 1 : dt / FADE_S;
        seen[index] = goal > seen[index] ? Math.min(goal, seen[index] + step) : Math.max(goal, seen[index] - step);
        changed = true;
        if (seen[index] !== goal) pending = true;
      }
    }
    if (changed) {
      attribute.clearUpdateRanges();
      attribute.needsUpdate = true;
    }
    this.settled = !pending && !moved;
    return pending || changed;
  }
}
