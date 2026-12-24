// Lo que el visor deja de dibujar para ir suelto: el suelo solo donde lo hay, las
// piezas lejanas sin cantos y nada que no llegue a verse. Ahorrar no puede dejar
// huecos: se comprueba que lo que queda tapa lo mismo.

import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { analyzeBuilding } from "@/lib/planos/edificio";
import { EXAMPLE_BUILDINGS, exampleBuildingDxf } from "@/lib/planos/ejemplo-edificio";
import { EXAMPLE_PLANS, exampleDxf } from "@/lib/planos/ejemplos";
import { writeDxf } from "@/lib/planos/escribir-dxf";
import { generatePlan } from "@/lib/planos/generador";
import { InstanceBatch } from "@/app/planos/visor/capas";
import { BLOCK, blocksOf, buildFloorData, SceneCache, type SurfaceData } from "@/app/planos/visor/datos";
import { bevelBox, bevelCylinder, lampDome, socketFace } from "@/app/planos/visor/geometrias";
import { widestFirst, type InstanceChunk } from "@/app/planos/visor/piezas";
import { blockRects, groundGeometry, SURFACE_PART, surfaceGeometry } from "@/app/planos/visor/suelo";
import { randomPlanSpec } from "./aleatorio";

/** Números al azar que se repiten en cada ejecución. */
function randomizer(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

/** Imagen del suelo de cada planta. */
function surfacesOf(source: string): Array<{ surface: SurfaceData; elevation: number; ceilingM: number }> {
  const building = analyzeBuilding([{ name: "plano.dxf", source }]);
  const cache = new SceneCache(building);
  return building.floors.map((floor, floorIndex) => {
    const data = buildFloorData(building, { floorIndex, part: "base" }, cache);
    if (!("base" in data)) throw new Error("Falta la planta");
    return { surface: data.base.surface, elevation: floor.elevationM, ceilingM: cache.of(floor).ceilingM };
  });
}

/** Rectángulos de un grupo de la geometría, en metros, con su altura, hacia dónde miran y qué son. */
function quadsOf(geometry: THREE.BufferGeometry, group?: number) {
  const position = geometry.getAttribute("position");
  const normal = geometry.getAttribute("normal");
  const kind = geometry.getAttribute("aKind");
  const uv = geometry.getAttribute("uv");
  const index = geometry.getIndex()!;
  const range = group === undefined ? { start: 0, count: index.count } : geometry.groups.find((item) => item.materialIndex === group)!;
  const quads = [];
  for (let i = range.start; i < range.start + range.count; i += 6) {
    const ids = Array.from({ length: 6 }, (_, k) => index.getX(i + k));
    const xs = ids.map((id) => position.getX(id));
    const zs = ids.map((id) => position.getZ(id));
    // Hacia dónde mira de verdad cada triángulo, por el orden de sus esquinas.
    const turns = [0, 3].map((first) => (zs[first + 1] - zs[first]) * (xs[first + 2] - xs[first]) - (xs[first + 1] - xs[first]) * (zs[first + 2] - zs[first]));
    quads.push({
      ids,
      x: [Math.min(...xs), Math.max(...xs)],
      z: [Math.min(...zs), Math.max(...zs)],
      y: position.getY(ids[0]),
      kind: kind.getX(ids[0]),
      up: normal.getY(ids[0]),
      turns,
      uv: ids.map((id) => [uv.getX(id), uv.getY(id)] as const),
      corners: ids.map((id) => [position.getX(id), position.getZ(id)] as const),
    });
  }
  return quads;
}

type Quad = ReturnType<typeof quadsOf>[number];

/** Cuántos píxeles con algo que pintar se quedan fuera de los rectángulos. */
function uncovered({ width, height, texel, x0, z0 }: SurfaceData, quads: Quad[], wanted: (index: number) => boolean): number {
  const covered = new Uint8Array(width * height);
  // Píxeles cuyo centro cae entre dos cotas.
  const inside = (from: number, to: number, size: number) => [Math.max(0, Math.ceil(from / texel - 0.5)), Math.min(size - 1, Math.floor(to / texel - 0.5))];
  for (const { x, z } of quads) {
    const [left, right] = inside(x[0] - x0, x[1] - x0, width);
    const [low, high] = inside(z0 - z[1], z0 - z[0], height);
    for (let py = low; py <= high; py++) covered.fill(1, py * width + left, py * width + right + 1);
  }
  return covered.reduce((missing, done, index) => missing + (!done && wanted(index) ? 1 : 0), 0);
}

function checkSurface({ surface, elevation, ceilingM }: { surface: SurfaceData; elevation: number; ceilingM: number }) {
  const geometry = surfaceGeometry(surface, elevation, ceilingM, 3);
  expect(geometry.groups.map((group) => group.materialIndex)).toEqual([SURFACE_PART.floor, SURFACE_PART.ceiling, SURFACE_PART.caps]);
  // Los tres grupos, uno detrás de otro y sin dejar nada fuera.
  let end = 0;
  for (const group of geometry.groups) {
    expect(group.start).toBe(end);
    expect(group.count).toBeGreaterThan(0);
    end += group.count;
  }
  expect(end).toBe(geometry.getIndex()!.count);
  expect(new Set(geometry.getAttribute("aFloor").array)).toEqual(new Set([3]));

  const [floor, ceiling, caps] = [SURFACE_PART.floor, SURFACE_PART.ceiling, SURFACE_PART.caps].map((part) => quadsOf(geometry, part));
  const wide = surface.width * surface.texel;
  const deep = surface.height * surface.texel;
  // Cada cara mira hacia donde dice su normal, y su dibujo sale del sitio que ocupa.
  const all = [...floor, ...ceiling, ...caps];
  expect(all.filter((quad) => quad.turns.some((turn) => Math.sign(turn) !== quad.up))).toEqual([]);
  const drift = all.flatMap((quad) => quad.uv.flatMap(([u, v], i) => [Math.abs(u * wide - (quad.corners[i][0] - surface.x0)), Math.abs(v * deep - (surface.z0 - quad.corners[i][1]))]));
  expect(Math.max(...drift)).toBeLessThan(1e-4);
  expect(new Set(ceiling.map((quad) => quad.up))).toEqual(new Set([-1]));
  expect(new Set([...floor, ...caps].map((quad) => quad.up))).toEqual(new Set([1]));

  const isFloor = (index: number) => surface.places[index * 4] > 0 || surface.shades[index * 4 + 2] < 255;
  const isWallTop = (index: number) => surface.shades[index * 4 + 3] < 255;
  expect(uncovered(surface, floor.filter((quad) => quad.kind === 0), isFloor)).toBe(0);
  expect(uncovered(surface, ceiling, isFloor)).toBe(0);
  for (const kind of [2, 3]) expect(uncovered(surface, caps.filter((quad) => quad.kind === kind), isWallTop)).toBe(0);
  return { quads: floor.length + ceiling.length + caps.length };
}

describe("suelo del visor: solo donde lo hay", () => {
  it("los bloques marcados quedan cubiertos una sola vez", () => {
    const random = randomizer(7);
    for (let round = 0; round < 60; round++) {
      const nx = 1 + Math.floor(random() * 24);
      const ny = 1 + Math.floor(random() * 24);
      const filled = random();
      const marks = Uint8Array.from({ length: nx * ny }, () => (random() < filled ? BLOCK.floor : 0) | (random() < 0.5 ? BLOCK.wall : 0));
      const covered = new Uint8Array(nx * ny);
      const before = marks.slice();
      for (const [x0, y0, x1, y1] of blockRects({ side: 4, nx, ny, marks }, BLOCK.floor)) {
        expect(x1).toBeGreaterThan(x0);
        expect(y1).toBeGreaterThan(y0);
        for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) covered[y * nx + x]++;
      }
      expect([...covered]).toEqual([...marks].map((mark) => mark & BLOCK.floor));
      expect(marks).toEqual(before);
    }
  });

  it("una planta llena es un solo rectángulo", () => {
    expect(blockRects({ side: 4, nx: 9, ny: 5, marks: new Uint8Array(45).fill(BLOCK.wall) }, BLOCK.wall)).toEqual([[0, 0, 9, 5]]);
    expect(blockRects({ side: 4, nx: 9, ny: 5, marks: new Uint8Array(45).fill(BLOCK.wall) }, BLOCK.floor)).toEqual([]);
  });

  it("cada píxel con algo marca su bloque y los que toca al suavizar", () => {
    const random = randomizer(3);
    for (let round = 0; round < 20; round++) {
      const [width, height] = [20 + Math.floor(random() * 90), 20 + Math.floor(random() * 90)];
      const painted = Array.from({ length: width * height }, () => (random() < 0.02 ? (random() < 0.5 ? BLOCK.floor : BLOCK.wall) : 0));
      const { side, nx, ny, marks } = blocksOf(width, height, 0.05, (index) => painted[index]);
      expect(nx * side).toBeGreaterThanOrEqual(width);
      expect(ny * side).toBeGreaterThanOrEqual(height);
      const expected = new Uint8Array(nx * ny);
      painted.forEach((mark, index) => {
        if (mark === 0) return;
        const [px, py] = [index % width, Math.floor(index / width)];
        for (const dx of [-1, 0, 1]) {
          for (const dy of [-1, 0, 1]) {
            const [x, y] = [px + dx, py + dy];
            if (x >= 0 && y >= 0 && x < nx * side && y < ny * side) expected[Math.floor(y / side) * nx + Math.floor(x / side)] |= mark;
          }
        }
      });
      expect([...marks]).toEqual([...expected]);
    }
  });

  it("en los ejemplos no queda ni un píxel de suelo, techo o muro sin pintar", () => {
    const [flat] = surfacesOf(exampleDxf(EXAMPLE_PLANS[0]));
    // Un piso rectangular es un puñado de rectángulos, no cientos.
    expect(checkSurface(flat).quads).toBeLessThan(120);
    for (const floor of surfacesOf(exampleBuildingDxf(EXAMPLE_BUILDINGS[0]))) checkSurface(floor);
  }, 60_000);

  it("tampoco en planos al azar", () => {
    for (const seed of [5, 42, 131, 377]) {
      for (const floor of surfacesOf(writeDxf(generatePlan(randomPlanSpec(seed, { hard: seed % 2 === 0 })).drawing))) checkSurface(floor);
    }
  }, 60_000);

  it("la sombra del terreno rodea la casa por debajo del suelo", () => {
    const [{ surface, elevation }] = surfacesOf(exampleDxf(EXAMPLE_PLANS[0]));
    const quads = quadsOf(groundGeometry(surface, elevation, 0));
    expect(quads.length).toBeGreaterThan(0);
    for (const quad of quads) {
      expect(quad.y).toBeLessThan(elevation);
      expect(quad.up).toBe(1);
      // Dentro de su imagen: fuera de ella no hay sombra que leer.
      for (const [u, v] of quad.uv) {
        expect(u).toBeGreaterThanOrEqual(-1e-6);
        expect(u).toBeLessThanOrEqual(1 + 1e-6);
        expect(v).toBeGreaterThanOrEqual(-1e-6);
        expect(v).toBeLessThanOrEqual(1 + 1e-6);
      }
    }
  });
});

/** Copias al azar, cada una reconocible por todos sus números. */
function randomChunk(count: number, seed: number): InstanceChunk {
  const random = randomizer(seed);
  const matrices = new Float32Array(count * 16);
  const turn = new THREE.Matrix4();
  for (let i = 0; i < count; i++) {
    const [w, h, d] = [0, 1, 2].map(() => 0.004 + random() ** 3 * 2);
    turn.makeRotationFromEuler(new THREE.Euler(random() * 6, random() * 6, random() * 6));
    turn.scale(new THREE.Vector3(w, h, d)).setPosition(random() * 9, random() * 3, random() * 9);
    turn.toArray(matrices, i * 16);
  }
  const own = (size: number) => Float32Array.from({ length: count * size }, (_, k) => Math.floor(k / size) * 10 + (k % size));
  return { count, matrices, colors: own(3), channels: own(1), floors: own(1), opacity: own(1), symbols: own(1), lights: own(4) };
}

/** Los lados de una copia, del más largo al más corto. */
function sidesOf(matrices: Float32Array, i: number, sides: readonly [number, number, number]): number[] {
  return sides.map((side, axis) => side * Math.hypot(...matrices.subarray(i * 16 + axis * 4, i * 16 + axis * 4 + 3))).sort((a, b) => b - a);
}

describe("copias del visor: de lejos, solo las que se ven", () => {
  it("van de la más ancha a la más fina, sin perder ni mezclar ninguna", () => {
    for (const sides of [[1, 1, 1], [2, 1, 2]] as const) {
      const chunk = randomChunk(400, 11);
      const sorted = widestFirst(chunk, sides);
      expect(sorted.count).toBe(400);
      const widths = sorted.widths!;
      for (let i = 1; i < 400; i++) expect(widths[i]).toBeLessThanOrEqual(widths[i - 1]);
      const seen = new Set<number>();
      for (let i = 0; i < 400; i++) {
        const old = sorted.channels[i] / 10;
        seen.add(old);
        expect(widths[i]).toBeCloseTo(sidesOf(sorted.matrices, i, sides)[1], 5);
        expect([...sorted.matrices.subarray(i * 16, i * 16 + 16)]).toEqual([...chunk.matrices.subarray(old * 16, old * 16 + 16)]);
        for (const [name, size] of [["colors", 3], ["floors", 1], ["opacity", 1], ["symbols", 1], ["lights", 4]] as const) {
          expect([...sorted[name].subarray(i * size, (i + 1) * size)]).toEqual([...chunk[name].subarray(old * size, (old + 1) * size)]);
        }
      }
      expect(seen.size).toBe(400);
    }
  });

  it("al alejarse quita las finas y los cantos, y al acercarse vuelve todo", () => {
    const [near, far] = [new THREE.MeshBasicMaterial(), new THREE.MeshBasicMaterial()];
    const batch = new InstanceBatch(bevelBox(), [near], [5], [far]);
    const chunk = widestFirst(randomChunk(300, 5), [1, 1, 1]);
    batch.append(chunk);
    const [close, away] = batch.meshes;
    const range = () => close.geometry.drawRange;
    const { whole, plain } = close.geometry.userData as Record<"whole" | "plain", { start: number; count: number }>;

    batch.setDetail(true, true, () => true);
    expect([close.visible, away.visible, close.count]).toEqual([true, false, 300]);
    expect(range()).toEqual(whole);

    for (const limit of [0.01, 0.05, 0.3, 5]) {
      batch.setDetail(false, false, (width) => width >= limit);
      const expected = [...chunk.widths!].filter((width) => width >= limit).length;
      expect(away.count).toBe(expected);
      expect([close.visible, away.visible]).toEqual([false, expected > 0]);
      expect(range()).toEqual(plain);
    }
    batch.setDetail(true, true, () => true);
    expect([close.visible, close.count]).toEqual([true, 300]);
    expect(range()).toEqual(whole);
  });

  it("sin material de lejos ni anchos, se dibujan siempre todas", () => {
    const batch = new InstanceBatch(socketFace(), [new THREE.MeshBasicMaterial()], [1]);
    batch.append(randomChunk(20, 9));
    batch.setDetail(false, false, () => false);
    expect(batch.meshes.map((mesh) => [mesh.visible, mesh.count])).toEqual([[true, 20]]);
  });
});

describe("piezas sin cantos", () => {
  /** Volumen que encierran unos triángulos: solo sale bien si no falta ninguna cara. */
  const volume = (geometry: THREE.BufferGeometry, { start, count }: { start: number; count: number }, inset = 0) => {
    const position = geometry.getAttribute("position");
    const insets = geometry.getAttribute("aInset");
    const index = geometry.getIndex()!;
    const at = (i: number) => new THREE.Vector3(position.getX(i) + insets.getX(i) * inset, position.getY(i) + insets.getY(i) * inset, position.getZ(i) + insets.getZ(i) * inset);
    let total = 0;
    for (let i = start; i < start + count; i += 3) total += at(index.getX(i)).dot(at(index.getX(i + 1)).cross(at(index.getX(i + 2)))) / 6;
    return total;
  };

  it("la caja sin cantos es un cubo entero, con la mitad de triángulos o menos", () => {
    const geometry = bevelBox();
    const { whole, plain } = geometry.userData as Record<"whole" | "plain", { start: number; count: number }>;
    expect(plain.count / 3).toBe(12);
    expect(plain.count).toBeLessThanOrEqual(whole.count / 2);
    expect(volume(geometry, plain)).toBeCloseTo(1, 6);
    expect(volume(geometry, whole)).toBeCloseTo(1, 6);
    // Con sus cantos matados sigue cerrada y pierde muy poco.
    expect(volume(geometry, whole, 0.02)).toBeLessThan(1);
    expect(volume(geometry, whole, 0.02)).toBeGreaterThan(0.99);
  });

  it("el cilindro sin cantos sigue cerrado y casi igual de gordo", () => {
    const geometry = bevelCylinder(24);
    const { whole, plain } = geometry.userData as Record<"whole" | "plain", { start: number; count: number }>;
    expect(plain.count).toBeLessThan(whole.count / 3);
    // Doce lados en vez de veinticuatro: lo que encierra un polígono inscrito.
    expect(volume(geometry, whole)).toBeCloseTo(12 * Math.sin(Math.PI / 12), 5);
    expect(volume(geometry, plain)).toBeCloseTo(6 * Math.sin(Math.PI / 6), 5);
  });

  it("los tramos de cada pieza caen dentro de sus índices", () => {
    for (const geometry of [bevelBox(), bevelCylinder(16), socketFace(), lampDome()]) {
      for (const { start, count } of Object.values(geometry.userData as Record<string, { start: number; count: number }>)) {
        expect(count % 3).toBe(0);
        expect(count).toBeGreaterThan(0);
        expect(start + count).toBeLessThanOrEqual(geometry.getIndex()!.count);
      }
    }
  });
});
