// Una habitación de mentira de la que se sabe todo: se «fotografía» lanzando un
// rayo por cada punto y se comprueba que la web adivina cómo se hizo la foto.

import type { Gray } from "@/lib/planos/calco/imagen";
import { rayOf, unit, wallAxes, type Lens, type Vec3, type WallPose } from "@/lib/pared/plano";

export const RAD = Math.PI / 180;

/** «Arriba», visto desde una cámara inclinada `pitch` grados hacia arriba y ladeada `roll`. */
export function upOf(pitch: number, roll: number): Vec3 {
  const [p, r] = [pitch * RAD, roll * RAD];
  return unit([Math.sin(r) * Math.cos(p), Math.cos(r) * Math.cos(p), -Math.sin(p)]);
}

interface Patch {
  /** Dónde está en la pared: a lo ancho desde el centro y a lo alto desde el suelo, en metros. */
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  shade: number;
}

/** Pared de enfrente: puerta con su marco, ventana, un mueble, un enchufe y el rodapié. */
const FRONT: readonly Patch[] = [
  { x0: -2.5, x1: 2.5, y0: 0, y1: 0.08, shade: 120 },
  { x0: -1.75, x1: -0.85, y0: 0, y1: 2.1, shade: 105 },
  { x0: -1.68, x1: -0.92, y0: 0, y1: 2.03, shade: 138 },
  { x0: 0.9, x1: 2.1, y0: 1, y1: 2.15, shade: 96 },
  { x0: 0.98, x1: 1.46, y0: 1.08, y1: 2.07, shade: 226 },
  { x0: 1.54, x1: 2.02, y0: 1.08, y1: 2.07, shade: 232 },
  { x0: 0.1, x1: 0.75, y0: 0.08, y1: 0.82, shade: 88 },
  { x0: 0.13, x1: 0.72, y0: 0.45, y1: 0.79, shade: 118 },
  { x0: -0.5, x1: -0.42, y0: 0.3, y1: 0.38, shade: 236 },
];
/** Paredes de los lados: un armario y un cuadro. */
const SIDE: readonly Patch[] = [
  { x0: -3, x1: 3, y0: 0, y1: 0.08, shade: 112 },
  { x0: -0.6, x1: 1, y0: 0, y1: 2.2, shade: 92 },
  { x0: 1.3, x1: 1.9, y0: 1.2, y1: 1.7, shade: 210 },
];
const HALF_WIDTH = 2.6;
const CEILING_M = 2.5;

const patchAt = (patches: readonly Patch[], x: number, y: number, base: number): number => patches.reduce((shade, patch) => (x >= patch.x0 && x <= patch.x1 && y >= patch.y0 && y <= patch.y1 ? patch.shade : shade), base);

/**
 * La foto en gris. `pose.depthM`: lo que hay hasta la pared de enfrente en el
 * centro de la foto. `eyeM`: a qué altura está el móvil. `offM`: cuánto a la
 * derecha del centro de la pared cae lo que mira.
 */
export function roomPhoto(lens: Lens, pose: WallPose, { eyeM = 1.45, offM = 0, noise = 3 } = {}): Gray {
  const { width, height } = lens;
  const { right, up, out } = wallAxes(pose);
  const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  // La cámara, en los ejes de la pared: a lo ancho, a lo alto desde el suelo y hacia fuera.
  const eye = { x: offM + pose.depthM * right[2], y: eyeM, z: pose.depthM * out[2] };
  const data = new Uint8Array(width * height);
  let seed = 7;
  const random = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
  const shadeOf = (x: number, y: number): number => {
    const ray = rayOf(lens, { x, y });
    const [dx, dy, dz] = [dot(ray, right), dot(ray, up), dot(ray, out)];
    // De todas las caras de la habitación, la primera que toca el rayo.
    let [near, shade] = [Infinity, 60];
    const hit = (t: number, value: () => number) => {
      if (t > 1e-6 && t < near) [near, shade] = [t, value()];
    };
    if (dz < 0) hit(-eye.z / dz, () => patchAt(FRONT, eye.x + (dx * -eye.z) / dz, eye.y + (dy * -eye.z) / dz, 196));
    if (dx !== 0) {
      const wall = dx > 0 ? HALF_WIDTH : -HALF_WIDTH;
      const t = (wall - eye.x) / dx;
      hit(t, () => patchAt(SIDE, 2.5 - (eye.z + dz * t), eye.y + dy * t, dx > 0 ? 178 : 170));
    }
    if (dy < 0) hit(-eye.y / dy, () => 74 + 6 * (Math.floor((eye.x + (dx * -eye.y) / dy) / 0.45) & 1));
    if (dy > 0) hit((CEILING_M - eye.y) / dy, () => 222);
    return shade;
  };
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      let sum = 0;
      for (const [u, v] of [
        [0.25, 0.25],
        [0.75, 0.25],
        [0.25, 0.75],
        [0.75, 0.75],
      ])
        sum += shadeOf(x + u, y + v);
      data[y * width + x] = Math.round(sum / 4 + (random() - 0.5) * 2 * noise);
    }
  return { width, height, data };
}
