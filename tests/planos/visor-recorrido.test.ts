// Recorrido por dentro del modelo 3D: el plano de situación (contornos limpios,
// estancias con su superficie y nombres que caben) y desde dónde se enseña cada
// estancia al llegar a ella.

import { describe, expect, it } from "vitest";
import { analyzeBuilding, type BuildingAnalysis } from "@/lib/planos/edificio";
import { EXAMPLE_BUILDINGS, exampleBuildingDxf } from "@/lib/planos/ejemplo-edificio";
import { EXAMPLE_PLANS, exampleDxf } from "@/lib/planos/ejemplos";
import { writeDxf } from "@/lib/planos/escribir-dxf";
import { generatePlan } from "@/lib/planos/generador";
import { buildFloorData, SceneCache } from "@/app/planos/visor/datos";
import { bestViewpoint, type RoomSight } from "@/app/planos/visor/mirador";
import { fitName, floorPlanMap, type FloorPlanMap } from "@/app/planos/visor/plano-situacion";
import { simplifyLoop, traceOutlines } from "@/lib/planos/contornos";
import { randomPlanSpec } from "./aleatorio";

type Point = [number, number];

/** Área con signo de un contorno. */
const areaOf = (loop: readonly Point[]): number => loop.reduce((sum, [x, y], i) => sum + (x * loop[(i + 1) % loop.length][1] - loop[(i + 1) % loop.length][0] * y) / 2, 0);

/** Contornos de un trazo «M x yL x y…Z». */
const loopsOf = (path: string): Point[][] =>
  path
    .split("Z")
    .filter(Boolean)
    .map((part) => part.slice(1).split("L").map((pair) => pair.split(" ").map(Number) as Point));

function mapsOf(building: BuildingAnalysis): Array<{ floor: BuildingAnalysis["floors"][number]; plan: FloorPlanMap }> {
  const cache = new SceneCache(building);
  return building.floors.map((floor, floorIndex) => {
    const data = buildFloorData(building, { floorIndex, part: "base" }, cache);
    if (!("base" in data)) throw new Error("Faltan datos");
    return { floor, plan: floorPlanMap(floor.analysis.floor, data.base.walkable) };
  });
}

describe("contornos del plano de situación", () => {
  const cells = (rows: string[]) => ({ width: rows[0].length, height: rows.length, filled: (x: number, y: number) => rows[y][x] === "#" });
  const trace = (rows: string[]) => {
    const { width, height, filled } = cells(rows);
    return traceOutlines(width, height, filled);
  };

  it("sigue el borde y los huecos de dentro, cada uno en un sentido", () => {
    const loops = trace(["#####", "#...#", "#...#", "#####"]);
    expect(loops.map(areaOf).sort((a, b) => a - b)).toEqual([-6, 20]);
  });

  it("dos casillas que solo se tocan por la esquina son dos contornos", () => {
    expect(trace(["#.", ".#"]).map(areaOf)).toEqual([1, 1]);
  });

  it("un muro girado queda en una línea, sin los escalones de las casillas", () => {
    // Una franja con 1 de subida cada 4.
    const strip = Array.from({ length: 40 }, (_, y) => Array.from({ length: 120 }, (_, x) => (y >= x / 4 && y < x / 4 + 10 ? "#" : ".")).join(""));
    const [loop] = trace(strip);
    expect(loop.length).toBeGreaterThan(80);
    expect(simplifyLoop(loop, 1.05).length).toBeLessThan(10);
  });

  it("un escalón suelto junto a una puerta no tuerce el muro", () => {
    // Pasillo de 60 × 10 con dos puertas arriba y un escalón de una casilla al lado de la primera.
    const rows = Array.from({ length: 14 }, (_, y) => Array.from({ length: 60 }, (_, x) => (y >= 4 || (x >= 12 && x < 20) || (x >= 40 && x < 48) || (y === 3 && x >= 20 && x < 22) ? "#" : ".")).join(""));
    const [loop] = trace(rows);
    const clean = simplifyLoop(loop, 1.05);
    clean.forEach(([x, y], i) => {
      const [nx, ny] = clean[(i + 1) % clean.length];
      expect(x === nx || y === ny).toBe(true);
    });
    expect(Math.abs(areaOf(clean) - areaOf(loop))).toBeLessThanOrEqual(2);
  });
});

describe("plano de situación", () => {
  const example = mapsOf(analyzeBuilding([{ name: "piso.dxf", source: exampleDxf(EXAMPLE_PLANS[0]) }]))[0].plan;

  it("el del piso de ejemplo tiene sus siete estancias, a escuadra y con su superficie", () => {
    expect(example.rooms.map((room) => room.name).sort()).toEqual(["Baño", "Cocina", "Dormitorio 1", "Dormitorio 2", "Dormitorio principal", "Pasillo", "Salón"]);
    // Muros exteriores: 10,4 × 8,6 m.
    expect(example.width).toBeCloseTo(10.4, 0);
    expect(example.height).toBeCloseTo(8.6, 0);
    for (const path of [example.outline, example.free, ...example.rooms.map((room) => room.path)]) {
      for (const loop of loopsOf(path)) {
        loop.forEach(([x, y], i) => {
          const [nx, ny] = loop[(i + 1) % loop.length];
          expect(x === nx || y === ny).toBe(true);
        });
      }
    }
  });

  it("cada estancia mide lo que dice y su nombre cae dentro, también en edificios y en planos al azar", () => {
    const buildings = [
      analyzeBuilding([{ name: "piso.dxf", source: exampleDxf(EXAMPLE_PLANS[0]) }]),
      analyzeBuilding([{ name: "edificio.dxf", source: exampleBuildingDxf(EXAMPLE_BUILDINGS[0]) }]),
      ...Array.from({ length: 8 }, (_, i) => analyzeBuilding([{ name: "azar.dxf", source: writeDxf(generatePlan(randomPlanSpec(5 + i * 31, { hard: i % 3 === 2 })).drawing) }])),
    ];
    let rooms = 0;
    for (const building of buildings) {
      for (const { floor, plan } of mapsOf(building)) {
        for (const room of plan.rooms) {
          const loops = loopsOf(room.path);
          const area = loops.reduce((sum, loop) => sum + areaOf(loop), 0);
          // Quitar los escalones mueve el borde menos de una casilla.
          const edge = loops.reduce((sum, loop) => sum + loop.reduce((length, [x, y], i) => length + Math.hypot(loop[(i + 1) % loop.length][0] - x, loop[(i + 1) % loop.length][1] - y), 0), 0);
          expect(Math.abs(area - room.areaM2)).toBeLessThan(0.03 * room.areaM2 + edge * floor.analysis.floor.grid.cell);
          expect(room.widthM).toBeGreaterThan(0);
          expect(room.heightM).toBeGreaterThan(0);
          for (const loop of loops) {
            for (const [x, y] of loop) {
              expect(x).toBeGreaterThanOrEqual(plan.left - 0.06);
              expect(x).toBeLessThanOrEqual(plan.left + plan.width + 0.06);
              expect(y).toBeGreaterThanOrEqual(plan.top - 0.06);
              expect(y).toBeLessThanOrEqual(plan.top + plan.height + 0.06);
            }
          }
          rooms++;
        }
      }
    }
    expect(rooms).toBeGreaterThan(100);
  }, 30_000);

  it("los nombres caben: enteros, en renglones, abreviados o nada", () => {
    expect(fitName("Salón", 80, 40, 11)).toEqual(["Salón"]);
    expect(fitName("Dormitorio principal", 80, 40, 11)).toEqual(["Dormitorio", "principal"]);
    expect(fitName("Dormitorio 2", 58, 40, 11)).toEqual(["Dormitor.", "2"]);
    expect(fitName("Dormitorio 2", 42, 40, 11)).toEqual(["Dorm.", "2"]);
    expect(fitName("Cocina", 36, 40, 11)).toEqual(["Coc."]);
    // Sin alto para dos renglones o sin ancho para tres letras, no se pone.
    expect(fitName("Dormitorio principal", 80, 20, 11)).toBeNull();
    expect(fitName("Baño", 18, 40, 11)).toBeNull();
  });
});

describe("desde dónde se ve cada estancia", () => {
  /** Habitación de 4 × 3 m (X de 0 a 4 y Z de 0 a 3). */
  const room = (extra: Partial<RoomSight> = {}): RoomSight => ({
    minX: 0,
    maxX: 4,
    minZ: 0,
    maxZ: 3,
    areaM2: 12,
    inRoom: (x, z) => x > 0 && x < 4 && z > 0 && z < 3,
    canStand: (x, z) => x > 0.22 && x < 3.78 && z > 0.22 && z < 2.78,
    furniture: () => false,
    leaves: [],
    sights: [],
    halfAngle: 0.8,
    ...extra,
  });

  it("mira hacia la ventana desde el lado contrario", () => {
    const view = bestViewpoint(room({ sights: [{ x: 4, z: 1.5, weight: 0.6 }] }))!;
    expect(view.x).toBeLessThan(1.2);
    const off = Math.atan2(1.5 - view.z, 4 - view.x) - view.angle;
    expect(Math.abs(Math.atan2(Math.sin(off), Math.cos(off)))).toBeLessThan(0.8);
  });

  it("no se pone encima de un mueble ni con la hoja de una puerta delante", () => {
    // Una cama en media habitación y una puerta abierta junto a la esquina.
    const bed = (x: number, z: number, margin: number) => x > 1.8 - margin && z > 0.8 - margin && z < 2.4 + margin;
    const leaf = [0.8, 0, 0.8, 0.8] as const;
    const view = bestViewpoint(room({ furniture: (x, z, margin, tall) => !tall && bed(x, z, margin), leaves: [leaf], sights: [{ x: 4, z: 1.5, weight: 0.5 }] }))!;
    expect(bed(view.x, view.z, 0.1)).toBe(false);
    // Delante no queda la hoja a menos de un metro.
    for (const turn of [-0.25, 0, 0.25]) {
      const [dx, dz] = [Math.cos(view.angle + turn), Math.sin(view.angle + turn)];
      const t = dx === 0 ? Infinity : (0.8 - view.x) / dx;
      const z = view.z + dz * t;
      expect(t > 0 && t < 1 && z > 0 && z < 0.8).toBe(false);
    }
  });

  it("un pasillo se mira a lo largo, desde una punta", () => {
    // 9 × 1,2 m, con puntos de luz en el techo y un interruptor en la pared larga.
    const hall = room({
      maxX: 9,
      maxZ: 1.2,
      areaM2: 10.8,
      inRoom: (x, z) => x > 0 && x < 9 && z > 0 && z < 1.2,
      canStand: (x, z) => x > 0.22 && x < 8.78 && z > 0.22 && z < 0.98,
      sights: [
        { x: 2.5, z: 0.6, weight: 0.1 },
        { x: 6.5, z: 0.6, weight: 0.1 },
        { x: 3, z: 1.2, weight: 0.1 },
      ],
    });
    for (const halfAngle of [0.45, 0.9, 1.1]) {
      const view = bestViewpoint({ ...hall, halfAngle })!;
      expect(Math.min(view.x, 9 - view.x)).toBeLessThan(1.6);
      // A lo largo y hacia la punta más lejana, con menos de 15° de desvío.
      const off = view.x < 4.5 ? view.angle : view.angle - Math.PI;
      expect(Math.abs(Math.atan2(Math.sin(off), Math.cos(off)))).toBeLessThan(0.27);
    }
  });

  it("donde no cabe nadie, no hay sitio", () => {
    expect(bestViewpoint(room({ canStand: () => false }))).toBeNull();
  });

  it("si todo está lleno de muebles, al menos se está dentro", () => {
    const view = bestViewpoint(room({ furniture: () => true }));
    expect(view).not.toBeNull();
    expect(view!.x > 0 && view!.x < 4 && view!.z > 0 && view!.z < 3).toBe(true);
  });
});
