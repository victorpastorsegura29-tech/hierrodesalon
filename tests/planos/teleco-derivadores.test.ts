// La elección automática de derivadores: ninguna otra combinación del catálogo
// deja las tomas más parejas, tampoco en los edificios altos.

import { describe, expect, it } from "vitest";
import type { TelecomModel } from "@/lib/planos/teleco";
import { TAP_CATALOG, tapsWithOutputs } from "@/lib/planos/teleco-catalogo";
import { calculateRtvLevels, DEFAULT_RTV_SETTINGS } from "@/lib/planos/teleco-niveles";

interface FloorCase {
  branch: number;
  outputs: number;
  trunkM: number;
  dropM: number;
  distributor: number;
  nearM: number;
  farM: number;
}

/** Una red con un usuario por derivador, con dos tomas: lo justo para calcular los niveles. */
function networkOf(floors: FloorCase[]): TelecomModel {
  const orders = new Map<number, number>();
  const levels = floors.map((floor, index) => {
    const order = orders.get(floor.branch) ?? 0;
    orders.set(floor.branch, order + 1);
    return { id: `p${index}`, floorKey: `p${index}`, branch: floor.branch, order, trunkM: floor.trunkM, tapOutputs: floor.outputs };
  });
  return {
    units: floors.map((floor, index) => ({
      unitKey: `u${index}`,
      outlets: [floor.nearM, floor.farM].map((lengthM, at) => ({ pointId: index * 2 + at, floorKey: `p${index}`, roomName: "Salón", services: ["rtv"], lengthM })),
    })),
    network: {
      levels,
      split: new Set(floors.map((floor) => floor.branch)).size > 1,
      users: floors.map((floor, index) => ({ unitKey: `u${index}`, levelIds: [`p${index}`], dropM: floor.dropM, distributorOutputs: floor.distributor })),
    },
  } as unknown as TelecomModel;
}

function randomFloors(seed: number, count: number, branches: number): FloorCase[] {
  let state = seed;
  const random = () => (state = (state * 48271) % 2147483647) / 2147483647;
  const pick = <T,>(list: readonly T[]) => list[Math.floor(random() * list.length)];
  return Array.from({ length: count }, (_, index) => {
    const nearM = 1 + random() * 6;
    return { branch: index % branches, outputs: pick([2, 4, 6, 8]), trunkM: 2.7 + random() * 0.8, dropM: 2 + random() * 15, distributor: pick([1, 3, 4, 5, 6]), nearM, farM: nearM + random() * 15 };
  });
}

/** La menor diferencia posible, probando todas las combinaciones. */
function bruteForce(floors: FloorCase[]): number {
  const cable = DEFAULT_RTV_SETTINGS.cableDbPer100m;
  const splits = new Set(floors.map((floor) => floor.branch)).size;
  let best = Infinity;
  const walk = (index: number, through: number[], trunk: number[], min: number, max: number) => {
    if (max - min >= best) return;
    if (index === floors.length) {
      best = max - min;
      return;
    }
    const floor = floors[index];
    const meters = trunk[floor.branch] + floor.trunkM;
    const base = through[floor.branch] + DEFAULT_RTV_SETTINGS.pauLossDb[floor.distributor];
    const low = base + ((meters + floor.dropM + floor.nearM) * cable.low) / 100;
    const high = base + ((meters + floor.dropM + floor.farM) * cable.high) / 100;
    for (const tap of tapsWithOutputs(TAP_CATALOG, floor.outputs)) {
      walk(
        index + 1,
        through.map((value, at) => (at === floor.branch ? value + tap.throughDb : value)),
        trunk.map((value, at) => (at === floor.branch ? meters : value)),
        Math.min(min, low + tap.tapDb),
        Math.max(max, high + tap.tapDb),
      );
    }
  };
  walk(0, Array(splits).fill(0), Array(splits).fill(0), Infinity, -Infinity);
  return best;
}

describe("elección automática de derivadores", () => {
  it.each([1, 2])("en redes al azar de %i ramas es la más pareja de todas", (branches) => {
    for (let seed = 1; seed <= 60; seed++) {
      const floors = randomFloors(seed * 7919, 7, branches);
      expect(calculateRtvLevels(networkOf(floors))!.spreadDb, `semilla ${seed}`).toBeCloseTo(bruteForce(floors), 6);
    }
  });

  it("respeta los derivadores puestos a mano y elige los demás alrededor", () => {
    const model = networkOf(randomFloors(4242, 12, 1));
    const auto = calculateRtvLevels(model)!;
    const fixed = calculateRtvLevels(model, { ...DEFAULT_RTV_SETTINGS, tapChoice: { p3: auto.taps[3].options[0] } })!;
    expect(fixed.taps[3]).toMatchObject({ tapDb: auto.taps[3].options[0], manual: true });
    expect(fixed.spreadDb).toBeGreaterThanOrEqual(auto.spreadDb - 1e-9);
  });

  it("en un edificio de 23 plantas encuentra la solución que cabe en el margen, y sin tardar", () => {
    // Un ático y 22 plantas iguales: cambiando los derivadores de uno en uno se quedaba en 25,1 dB, fuera de margen
    const floors = Array.from({ length: 23 }, (_, index): FloorCase => ({ branch: 0, outputs: index === 0 ? 2 : 4, trunkM: 3, dropM: index === 0 ? 6 : index % 2 ? 4 : 9, distributor: 3, nearM: 2, farM: 14 }));
    const started = performance.now();
    const levels = calculateRtvLevels(networkOf(floors))!;
    expect(performance.now() - started).toBeLessThan(1500);
    expect(levels.spreadDb).toBeCloseTo(22.68, 9);
    expect(levels.feasible).toBe(true);
  });
});
