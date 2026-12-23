import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { linkRanges, MergedLayer } from "@/app/planos/visor/capas";
import type { MeshChunk } from "@/app/planos/visor/datos";

/** Trozo con un triángulo por cada pareja de plantas (planta de un extremo y del otro). */
function chunk(pairs: Array<[number, number]>): MeshChunk {
  const count = pairs.length * 3;
  return {
    count,
    index: Uint32Array.from({ length: count }, (_, i) => i),
    attributes: { aFloors: Float32Array.from({ length: count }, (_, i) => pairs[Math.floor(i / 3)][0] + 1024 * pairs[Math.floor(i / 3)][1]) },
  } as unknown as MeshChunk;
}

const repeat = (pair: [number, number], times: number) => Array.from({ length: times }, () => pair);

describe("capas del visor: montantes de cada planta", () => {
  it("encuentra los tramos que pasan a otra planta y junta los cercanos", () => {
    const near = chunk([...repeat([0, 0], 10), [0, 1], [0, 0], [1, 0], ...repeat([0, 0], 5)]);
    expect(linkRanges(near, 100)).toEqual([130, 139]);
    const far = chunk([[0, 1], ...repeat([0, 0], 2000), [1, 0]]);
    expect(linkRanges(far, 0)).toEqual([0, 3, 6003, 6006]);
    expect(linkRanges(chunk(repeat([2, 2], 4)), 0)).toEqual([]);
  });

  it("los montantes y el resto cubren el trozo entero sin repetir nada", () => {
    const layer = new MergedLayer({ aFloors: 1 }, true, [new THREE.Mesh()]);
    layer.append(chunk([...repeat([0, 0], 4), [0, 1], ...repeat([0, 0], 3)]), 0, "electric");
    layer.append(chunk(repeat([1, 1], 5)), 1, "electric");
    const drawn = () => layer.geometry.groups.map(({ start, count }) => [start, start + count]);
    layer.setFilter((floor) => floor === 1 || "links");
    expect(drawn()).toEqual([[12, 15], [24, 39]]);
    layer.setFilter((floor) => floor === 0 && "rest");
    expect(drawn()).toEqual([[0, 12], [15, 24]]);
    layer.setFilter(() => true);
    expect(drawn()).toEqual([[0, 39]]);
  });
});
