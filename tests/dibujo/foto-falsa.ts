// Fotos de planos hechas en memoria: un plano pintado en una hoja, y la hoja
// fotografiada encima de una mesa con una cámara inclinada, mala luz y ruido.

import type { Vec } from "@/lib/planos/dibujo/geometria";
import type { PlanDrawing } from "@/lib/planos/dibujo/modelo";
import { outlineOf } from "@/lib/planos/dibujo/paredes";
import { newPicture, type Picture, type Quad } from "@/lib/planos/calco/imagen";
import type { Random } from "./aleatorio";

export type Color = readonly [number, number, number];

export function filled(width: number, height: number, [r, g, b]: Color): Picture {
  const picture = newPicture(width, height);
  for (let at = 0; at < picture.data.length; at += 4) picture.data.set([r, g, b, 255], at);
  return picture;
}

/** Pinta el interior de unos contornos (regla par-impar). */
export function paintLoops(picture: Picture, loops: ReadonlyArray<ReadonlyArray<Vec>>, color: Color): void {
  for (let y = 0; y < picture.height; y++) {
    const line = y + 0.5;
    const cuts: number[] = [];
    for (const loop of loops) {
      for (let index = 0; index < loop.length; index++) {
        const [a, b] = [loop[index], loop[(index + 1) % loop.length]];
        if (a.y > line !== b.y > line) cuts.push(a.x + ((line - a.y) / (b.y - a.y)) * (b.x - a.x));
      }
    }
    cuts.sort((a, b) => a - b);
    for (let index = 0; index + 1 < cuts.length; index += 2) {
      for (let x = Math.max(0, Math.round(cuts[index])); x < Math.min(picture.width, Math.round(cuts[index + 1])); x++) picture.data.set([...color, 255], (y * picture.width + x) * 4);
    }
  }
}

export function paintLine(picture: Picture, a: Vec, b: Vec, thickness: number, color: Color): void {
  const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const n = { x: (-(b.y - a.y) / length) * (thickness / 2), y: ((b.x - a.x) / length) * (thickness / 2) };
  paintLoops(picture, [[{ x: a.x + n.x, y: a.y + n.y }, { x: b.x + n.x, y: b.y + n.y }, { x: b.x - n.x, y: b.y - n.y }, { x: a.x - n.x, y: a.y - n.y }]], color);
}

export interface PaintedPlan {
  sheet: Picture;
  /** Puntos de la hoja por metro del plano, y dónde cae el origen del dibujo. */
  scale: number;
  origin: Vec;
}

/** El plano en una hoja en blanco, con los muros rellenos o a dos líneas, y con rótulos y cotas de mentira. */
export function paintPlan(drawing: PlanDrawing, { width, height, walls, random }: { width: number; height: number; walls: "solid" | "double"; random: Random }): PaintedPlan {
  const ink: Color = [28, 30, 34];
  const sheet = filled(width, height, [252, 252, 250]);
  const loops = outlineOf(drawing).map((loop) => loop.points);
  const rooms = drawing.rooms.map((room) => room.vertices);
  const all = loops.flat();
  const [minX, maxX, minY, maxY] = [Math.min(...all.map((p) => p.x)), Math.max(...all.map((p) => p.x)), Math.min(...all.map((p) => p.y)), Math.max(...all.map((p) => p.y))];
  const scale = Math.min((width * 0.74) / (maxX - minX), (height * 0.74) / (maxY - minY));
  const origin = { x: width / 2 - ((minX + maxX) / 2) * scale, y: height / 2 - ((minY + maxY) / 2) * scale };
  const at = (p: Vec): Vec => ({ x: origin.x + p.x * scale, y: origin.y + p.y * scale });
  if (walls === "solid") {
    paintLoops(sheet, [...loops, ...rooms].map((loop) => loop.map(at)), ink);
  } else {
    const line = Math.max(1.6, width / 900);
    for (const loop of [...loops, ...rooms]) loop.forEach((p, index) => paintLine(sheet, at(p), at(loop[(index + 1) % loop.length]), line, ink));
  }
  // Rótulos: rayitas sueltas por dentro de las estancias, y una cota por fuera.
  for (const room of rooms) {
    const centre = at({ x: room.reduce((sum, p) => sum + p.x, 0) / room.length, y: room.reduce((sum, p) => sum + p.y, 0) / room.length });
    for (let letter = -4; letter <= 4; letter++) paintLine(sheet, { x: centre.x + letter * 9, y: centre.y - 6 }, { x: centre.x + letter * 9 + random() * 6 - 3, y: centre.y + 6 }, 2, ink);
  }
  const below = at({ x: minX, y: maxY + 0.6 });
  paintLine(sheet, below, { x: at({ x: maxX, y: 0 }).x, y: below.y }, 1.6, ink);
  return { sheet, scale, origin };
}

type Matrix = [number, number, number, number, number, number, number, number, number];

const apply = (m: Matrix, x: number, y: number): Vec => {
  const w = m[6] * x + m[7] * y + m[8];
  return { x: (m[0] * x + m[1] * y + m[2]) / w, y: (m[3] * x + m[4] * y + m[5]) / w };
};

const inverse = ([a, b, c, d, e, f, g, h, i]: Matrix): Matrix => [e * i - f * h, c * h - b * i, b * f - c * e, f * g - d * i, a * i - c * g, c * d - a * f, d * h - e * g, b * g - a * h, a * e - b * d];

export interface Shot {
  /** Giro de la cámara en grados: de lado, hacia delante y sobre sí misma. */
  pan: number;
  tilt: number;
  roll: number;
  /** Distancia focal en tantos por uno del lado largo de la foto. */
  focal: number;
  /** Lo que ocupa la hoja en la foto, de lado a lado. */
  share: number;
  width: number;
  height: number;
  table: Color;
  /** Lo que se apaga la luz de una esquina a la otra (0: nada). */
  shade: number;
  noise: number;
}

/** La hoja fotografiada, y dónde han quedado de verdad sus esquinas. */
export function photograph(sheet: Picture, shot: Shot, random: Random): { photo: Picture; corners: Quad } {
  const [pan, tilt, roll] = [shot.pan, shot.tilt, shot.roll].map((degrees) => (degrees * Math.PI) / 180);
  const focal = shot.focal * Math.max(shot.width, shot.height);
  const [cp, sp, ct, st, cr, sr] = [Math.cos(pan), Math.sin(pan), Math.cos(tilt), Math.sin(tilt), Math.cos(roll), Math.sin(roll)];
  // Ejes de la hoja vistos desde la cámara: giro sobre sí misma, inclinación y giro de lado.
  const right = [cp * cr + sp * st * sr, ct * sr, -sp * cr + cp * st * sr];
  const down = [-cp * sr + sp * st * cr, ct * cr, sp * sr + cp * st * cr];
  const far = (focal * Math.max(sheet.width / shot.width, sheet.height / shot.height)) / shot.share;
  const [ox, oy] = [sheet.width / 2, sheet.height / 2];
  const matrix: Matrix = [
    focal * right[0] + (shot.width / 2) * right[2],
    focal * down[0] + (shot.width / 2) * down[2],
    0,
    focal * right[1] + (shot.height / 2) * right[2],
    focal * down[1] + (shot.height / 2) * down[2],
    0,
    right[2],
    down[2],
    0,
  ];
  const column = [-(right[0] * ox + down[0] * oy), -(right[1] * ox + down[1] * oy), far - (right[2] * ox + down[2] * oy)];
  matrix[2] = focal * column[0] + (shot.width / 2) * column[2];
  matrix[5] = focal * column[1] + (shot.height / 2) * column[2];
  matrix[8] = column[2];
  const back = inverse(matrix);
  const photo = newPicture(shot.width, shot.height);
  for (let y = 0; y < shot.height; y++) {
    for (let x = 0; x < shot.width; x++) {
      const p = apply(back, x + 0.5, y + 0.5);
      const light = 1 - shot.shade * ((x / shot.width) * 0.6 + (y / shot.height) * 0.4);
      const grain = (random() - 0.5) * shot.noise * 2;
      let color: Color;
      if (p.x >= 0 && p.y >= 0 && p.x < sheet.width && p.y < sheet.height) {
        // Media de cuatro muestras, como hace el sensor.
        const sum = [0, 0, 0];
        for (const [dx, dy] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) {
          const q = apply(back, x + dx, y + dy);
          const at = (Math.min(sheet.height - 1, Math.max(0, Math.floor(q.y))) * sheet.width + Math.min(sheet.width - 1, Math.max(0, Math.floor(q.x)))) * 4;
          for (let channel = 0; channel < 3; channel++) sum[channel] += sheet.data[at + channel] / 4;
        }
        color = [sum[0] * 0.97, sum[1] * 0.94, sum[2] * 0.87];
      } else {
        // Vetas de la mesa.
        const vein = 1 + 0.14 * Math.sin(y * 0.09 + 3 * Math.sin(x * 0.004)) + 0.05 * Math.sin(x * 0.31 + y * 0.07);
        color = [shot.table[0] * vein, shot.table[1] * vein, shot.table[2] * vein];
      }
      photo.data.set([color[0] * light + grain, color[1] * light + grain, color[2] * light + grain, 255], (y * shot.width + x) * 4);
    }
  }
  const corner = (x: number, y: number): Vec => apply(matrix, x, y);
  return { photo, corners: [corner(0, 0), corner(sheet.width, 0), corner(sheet.width, sheet.height), corner(0, sheet.height)] };
}
