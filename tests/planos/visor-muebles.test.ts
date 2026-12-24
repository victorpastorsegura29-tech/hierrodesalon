// Dibujo de los muebles del modelo 3D: cada uno cabe en su sitio, su sombra cae
// en su estancia y ponerlos no cambia ninguna cifra. Dónde van se prueba en
// `mobiliario.test.ts`.

import { describe, expect, it } from "vitest";
import { analyzeBuilding } from "@/lib/planos/edificio";
import { EXAMPLE_BUILDINGS, exampleBuildingDxf } from "@/lib/planos/ejemplo-edificio";
import { EXAMPLE_PLANS, exampleDxf } from "@/lib/planos/ejemplos";
import { roomIdAt } from "@/lib/planos/escena";
import { writeDxf } from "@/lib/planos/escribir-dxf";
import { generatePlan } from "@/lib/planos/generador";
import type { FurnitureKind, FurniturePiece } from "@/lib/planos/mobiliario";
import { FOOTPRINT_STRIDE, type FloorFurniture } from "@/app/planos/visor/amueblar";
import { buildFloorData, SceneCache, transferablesOf, type FloorData } from "@/app/planos/visor/datos";
import { addFurniture } from "@/app/planos/visor/muebles";
import { InstanceSet, type InstanceChunk } from "@/app/planos/visor/piezas";
import { randomPlanSpec } from "./aleatorio";
import { fullHouseDxf } from "./casa-completa";
import { furnished, furnitureProblems } from "./comprobar-muebles";

const furnitureOf = (data: FloorData): FloorFurniture => {
  if (!("furniture" in data)) throw new Error("Faltan los muebles");
  return data.furniture;
};

/** Esquinas de una caja de 1 de lado y puntos del canto de un cilindro de 1 de radio. */
const SQUARE = [-0.5, 0.5].flatMap((x) => [-0.5, 0.5].map((z) => [x, z] as const));
const CIRCLE = Array.from({ length: 12 }, (_, i) => [Math.cos((i / 6) * Math.PI), Math.sin((i / 6) * Math.PI)] as const);

/** Puntos de fuera de cada copia, en el mundo. */
function* corners(kind: string, chunk: InstanceChunk): Generator<{ x: number; y: number; z: number }> {
  for (let i = 0; i < chunk.count; i++) {
    const m = chunk.matrices.subarray(i * 16, i * 16 + 16);
    for (const h of [-0.5, 0.5]) {
      // En los muebles, la opacidad es lo ancho que son por abajo; en los cristales es opacidad de verdad.
      const taper = h < 0 && kind !== "furnitureGlass" ? chunk.opacity[i] : 1;
      for (const [x, z] of kind === "furnitureRound" ? CIRCLE : SQUARE) {
        const [cx, cz] = [x * taper, z * taper];
        yield { x: m[0] * cx + m[4] * h + m[8] * cz + m[12], y: m[1] * cx + m[5] * h + m[9] * cz + m[13], z: m[2] * cx + m[6] * h + m[10] * cz + m[14] };
      }
    }
  }
}

/** Cuánto se sale el dibujo de un mueble de la huella y de la altura que tiene reservadas. */
function overhang(piece: FurniturePiece): { side: number; above: number; below: number; copies: number } {
  const instances = new InstanceSet();
  addFurniture(instances, piece, { x: piece.x, y: piece.baseM, z: -piece.y, floorIndex: 0, light: { day: 1, lamp: 1 }, open: () => true });
  const result = { side: 0, above: 0, below: 0, copies: 0 };
  for (const [kind, chunk] of Object.entries(instances.done())) {
    result.copies += chunk.count;
    for (const corner of corners(kind, chunk)) {
      const [dx, dy] = [corner.x - piece.x, -corner.z - piece.y];
      const across = Math.abs(-dx * piece.facing.y + dy * piece.facing.x) - piece.widthM / 2;
      const ahead = Math.abs(dx * piece.facing.x + dy * piece.facing.y) - piece.depthM / 2;
      result.side = Math.max(result.side, across, ahead);
      result.above = Math.max(result.above, corner.y - piece.baseM - piece.heightM);
      result.below = Math.max(result.below, piece.baseM - corner.y);
    }
  }
  return result;
}

/** Lo que asoma a propósito: grifos, cosas encima de las mesas, el copete de la encimera, los latiguillos del termo, los retrovisores… */
const SLACK: Partial<Record<FurnitureKind, { side?: number; above?: number; below?: number }>> = {
  worktop: { above: 0.055 },
  sink: { above: 0.28 },
  basin: { above: 0.16 },
  bath: { above: 0.06 },
  shower: { above: 0.14 },
  heater: { below: 0.17 },
  doubleBed: { above: 0.11 },
  singleBed: { above: 0.11 },
  nightstand: { above: 0.045 },
  desk: { above: 0.22 },
  coffeeTable: { above: 0.06 },
  table: { above: 0.11 },
  console: { above: 0.21 },
  car: { side: 0.12 },
};

describe("dibujo de los muebles", () => {
  const house = furnished(fullHouseDxf());
  const all: FurniturePiece[] = [...house.pieces, ...EXAMPLE_PLANS.flatMap((plan) => furnished(exampleDxf(plan)).pieces)];

  it("la vivienda con garaje, lavadero, despacho y demás sale amueblada y sin nada fuera de sitio", () => {
    expect(furnitureProblems(house.analysis, house.scene, house.pieces)).toEqual([]);
    const kindsIn = (name: RegExp) => new Set(house.pieces.filter((piece) => name.test(house.analysis.rooms.find((room) => room.id === piece.room)!.name)).map((piece) => piece.kind));
    for (const [name, kinds] of [
      [/garaje/i, ["car"]],
      [/lavadero/i, ["washer", "dryer", "radiator"]],
      [/despacho/i, ["desk", "officeChair", "shelf"]],
      [/trastero/i, ["shelf"]],
      [/vestidor/i, ["wardrobe"]],
      [/terraza/i, ["table", "chair"]],
      [/cocina/i, ["hob", "sink", "fridge", "sofa", "tvUnit", "split"]],
      [/dormitorio/i, ["doubleBed", "wardrobe"]],
    ] as Array<[RegExp, FurnitureKind[]]>) {
      for (const kind of kinds) expect(kindsIn(name), `${name}: ${kind}`).toContain(kind);
    }
    // El garaje se cierra con su puerta, no con una cristalera.
    const gates = house.scene.openings.filter((opening) => opening.kind === "garage");
    expect(gates).toHaveLength(1);
    expect(gates[0].widthM).toBeCloseTo(2.6, 1);
    expect(house.scene.openings.some((opening) => opening.kind === "balcony" && opening.rooms[0] === gates[0].rooms[0])).toBe(false);
  });

  it("cada mueble se dibuja dentro de su huella y de su altura", () => {
    const random = Array.from({ length: 14 }, (_, i) => furnished(writeDxf(generatePlan(randomPlanSpec(900 + i * 13, { hard: i % 2 === 1 })).drawing)).pieces).flat();
    const drawn = new Set<FurnitureKind>();
    for (const piece of [...all, ...random]) {
      const { side, above, below, copies } = overhang(piece);
      const slack = SLACK[piece.kind] ?? {};
      drawn.add(piece.kind);
      expect(copies, piece.kind).toBeGreaterThan(0);
      expect(side, `${piece.kind}: por los lados`).toBeLessThanOrEqual((slack.side ?? 0.035) + 1e-6);
      expect(above, `${piece.kind}: por arriba`).toBeLessThanOrEqual((slack.above ?? 0.035) + 1e-6);
      expect(below, `${piece.kind}: por abajo`).toBeLessThanOrEqual((slack.below ?? 0.004) + 1e-6);
    }
    // Entre todos salen casi todos los tipos: que ninguno se quede sin dibujo.
    expect(drawn.size).toBeGreaterThanOrEqual(30);
  }, 60_000);
});

describe("muebles de una planta", () => {
  const building = analyzeBuilding([{ name: "casa.dxf", source: fullHouseDxf() }]);
  const cache = new SceneCache(building);
  const data = buildFloorData(building, { floorIndex: 0, part: "furniture" }, cache);
  const furniture = furnitureOf(data);

  it("la sombra cae en el suelo de las estancias, con los bordes de la imagen del suelo", () => {
    const base = buildFloorData(building, { floorIndex: 0, part: "base" }, cache);
    if (!("base" in base)) throw new Error("Falta la planta");
    const { width, height, data: shade } = furniture.shade;
    expect(shade.length).toBe(width * height * 2);
    const { analysis } = building.floors[0];
    const { originX, originY } = analysis.floor.grid;
    const { surface } = base.base;
    const [sizeX, sizeZ] = [surface.width * surface.texel, surface.height * surface.texel];
    expect(width / height).toBeCloseTo(sizeX / sizeZ, 1);
    let shaded = 0;
    for (let py = 0; py < height; py += 3) {
      for (let px = 0; px < width; px += 3) {
        if (shade[(py * width + px) * 2] === 0 && shade[(py * width + px) * 2 + 1] === 0) continue;
        shaded++;
        expect(roomIdAt(analysis.floor, originX + ((px + 0.5) / width) * sizeX, originY + ((py + 0.5) / height) * sizeZ)).toBeGreaterThan(0);
      }
    }
    expect(shaded).toBeGreaterThan(200);
  });

  it("la huella de cada mueble sirve para no atravesarlo: está dentro de la vivienda y mide lo que mide", () => {
    expect(furniture.footprints.length % FOOTPRINT_STRIDE).toBe(0);
    expect(furniture.footprints.length / FOOTPRINT_STRIDE).toBeGreaterThan(20);
    for (let i = 0; i < furniture.footprints.length; i += FOOTPRINT_STRIDE) {
      const [, , ux, uz, halfWidth, halfDepth, height] = furniture.footprints.subarray(i, i + FOOTPRINT_STRIDE);
      expect(Math.hypot(ux, uz)).toBeCloseTo(1, 5);
      expect(halfWidth).toBeGreaterThan(0.05);
      expect(halfDepth).toBeGreaterThan(0.02);
      expect(height).toBeGreaterThan(0.1);
    }
  });

  it("se mandan al visor sin copiar y todos sus números son buenos", () => {
    const buffers = transferablesOf(data);
    expect(new Set(buffers).size).toBe(buffers.length);
    expect(buffers).toContain(furniture.shade.data.buffer);
    expect(buffers).toContain(furniture.footprints.buffer);
    for (const chunk of Object.values(furniture.instances)) {
      for (const list of [chunk!.matrices, chunk!.colors, chunk!.lights, chunk!.opacity, chunk!.symbols, chunk!.channels]) expect(list.every(Number.isFinite)).toBe(true);
      expect(chunk!.floors.every((floor) => floor === 0)).toBe(true);
    }
  });

  it("ponerlos no cambia nada de la medición", () => {
    const plan = analyzeBuilding([{ name: "piso.dxf", source: exampleDxf(EXAMPLE_PLANS[0]) }]);
    const figures = () => JSON.stringify([plan.floors[0].analysis.circuits, plan.floors[0].analysis.rooms, plan.floors[0].analysis.points, plan.units, plan.totals]);
    const before = figures();
    buildFloorData(plan, { floorIndex: 0, part: "furniture" }, new SceneCache(plan));
    expect(figures()).toBe(before);
  });

  it("en un edificio, las zonas comunes se quedan vacías", () => {
    const example = EXAMPLE_BUILDINGS[0];
    const block = analyzeBuilding([{ name: example.fileName, source: exampleBuildingDxf(example) }]);
    const scenes = new SceneCache(block);
    const common = new Set(block.units.filter((unit) => unit.type === "common").map((unit) => unit.key));
    let pieces = 0;
    for (const [floorIndex, floor] of block.floors.entries()) {
      const { footprints } = furnitureOf(buildFloorData(block, { floorIndex, part: "furniture" }, scenes));
      const base = buildFloorData(block, { floorIndex, part: "base" }, scenes);
      if (!("base" in base)) throw new Error("Falta la planta");
      const { x0, z0 } = base.base.surface;
      const map = floor.analysis.floor;
      for (let i = 0; i < footprints.length; i += FOOTPRINT_STRIDE) {
        const room = roomIdAt(map, map.grid.originX + footprints[i] - x0, map.grid.originY + z0 - footprints[i + 1]);
        expect(common.has(floor.roomUnits[room] ?? "")).toBe(false);
        pieces++;
      }
    }
    expect(pieces).toBeGreaterThan(60);
  }, 60_000);
});
