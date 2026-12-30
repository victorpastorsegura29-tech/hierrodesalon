import { describe, expect, it } from "vitest";
import { boxOf, pieceMeshes } from "@/app/ver-en-la-pared/piezas";
import { AIR_WIDTHS_CM, DEFAULT_CHOICE, FINISH_KEYS, MECHANISM_KINDS, RADIATOR_ELEMENTS, type PieceChoice } from "@/lib/pared/catalogo";
import type { CameraMesh } from "@/lib/pared/usdz";

// El cuadro pinta sus rótulos en un lienzo del navegador: se prueba allí (tests/navegador/probar-pared.cjs).
const noPanel = () => {
  throw new Error("Aquí no hay cuadros");
};
const make = (change: Partial<PieceChoice>) => pieceMeshes({ ...DEFAULT_CHOICE, ...change }, noPanel);

const choices: Array<[string, Partial<PieceChoice>]> = [
  ...MECHANISM_KINDS.map((item): [string, Partial<PieceChoice>] => [`mecanismo ${item}`, { items: [item] }]),
  ["marco de cuatro, negro", { items: ["socket", "doubleSwitch", "tv", "data"], finish: "black" }],
  ...AIR_WIDTHS_CM.map((airCm): [string, Partial<PieceChoice>] => [`aire de ${airCm}`, { kind: "air", airCm }]),
  ...RADIATOR_ELEMENTS.map((elements): [string, Partial<PieceChoice>] => [`radiador de ${elements}`, { kind: "radiator", elements }]),
  ["termostato", { kind: "thermostat" }],
  ["cargador", { kind: "charger" }],
];

const solid = (meshes: readonly CameraMesh[]) => meshes.filter(({ picture }) => !picture?.shadow);

describe("las piezas", () => {
  it.each(choices)("%s: mallas sin fallos, con la espalda en la pared", async (_, change) => {
    const meshes = await make(change);
    const names = new Map<string, Uint8Array>();
    for (const { positions, normals, uvs, index, picture, color } of meshes) {
      const count = positions.length / 3;
      expect(normals.length).toBe(positions.length);
      if (picture) {
        expect(uvs?.length).toBe(count * 2);
        // Dos dibujos distintos no pueden llamarse igual: en el archivo del iPhone uno taparía al otro.
        expect(names.get(picture.name) ?? picture.png).toEqual(picture.png);
        names.set(picture.name, picture.png);
      }
      expect(index.length % 3).toBe(0);
      expect(Math.max(...index)).toBeLessThan(count);
      expect(positions.every(Number.isFinite)).toBe(true);
      expect(color.every((channel) => channel >= 0 && channel <= 1)).toBe(true);
      for (let at = 0; at < normals.length; at += 3) expect(Math.abs(Math.hypot(normals[at], normals[at + 1], normals[at + 2]) - 1)).toBeLessThan(0.01);
      // Nada atraviesa la pared.
      for (let at = 2; at < positions.length; at += 3) expect(positions[at]).toBeGreaterThan(-0.0005);
    }
  });

  it.each(choices)("%s: las caras miran hacia fuera", async (_, change) => {
    for (const { positions, normals, index } of solid(await make(change))) {
      let [good, bad] = [0, 0];
      const corner = (id: number, from: Float32Array) => [from[id * 3], from[id * 3 + 1], from[id * 3 + 2]];
      for (let at = 0; at < index.length; at += 3) {
        const [a, b, c] = [corner(index[at], positions), corner(index[at + 1], positions), corner(index[at + 2], positions)];
        const [u, v] = [b.map((value, axis) => value - a[axis]), c.map((value, axis) => value - a[axis])];
        const face = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        const area = Math.hypot(...face);
        const said = [0, 1, 2].map((axis) => corner(index[at], normals)[axis] + corner(index[at + 1], normals)[axis] + corner(index[at + 2], normals)[axis]);
        if (face[0] * said[0] + face[1] * said[1] + face[2] * said[2] >= 0) good += area;
        else bad += area;
      }
      expect(bad / (good + bad)).toBeLessThan(0.002);
    }
  });
});

describe("van a su tamaño", () => {
  const size = async (change: Partial<PieceChoice>) => {
    const box = boxOf(await make(change));
    return { width: Math.round((box.right - box.left) * 1000), height: Math.round((box.top - box.bottom) * 1000), depth: box.depth * 1000 };
  };

  it("un marco crece 71 mm con cada mecanismo, sea del color que sea", async () => {
    for (const finish of FINISH_KEYS)
      for (const count of [1, 2, 3, 4]) {
        const { width, height, depth } = await size({ items: Array(count).fill("socket"), finish });
        expect(width).toBe(84 + 71 * (count - 1));
        expect(height).toBe(84);
        expect(depth).toBeGreaterThan(9);
        expect(depth).toBeLessThan(14);
      }
  });

  it("el aire mide el ancho elegido", async () => {
    for (const airCm of AIR_WIDTHS_CM) {
      const { width, height, depth } = await size({ kind: "air", airCm });
      expect(width).toBe(airCm * 10);
      expect(height).toBeGreaterThan(260);
      expect(height).toBeLessThan(340);
      expect(depth).toBeGreaterThan(180);
      expect(depth).toBeLessThan(260);
    }
  });

  it("un radiador es más ancho cuantos más elementos tiene, y siempre igual de alto", async () => {
    const all = await Promise.all(RADIATOR_ELEMENTS.map((elements) => size({ kind: "radiator", elements })));
    const steps = all.slice(1).map(({ width }, at) => (width - all[at].width) / (RADIATOR_ELEMENTS[at + 1] - RADIATOR_ELEMENTS[at]));
    for (const step of steps) expect(step).toBeCloseTo(80, 0);
    expect(new Set(all.map(({ height }) => height)).size).toBe(1);
  });
});

describe("la sombra", () => {
  it.each(choices)("%s: pegada a la pared, y más larga por debajo", async (_, change) => {
    const meshes = await make(change);
    const shadows = meshes.filter(({ picture }) => picture?.shadow);
    expect(shadows).toHaveLength(1);
    const [box, { positions }] = [boxOf(meshes), shadows[0]];
    const ys = [positions[1], positions[4], positions[7], positions[10]];
    expect(Math.max(...[2, 5, 8, 11].map((at) => positions[at]))).toBeLessThan(0.001);
    const [below, above] = [box.bottom - Math.min(...ys), Math.max(...ys) - box.top];
    expect(above).toBeGreaterThan(0);
    expect(below).toBeGreaterThan(above);
  });
});
