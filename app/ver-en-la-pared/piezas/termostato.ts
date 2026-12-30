// Termostato de pared: marco blanco, frontal oscuro y la temperatura encendida.
// En milímetros, con el centro de la espalda en el origen.

import type { CameraMesh } from "@/lib/pared/usdz";
import { SKIN, type Skin } from "./acabados";
import { digits } from "./cifras";
import { rounded, Shape, slab } from "./formas";
import { MeshCollector } from "./mallas";

export const THERMOSTAT = { side: 86, depth: 15 } as const;

const LIT: Skin = { color: "#dff6f7", rough: 0.6, glow: 1 };
const DIM: Skin = { color: "#7f8b8d", rough: 0.6, glow: 0.8 };
const HEAT: Skin = { color: "#ff8a2b", rough: 0.6, glow: 1 };

export function thermostatMeshes(): Promise<CameraMesh[]> {
  const { side, depth } = THERMOSTAT;
  const out = new MeshCollector();
  const outer = slab(side, side, 11, {}, 8);
  const rim = 3.4;
  const face = depth - 1.2;
  out.shape(new Shape().sweep(outer, [[1.5, 0], [0.4, 1.4], [0, 3], ...rounded([0, depth - 2.4], [2.4, depth], "up", 5), [rim, depth], [rim, face - 0.6]]), SKIN.white);
  out.shape(new Shape().cap(outer(rim), face), { color: "#17191b", rough: 0.5 });

  const lift = face + 0.08;
  out.shape(digits("21.5", 21).shift(-3, 7, lift), LIT);
  out.shape(digits("°", 21).shift(29, 7, lift), LIT);
  // Lo que se le pide, debajo y más pequeño, entre las teclas de bajar y subir
  out.shape(digits("22", 7.5).shift(0, -23, lift), DIM);
  out.shape(new Shape().cap(slab(8, 1.3, 0.6, { x: -22, y: -23 }, 2)(0), lift), DIM);
  out.shape(new Shape().cap(slab(8, 1.3, 0.6, { x: 22, y: -23 }, 2)(0), lift).cap(slab(1.3, 8, 0.6, { x: 22, y: -23 }, 2)(0), lift + 0.02), DIM);
  // Encendido: está calentando
  out.shape(new Shape().cap(slab(3.4, 3.4, 1.7, { x: 0, y: 29 }, 5)(0), lift), HEAT);
  return out.done();
}
