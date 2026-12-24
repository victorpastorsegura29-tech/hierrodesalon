// Calcar un plano: encontrar la hoja en la foto, enderezarla, ponerla a escala y
// que lo que se traza se pegue a las paredes. Las fotos se hacen aquí mismo, con
// viviendas al azar, así que se sabe dónde está cada cosa de verdad.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { whiten } from "@/lib/planos/calco/aclarar";
import { findSheet, wholePicture } from "@/lib/planos/calco/buscar-hoja";
import { crossed, metresOf, sizeFromOne, sizeFromScale, sizeFromTwo, sizeProblem } from "@/lib/planos/calco/escala";
import { focalOf } from "@/lib/planos/calco/focal";
import { inkBox, shrinkToGray, type Quad } from "@/lib/planos/calco/imagen";
import { magnetOf } from "@/lib/planos/calco/iman";
import { isUsableQuad, project, projectionOf, quarterTurn, ratioOf, straighten, straightSize } from "@/lib/planos/calco/perspectiva";
import { snapBox, snapEdge } from "@/lib/planos/dibujo/encajar";
import { addRoom, rectangleOutline } from "@/lib/planos/dibujo/estancias";
import { boxOf, type Vec } from "@/lib/planos/dibujo/geometria";
import { newDrawing } from "@/lib/planos/dibujo/modelo";
import { edgesOf } from "@/lib/planos/dibujo/paredes";
import { between, pick, randomDrawing, randomFrom, type Random } from "./aleatorio";
import { filled, paintLine, paintLoops, paintPlan, photograph, type Color, type Shot } from "./foto-falsa";

const TABLES: Color[] = [[122, 86, 58], [52, 52, 56], [176, 140, 96], [70, 84, 104]];
const SIZE = { width: 1000, height: 750 };

const randomShot = (random: Random, share = between(random, 0.62, 0.82)): Shot => ({
  ...SIZE,
  pan: between(random, -25, 25),
  tilt: between(random, -26, 26),
  roll: between(random, -8, 8),
  focal: between(random, 0.69, 0.82),
  share,
  table: pick(random, TABLES),
  shade: between(random, 0, 0.4),
  noise: between(random, 0, 8),
});

const far = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y);

describe("enderezar", () => {
  const quad: Quad = [{ x: 120, y: 80 }, { x: 860, y: 130 }, { x: 900, y: 640 }, { x: 60, y: 560 }];

  it("la proyección lleva las esquinas de la hoja a las de la foto", () => {
    const projection = projectionOf(quad)!;
    [[0, 0], [1, 0], [1, 1], [0, 1]].forEach(([u, v], index) => expect(far(project(projection, u, v), quad[index])).toBeLessThan(1e-6));
  });

  it("no acepta esquinas cruzadas, en otro orden o sin cuerpo", () => {
    expect(isUsableQuad(quad, 1000, 750)).toBe(true);
    expect(isUsableQuad([quad[1], quad[0], quad[2], quad[3]], 1000, 750)).toBe(false);
    expect(isUsableQuad([quad[0], quad[3], quad[2], quad[1]], 1000, 750)).toBe(false);
    expect(isUsableQuad([quad[0], quad[1], { x: 490, y: 106 }, quad[3]], 1000, 750)).toBe(false);
    expect(isUsableQuad([{ x: 10, y: 10 }, { x: 40, y: 10 }, { x: 40, y: 30 }, { x: 10, y: 30 }], 1000, 750)).toBe(false);
  });

  it("sabe la proporción de la hoja aunque la foto esté inclinada", () => {
    for (let seed = 1; seed <= 60; seed++) {
      const random = randomFrom(seed * 101);
      const sheet = pick(random, [{ width: 1414, height: 1000 }, { width: 1000, height: 1414 }, { width: 1800, height: 1000 }, { width: 1000, height: 1000 }]);
      // Solo hacen falta las esquinas: con la foto en pequeño vale.
      const shot = { ...randomShot(random), width: 100, height: 75, noise: 0 };
      const { corners } = photograph({ ...sheet, data: new Uint8ClampedArray(sheet.width * sheet.height * 4) }, shot, random);
      const real = sheet.width / sheet.height;
      expect(Math.abs(ratioOf(corners, 100, 75) / real - 1), `semilla ${seed}, con la focal de un móvil`).toBeLessThan(0.05);
      expect(Math.abs(ratioOf(corners, 100, 75, shot.focal) / real - 1), `semilla ${seed}, con la focal de la foto`).toBeLessThan(0.004);
    }
  });

  it("gira un cuarto de vuelta", () => {
    const picture = filled(3, 2, [10, 20, 30]);
    picture.data.set([200, 0, 0, 255], 0);
    const turned = quarterTurn(picture);
    expect([turned.width, turned.height]).toEqual([2, 3]);
    expect([...turned.data.slice(4, 8)]).toEqual([200, 0, 0, 255]);
    let back = turned;
    for (let index = 0; index < 3; index++) back = quarterTurn(back);
    expect([...back.data]).toEqual([...picture.data]);
  });

  it("lee la focal que apunta la cámara y no se rompe con lo que no entiende", () => {
    const exif = (little: boolean): ArrayBuffer => {
      const view = new DataView(new ArrayBuffer(80));
      view.setUint16(0, 0xffd8);
      view.setUint16(2, 0xffe1);
      view.setUint16(4, 70);
      view.setUint32(6, 0x45786966);
      const start = 12;
      view.setUint16(start, little ? 0x4949 : 0x4d4d);
      view.setUint16(start + 2, 42, little);
      view.setUint32(start + 4, 8, little);
      view.setUint16(start + 8, 1, little);
      view.setUint16(start + 10, 0x8769, little);
      view.setUint32(start + 18, 26, little);
      view.setUint16(start + 26, 1, little);
      view.setUint16(start + 28, 0xa405, little);
      view.setUint16(start + 36, 26, little);
      return view.buffer;
    };
    for (const little of [true, false]) expect(focalOf(exif(little), 4000, 3000)).toBeCloseTo(0.751, 3);
    expect(focalOf(exif(true).slice(0, 30), 4000, 3000)).toBeNull();
    expect(focalOf(new Uint8Array([0x89, 0x50, 0x4e, 0x47]).buffer, 10, 10)).toBeNull();
    expect(focalOf(new ArrayBuffer(0), 10, 10)).toBeNull();
  });
});

describe("buscar la hoja", () => {
  it("la encuentra en casi todas las fotos y nunca propone otra cosa", () => {
    let found = 0;
    const seeds = 18;
    for (let seed = 1; seed <= seeds; seed++) {
      const random = randomFrom(seed * 31);
      const tall = random() < 0.3;
      const sheet = paintPlan(randomDrawing(seed, { hard: seed % 2 === 0 }), { width: tall ? 778 : 1100, height: tall ? 1100 : 778, walls: seed % 3 === 0 ? "double" : "solid", random }).sheet;
      const { photo, corners } = photograph(sheet, randomShot(random, between(random, 0.6, 0.74)), random);
      const quad = findSheet(photo);
      if (!quad) continue;
      found++;
      quad.forEach((corner, index) => expect(far(corner, corners[index]), `semilla ${seed}, esquina ${index}`).toBeLessThan(SIZE.width * 0.02));
    }
    expect(found).toBeGreaterThanOrEqual(seeds - 2);
  }, 60_000);

  it("en un escaneo todo es hoja, y lo claro que no tiene forma de hoja no se propone", () => {
    const random = randomFrom(3);
    const { sheet } = paintPlan(randomDrawing(3), { width: 900, height: 640, walls: "solid", random });
    expect(findSheet(sheet)).toEqual(wholePicture(900, 640));
    const table = filled(1000, 750, [96, 70, 48]);
    // Un plato blanco encima de la mesa.
    paintLoops(table, [Array.from({ length: 60 }, (_, index) => ({ x: 500 + 300 * Math.cos((index * Math.PI) / 30), y: 375 + 300 * Math.sin((index * Math.PI) / 30) }))], [246, 246, 244]);
    expect(findSheet(table)).toBeNull();
  });
});

describe("aclarar", () => {
  it("quita las sombras y deja el plano en negro sobre blanco", () => {
    const random = randomFrom(8);
    const { sheet } = paintPlan(randomDrawing(4), { width: 1100, height: 778, walls: "solid", random });
    const { photo, corners } = photograph(sheet, { ...randomShot(random), shade: 0.45, noise: 6 }, random);
    const straight = straighten(photo, corners, straightSize(corners, SIZE.width, SIZE.height, 1100))!;
    expect(whiten(straight)).toBe(true);
    const gray = shrinkToGray(straight, 1100);
    const middle = [...gray.data].filter((_, index) => index % 7 === 0).sort((a, b) => a - b);
    // Lo claro, blanco; lo oscuro, negro; y casi nada entre medias.
    expect(middle[Math.floor(middle.length * 0.3)]).toBeGreaterThan(243);
    expect(middle.filter((value) => value > 110 && value < 225).length / middle.length).toBeLessThan(0.05);
  });

  it("no toca lo que ya está limpio ni una copia en oscuro", () => {
    const random = randomFrom(2);
    const { sheet } = paintPlan(randomDrawing(2), { width: 500, height: 350, walls: "double", random });
    expect(whiten(sheet)).toBe(false);
    expect(whiten(filled(300, 200, [24, 44, 78]))).toBe(false);
  });
});

describe("escala", () => {
  const across = { a: { x: 100, y: 50 }, b: { x: 500, y: 50 }, metres: 8 };
  it("sale de una medida", () => {
    expect(sizeFromOne(across)).toEqual({ x: 0.02, y: 0.02 });
    expect(sizeFromOne({ ...across, metres: 0 })).toBeNull();
    expect(sizeFromOne({ ...across, b: across.a })).toBeNull();
  });
  it("con dos en sentidos distintos corrige lo estirado", () => {
    const up = { a: { x: 300, y: 20 }, b: { x: 310, y: 320 }, metres: 6.6 };
    const size = sizeFromTwo(across, up)!;
    expect(metresOf(across, size)).toBeCloseTo(8, 9);
    expect(metresOf(up, size)).toBeCloseTo(6.6, 9);
    expect(size.y / size.x).toBeCloseTo(1.1, 2);
    // Dos medidas que no pueden ser de la misma imagen, o las dos a lo ancho.
    expect(sizeFromTwo(across, { ...up, metres: 14 })).toBeNull();
    expect(crossed(across, { a: { x: 0, y: 0 }, b: { x: 90, y: 10 } })).toBe(false);
    expect(sizeFromTwo(across, { a: { x: 0, y: 0 }, b: { x: 90, y: 10 }, metres: 2 })).toBeNull();
  });
  it("con la escala del cajetín, un A4 a 1:50 mide 14,85 por 10,5 m", () => {
    const size = sizeFromScale(50, 2);
    expect(size.x * 2 * 841.89).toBeCloseTo(14.85, 2);
    expect(size.y * 2 * 595.28).toBeCloseTo(10.5, 2);
  });
  it("avisa de una medida en centímetros o en milímetros", () => {
    expect(sizeProblem({ x: 0.01, y: 0.01 }, 2000, 1400)).toBeNull();
    expect(sizeProblem({ x: 1, y: 1 }, 2000, 1400)).toContain("400 m");
    expect(sizeProblem({ x: 0.0001, y: 0.0001 }, 2000, 1400)).toContain("metro y medio");
  });
});

describe("pegarse a las paredes", () => {
  const TRUE_WALL = 0.05;

  it("de una foto torcida, y con el dedo a 15 cm de cada esquina, salen las estancias de verdad", () => {
    const errors: number[] = [];
    for (let seed = 1; seed <= 9; seed++) {
      const random = randomFrom(seed * 77);
      const drawing = randomDrawing(seed);
      const painted = paintPlan(drawing, { width: 1700, height: 1202, walls: seed % 2 === 0 ? "double" : "solid", random });
      const shot = { ...randomShot(random, between(random, 0.72, 0.78)), width: 1500, height: 1125 };
      const { photo } = photograph(painted.sheet, shot, random);
      const quad = findSheet(photo);
      if (!quad) continue;
      const straight = straighten(photo, quad, straightSize(quad, shot.width, shot.height, 1700, shot.focal))!;
      whiten(straight);
      const magnet = magnetOf(shrinkToGray(straight, 1700), {
        x: -painted.origin.x / painted.scale,
        y: -painted.origin.y / painted.scale,
        width: straight.width,
        metersPerPixel: painted.sheet.width / straight.width / painted.scale,
      });
      const shake = (value: number): number => value + between(random, -0.15, 0.15);
      let traced = { ...newDrawing("t", "t", new Date(0)), walls: drawing.walls };
      for (const room of drawing.rooms) {
        const real = boxOf(room.vertices);
        const { box } = snapBox(traced, room.kind, { x: shake(real.minX), y: shake(real.minY) }, { x: shake(real.maxX), y: shake(real.maxY) }, 0.2, { magnet, reach: 0.35 });
        errors.push(...[box.minX - real.minX, box.minY - real.minY, box.maxX - real.maxX, box.maxY - real.maxY].map(Math.abs));
        traced = addRoom(traced, room.kind, rectangleOutline(box.minX, box.minY, box.maxX - box.minX, box.maxY - box.minY)).drawing;
      }
    }
    expect(errors.length).toBeGreaterThan(200);
    expect(errors.reduce((sum, error) => sum + error, 0) / errors.length).toBeLessThan(0.025);
    expect(errors.filter((error) => error <= TRUE_WALL).length / errors.length).toBeGreaterThan(0.95);
  }, 60_000);

  /** Una hoja de 10 × 8 m a 100 puntos por metro con un cuarto de 4 × 3 m en (2, 2) y tabiques de 10 cm a dos líneas. */
  const room = () => {
    const sheet = filled(1000, 800, [255, 255, 255]);
    const loop = (x: number, y: number, X: number, Y: number) => {
      const corners = [{ x, y }, { x: X, y }, { x: X, y: Y }, { x, y: Y }];
      corners.forEach((corner, index) => paintLine(sheet, corner, corners[(index + 1) % 4], 2, [30, 30, 30]));
    };
    loop(200, 200, 600, 500);
    loop(190, 190, 610, 510);
    return magnetOf(shrinkToGray(sheet, 1000), { x: 0, y: 0, width: 1000, metersPerPixel: 0.01 });
  };

  it("de las dos líneas de un muro elige la de dentro, y sin pared cerca no inventa nada", () => {
    const magnet = room();
    expect(magnet.near("x", 1.86, 2, 5, 1, 0.3)).toBeCloseTo(2.01, 2);
    expect(magnet.near("x", 6.2, 2, 5, -1, 0.3)).toBeCloseTo(5.99, 2);
    expect(magnet.near("y", 1.9, 2, 6, 1, 0.3)).toBeCloseTo(2.01, 2);
    expect(magnet.near("x", 4, 2, 5, 1, 0.3)).toBeNull();
    // Fuera de la imagen tampoco.
    expect(magnet.near("x", 40, 2, 5, 1, 0.3)).toBeNull();
    expect(magnet.near("x", 2, 60, 90, 1, 0.3)).toBeNull();
  });

  it("al estirar una pared se queda en la de la foto, al centímetro", () => {
    const magnet = room();
    const added = addRoom(newDrawing("p", "p", new Date(0)), "bedroom", rectangleOutline(2.01, 2.01, 3, 2.98));
    const right = edgesOf(added.room).find((edge) => edge.n.x < -0.9)!;
    // Se arrastra 85 cm hacia fuera y la pared está a 98.
    const snap = snapEdge(added.drawing, right, 0.85, 0.1, { magnet, reach: 0.3 });
    expect(snap.by).toBeCloseTo(0.98, 2);
    expect(snap.guides).toHaveLength(1);
    // Sin imagen debajo, de 5 en 5 cm.
    expect(snapEdge(added.drawing, right, 0.83, 0.1).by).toBeCloseTo(0.85, 6);
  });

  it("encuadra el dibujo sin los márgenes de la hoja", () => {
    const sheet = filled(1000, 800, [255, 255, 255]);
    const corners = [{ x: 300, y: 200 }, { x: 700, y: 200 }, { x: 700, y: 600 }, { x: 300, y: 600 }];
    corners.forEach((corner, index) => paintLine(sheet, corner, corners[(index + 1) % 4], 4, [0, 0, 0]));
    // Una mota suelta en el margen no cuenta.
    paintLine(sheet, { x: 900, y: 700 }, { x: 904, y: 700 }, 4, [0, 0, 0]);
    const box = inkBox(shrinkToGray(sheet, 1000))!;
    expect(box.minX).toBeCloseTo(0.298, 2);
    expect(box.maxX).toBeCloseTo(0.702, 2);
    expect(box.minY).toBeCloseTo(0.2475, 2);
    expect(box.maxY).toBeCloseTo(0.7525, 2);
    expect(inkBox(shrinkToGray(filled(200, 200, [255, 255, 255]), 200))).toBeNull();
  });
});

it("los decodificadores de los PDF escaneados son los de la versión de PDF.js que se usa", () => {
  for (const name of ["jbig2.wasm", "openjpeg.wasm", "qcms_bg.wasm"]) expect(readFileSync(`public/pdfjs/${name}`).equals(readFileSync(`node_modules/pdfjs-dist/wasm/${name}`)), name).toBe(true);
});
