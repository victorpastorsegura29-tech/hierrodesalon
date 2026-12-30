// La luz que hay en un sitio de la foto: con ella la pieza sale ni más clara ni
// más oscura que lo que tiene alrededor, y con el mismo tono.

import type { Picture } from "@/lib/planos/calco/imagen";
import type { Spot } from "./plano";

type Rgb = readonly [red: number, green: number, blue: number];

export interface SpotLight {
  /** Luz que recibe algo blanco, por colores: 1, la de una hoja de papel bien iluminada. */
  white: Rgb;
  /** Lo que cambia de un lado al otro de la pieza: hacia la derecha y hacia arriba, en tantos por uno. */
  slope: readonly [right: number, up: number];
}

/** Lo que devuelve una pared clara y ya con sus años: lo blanco del todo daría bastante más. */
const WALL_WHITE = 0.62;
/** Puntos que se miran a lo ancho y a lo alto, y cuánto se sale uno de la pieza, en tantos por uno de su tamaño. */
const SAMPLES = 25;
const AROUND = 0.35;
/** Un color más vivo que esto es de la pintura de la pared, no de la luz. */
const PAINT = { from: 0.28, to: 0.6 };
/** Parte del tono de la pared que se achaca a la luz. */
const TINT = 0.5;
/**
 * De los puntos que se miran, los que son más claros que esta parte de ellos dicen
 * cómo es la pared: detrás de la pieza puede haber una cortina o una ventana a
 * oscuras, que devuelven mucho menos.
 */
const CLEAR = 0.8;
/** Lo más que cambia la luz de un lado a otro, y lo que hay que repartir los puntos para fiarse de ese cambio. */
const MAX_SLOPE = 0.3;
const SPREAD = 0.05;
/** Ni a oscuras ni quemado. */
const RANGE = { min: 0.035, max: 1.2 };

/** De lo que guarda la foto (0 a 255) a cantidad de luz (0 a 1). */
const LINEAR = Float32Array.from({ length: 256 }, (_, value) => {
  const share = value / 255;
  return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
});

const luma = ([r, g, b]: Rgb): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const quantile = (values: number[], share: number): number => values.sort((a, b) => a - b)[Math.floor(values.length * share)];
const median = (values: number[]): number => quantile(values, 0.5);
const between = (value: number, from: number, to: number): number => Math.min(1, Math.max(0, (value - from) / (to - from)));

/** `corners`: las de la pieza en la foto, empezando por arriba a la izquierda y siguiendo las agujas del reloj. */
export function lightAt(picture: Picture, corners: readonly Spot[]): SpotLight {
  const { width, height, data } = picture;
  const [topLeft, topRight, bottomRight, bottomLeft] = corners;
  const found: { u: number; v: number; color: Rgb; light: number }[] = [];
  for (let row = 0; row < SAMPLES; row++)
    for (let column = 0; column < SAMPLES; column++) {
      // De −1 a 1 dentro de la pieza; más allá, lo de alrededor.
      const [u, v] = [column, row].map((step) => ((step / (SAMPLES - 1)) * 2 - 1) * (1 + AROUND));
      const [s, t] = [(u + 1) / 2, (1 - v) / 2];
      const x = (topLeft.x * (1 - s) + topRight.x * s) * (1 - t) + (bottomLeft.x * (1 - s) + bottomRight.x * s) * t;
      const y = (topLeft.y * (1 - s) + topRight.y * s) * (1 - t) + (bottomLeft.y * (1 - s) + bottomRight.y * s) * t;
      const [px, py] = [Math.round(x), Math.round(y)];
      if (px < 0 || py < 0 || px >= width || py >= height) continue;
      const at = (py * width + px) * 4;
      const color: Rgb = [LINEAR[data[at]], LINEAR[data[at + 1]], LINEAR[data[at + 2]]];
      found.push({ u, v, color, light: luma(color) });
    }
  if (found.length === 0) return { white: [0.6, 0.6, 0.6], slope: [0, 0] };
  const clear = quantile(found.map(({ light }) => light), CLEAR);
  // Lo que se aparta mucho no es la pared: un cable, un mueble, una pantalla.
  const wall = found.filter(({ light }) => light >= clear * 0.6 && light <= clear * 1.6);
  const color = [0, 1, 2].map((channel) => median(wall.map((spot) => spot.color[channel]))) as unknown as Rgb;
  const usual = Math.max(1e-4, luma(color));

  // Cuánto cambia hacia cada lado: la recta que mejor pasa por todos los puntos.
  const [right, up] = (["u", "v"] as const).map((axis) => {
    const middle = wall.reduce((sum, spot) => sum + spot[axis], 0) / wall.length;
    let [sum, square] = [0, SPREAD * wall.length];
    for (const spot of wall) {
      sum += ((spot[axis] - middle) * spot.light) / usual;
      square += (spot[axis] - middle) ** 2;
    }
    return Math.min(MAX_SLOPE, Math.max(-MAX_SLOPE, sum / square));
  });
  // La del centro de la pieza, aunque la pared solo asome por un lado.
  const light = median(wall.map((spot) => spot.light - usual * (right * spot.u + up * spot.v)));

  const vivid = 1 - Math.min(...color) / Math.max(1e-4, ...color);
  const tint = TINT * (1 - between(vivid, PAINT.from, PAINT.to));
  const level = Math.min(RANGE.max, Math.max(RANGE.min, light / WALL_WHITE));
  const white = color.map((channel) => level * (1 + (channel / usual - 1) * tint)) as unknown as Rgb;
  return { white, slope: [right, up] };
}
