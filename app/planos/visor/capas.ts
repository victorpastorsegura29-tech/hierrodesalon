// Geometría que crece: los trozos de cada planta se van añadiendo a unas pocas
// piezas grandes (una por tipo), sin rehacer lo que ya estaba. Así todo el
// edificio se pinta con unas pocas llamadas de dibujo, tenga las plantas que
// tenga.

import * as THREE from "three";
import type { InstanceChunk, MeshChunk } from "./piezas";

type Drawable = THREE.Mesh | THREE.LineSegments | THREE.Points;

/** Trozo de una planta (y de un modelo, si es de la instalación) dentro de una pieza. */
interface ChunkRange {
  start: number;
  count: number;
  floorIndex: number;
  model: string | null;
  /** Tramos del trozo con lo que pasa a otra planta (montantes): principio y final de cada uno. */
  links: number[];
}

/** Qué se dibuja de un trozo: todo, nada, solo sus montantes o todo menos los montantes. */
export type ChunkPart = boolean | "links" | "rest";
type ChunkFilter = (floorIndex: number, model: string | null) => ChunkPart;

/** Los tramos separados por menos índices que estos se juntan: cada tramo es una llamada de dibujo. */
const LINK_GAP = 3000;

/** Tramos de índices (triángulos enteros) con tubos que van de una planta a otra, a partir de `offset`. */
export function linkRanges(chunk: MeshChunk, offset: number): number[] {
  const floors = chunk.attributes.aFloors;
  const index = chunk.index;
  const ranges: number[] = [];
  if (!floors || !index) return ranges;
  for (let i = 0; i < index.length; i += 3) {
    const pair = floors[index[i]];
    if (pair % 1024 === Math.floor(pair / 1024)) continue;
    const start = offset + i;
    if (ranges.length > 0 && start - ranges[ranges.length - 1] <= LINK_GAP) ranges[ranges.length - 1] = start + 3;
    else ranges.push(start, start + 3);
  }
  return ranges;
}

/**
 * Pieza hecha de trozos de varias plantas (muros, tubos, líneas...). Solo se
 * dibujan los trozos que pasan el filtro (plantas a la vista y modelo puesto):
 * los seguidos van en una sola llamada de dibujo.
 */
export class MergedLayer {
  geometry = new THREE.BufferGeometry();
  vertexCount = 0;
  indexCount = 0;
  private vertexCapacity = 0;
  private indexCapacity = 0;
  private arrays = new Map<string, { array: Float32Array; size: number }>();
  private index: Uint32Array | null;
  private chunks: ChunkRange[] = [];
  private filter: ChunkFilter | null = null;
  /** Si se quiere la pieza entera y cada una de sus pasadas. */
  private wanted = true;
  private passWanted: boolean[];

  constructor(
    spec: Record<string, number>,
    indexed: boolean,
    readonly objects: Drawable[],
  ) {
    this.passWanted = objects.map(() => true);
    for (const [name, size] of Object.entries(spec)) this.arrays.set(name, { array: new Float32Array(0), size });
    this.index = indexed ? new Uint32Array(0) : null;
    this.grow(256, indexed ? 512 : 0);
  }

  private grow(vertexCapacity: number, indexCapacity: number) {
    const geometry = new THREE.BufferGeometry();
    for (const [name, entry] of this.arrays) {
      const next = new Float32Array(vertexCapacity * entry.size);
      next.set(entry.array.subarray(0, this.vertexCount * entry.size));
      entry.array = next;
      const attribute = new THREE.BufferAttribute(next, entry.size);
      attribute.setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute(name, attribute);
    }
    if (this.index) {
      const next = new Uint32Array(indexCapacity);
      next.set(this.index.subarray(0, this.indexCount));
      this.index = next;
      const attribute = new THREE.BufferAttribute(next, 1);
      attribute.setUsage(THREE.DynamicDrawUsage);
      geometry.setIndex(attribute);
    }
    this.vertexCapacity = vertexCapacity;
    this.indexCapacity = indexCapacity;
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e7);
    const old = this.geometry;
    this.geometry = geometry;
    for (const object of this.objects) object.geometry = geometry;
    old.dispose();
    this.updateRange();
  }

  private updateRange() {
    const geometry = this.geometry;
    const total = this.index ? this.indexCount : this.vertexCount;
    geometry.setDrawRange(0, total);
    geometry.clearGroups();
    let drawn = 0;
    let runStart = -1;
    let runEnd = -1;
    const close = () => {
      if (runStart < 0) return;
      geometry.addGroup(runStart, runEnd - runStart, 0);
      drawn += runEnd - runStart;
      runStart = -1;
    };
    const add = (start: number, end: number) => {
      if (end <= start) return;
      if (runStart < 0 || start !== runEnd) {
        close();
        runStart = start;
      }
      runEnd = end;
    };
    for (const chunk of this.chunks) {
      const part = this.filter ? this.filter(chunk.floorIndex, chunk.model) : true;
      const end = chunk.start + chunk.count;
      if (part === true) add(chunk.start, end);
      else if (part === "links") for (let i = 0; i < chunk.links.length; i += 2) add(chunk.links[i], chunk.links[i + 1]);
      else if (part === "rest") {
        let from = chunk.start;
        for (let i = 0; i < chunk.links.length; i += 2) {
          add(from, chunk.links[i]);
          from = chunk.links[i + 1];
        }
        add(from, end);
      }
    }
    close();
    this.objects.forEach((object, index) => {
      object.visible = drawn > 0 && this.wanted && this.passWanted[index];
    });
  }

  /** Enseña u oculta la pieza entera (si tiene algo que pintar). */
  setWanted(wanted: boolean) {
    if (wanted === this.wanted) return;
    this.wanted = wanted;
    this.updateRange();
  }

  /** Enseña u oculta una de las pasadas de la pieza. */
  setObjectWanted(index: number, wanted: boolean) {
    if (index >= this.passWanted.length || this.passWanted[index] === wanted) return;
    this.passWanted[index] = wanted;
    this.updateRange();
  }

  /** Qué trozos se dibujan: los de las plantas y el modelo que deje pasar el filtro. */
  setFilter(filter: ChunkFilter) {
    this.filter = filter;
    this.updateRange();
  }

  /**
   * Añade un trozo de la planta `floorIndex` (y del modelo `model`, si es de la
   * instalación). `remap` cambia los canales del trozo por los del visor.
   */
  append(chunk: MeshChunk, floorIndex: number, model: string | null, remap?: (local: number) => number) {
    if (chunk.count === 0) return;
    const neededVertices = this.vertexCount + chunk.count;
    const neededIndices = this.indexCount + (chunk.index?.length ?? 0);
    if (neededVertices > this.vertexCapacity || (this.index && neededIndices > this.indexCapacity)) {
      this.grow(Math.max(neededVertices, Math.ceil(this.vertexCapacity * 1.6)), this.index ? Math.max(neededIndices, Math.ceil(this.indexCapacity * 1.6)) : 0);
    }
    for (const [name, entry] of this.arrays) {
      const source = chunk.attributes[name];
      const start = this.vertexCount * entry.size;
      if (!source) {
        entry.array.fill(0, start, start + chunk.count * entry.size);
      } else if (name === "aChannel" && remap) {
        for (let i = 0; i < chunk.count; i++) entry.array[start + i] = source[i] < 0 ? source[i] : remap(source[i]);
      } else {
        entry.array.set(source.subarray(0, chunk.count * entry.size), start);
      }
      const attribute = this.geometry.getAttribute(name) as THREE.BufferAttribute;
      attribute.addUpdateRange(start, chunk.count * entry.size);
      attribute.needsUpdate = true;
    }
    if (this.index && chunk.index) {
      const offset = this.vertexCount;
      const start = this.indexCount;
      for (let i = 0; i < chunk.index.length; i++) this.index[start + i] = chunk.index[i] + offset;
      const attribute = this.geometry.getIndex()!;
      attribute.addUpdateRange(start, chunk.index.length);
      attribute.needsUpdate = true;
      this.indexCount += chunk.index.length;
      this.chunks.push({ start, count: chunk.index.length, floorIndex, model, links: linkRanges(chunk, start) });
    } else if (!this.index) {
      this.chunks.push({ start: this.vertexCount, count: chunk.count, floorIndex, model, links: [] });
    }
    this.vertexCount = neededVertices;
    this.updateRange();
  }

  dispose() {
    this.geometry.dispose();
  }
}

/** Atributos de cada copia, además de su matriz y su color: nombre, números por copia y de dónde salen. */
const INSTANCE_ATTRIBUTES: ReadonlyArray<[string, number, "channels" | "floors" | "opacity" | "symbols" | "lights"]> = [
  ["aChannel", 1, "channels"],
  ["aFloor", 1, "floors"],
  ["aOpacity", 1, "opacity"],
  ["aSymbol", 1, "symbols"],
  ["aLight", 4, "lights"],
];

/**
 * Copias de una pieza (caja, cilindro...) de todas las plantas, en una o varias
 * pasadas. `far` son los materiales de lejos: uno por pasada, con una cuenta más
 * corta. De lejos también se dibuja sin sus cantos (muchos menos triángulos) y,
 * si las copias van por anchos, sin las que ya no se verían.
 */
export class InstanceBatch {
  /** Las pasadas de cerca y, detrás, las de lejos. */
  readonly meshes: THREE.InstancedMesh[];
  count = 0;
  /** El canto más ancho de sus copias, en metros. */
  maxBevel = 0;
  private capacity = 0;
  private geometry: THREE.BufferGeometry;
  /** Si se quiere la pieza entera y cada una de sus pasadas. */
  private wanted = true;
  private wantedPass: boolean[];
  private bevels: boolean | null = null;
  private near = true;
  /** Ancho de cada copia, si han llegado de más a menos (`widestFirst`). */
  private widths: Float32Array | null = null;

  constructor(
    base: THREE.BufferGeometry,
    private materials: THREE.Material[],
    renderOrders: number[],
    private far: THREE.Material[] = [],
  ) {
    this.geometry = base.clone();
    this.wantedPass = materials.map(() => true);
    this.meshes = [...materials, ...far].map((material, index) => {
      const mesh = new THREE.InstancedMesh(this.geometry, material, 1);
      mesh.frustumCulled = false;
      mesh.renderOrder = renderOrders[index % materials.length] ?? 0;
      mesh.count = 0;
      mesh.visible = false;
      return mesh;
    });
    this.setDetail(true, true);
    this.grow(16);
  }

  /** Con sus cantos o sin ellos, con el material de cerca o el de lejos (si lo tiene) y solo con las copias lo bastante anchas (si van por anchos). */
  setDetail(bevels: boolean, near = true, wideEnough: (widthM: number) => boolean = () => true) {
    if (bevels !== this.bevels) {
      this.bevels = bevels;
      const range: { start: number; count: number } = bevels ? this.geometry.userData.whole : this.geometry.userData.plain;
      this.geometry.setDrawRange(range.start, range.count);
    }
    this.near = near || this.far.length === 0;
    if (this.widths) {
      let [drawn, end] = [0, this.count];
      while (drawn < end) {
        const middle = (drawn + end) >> 1;
        if (wideEnough(this.widths[middle])) drawn = middle + 1;
        else end = middle;
      }
      for (const mesh of this.meshes) mesh.count = drawn;
    }
    this.show();
  }

  private show() {
    const passes = this.materials.length;
    this.meshes.forEach((mesh, index) => (mesh.visible = this.wanted && mesh.count > 0 && this.wantedPass[index % passes] && index < passes === this.near));
  }

  private grow(capacity: number) {
    const copy = (old: THREE.BufferAttribute | null | undefined, size: number) => {
      const array = new Float32Array(capacity * size);
      if (old) array.set((old.array as Float32Array).subarray(0, this.count * size));
      const attribute = new THREE.InstancedBufferAttribute(array, size);
      attribute.setUsage(THREE.DynamicDrawUsage);
      return attribute;
    };
    const first = this.meshes[0];
    const matrix = copy(this.capacity > 0 ? first.instanceMatrix : null, 16);
    const color = copy(this.capacity > 0 ? first.instanceColor : null, 3);
    for (const [name, size] of INSTANCE_ATTRIBUTES) {
      this.geometry.setAttribute(name, copy(this.capacity > 0 ? (this.geometry.getAttribute(name) as THREE.BufferAttribute) : null, size));
    }
    for (const mesh of this.meshes) {
      mesh.instanceMatrix = matrix;
      mesh.instanceColor = color;
    }
    this.capacity = capacity;
  }

  setWanted(wanted: boolean) {
    this.wanted = wanted;
    this.show();
  }

  setPassWanted(pass: number, wanted: boolean) {
    this.wantedPass[pass] = wanted;
    this.show();
  }

  /** Añade las copias de un trozo y devuelve dónde empiezan. */
  append(chunk: InstanceChunk, remap?: (local: number) => number): number {
    const start = this.count;
    if (chunk.count === 0) return start;
    if (this.count + chunk.count > this.capacity) this.grow(Math.max(this.count + chunk.count, Math.ceil(this.capacity * 1.6)));
    const first = this.meshes[0];
    const write = (attribute: THREE.BufferAttribute, source: Float32Array, size: number, map?: (value: number) => number) => {
      const array = attribute.array as Float32Array;
      if (map) for (let i = 0; i < chunk.count; i++) array[start + i] = map(source[i]);
      else array.set(source.subarray(0, chunk.count * size), start * size);
      attribute.addUpdateRange(start * size, chunk.count * size);
      attribute.needsUpdate = true;
    };
    write(first.instanceMatrix, chunk.matrices, 16);
    write(first.instanceColor!, chunk.colors, 3);
    for (const [name, size, source] of INSTANCE_ATTRIBUTES) {
      const map = name === "aChannel" && remap ? (value: number) => (value < 0 ? value : remap(value)) : undefined;
      write(this.geometry.getAttribute(name) as THREE.BufferAttribute, chunk[source], size, map);
    }
    for (let i = 0; i < chunk.count; i++) this.maxBevel = Math.max(this.maxBevel, chunk.lights[i * 4 + 3]);
    this.widths = start === 0 ? (chunk.widths ?? null) : null;
    this.count += chunk.count;
    for (const mesh of this.meshes) mesh.count = this.count;
    this.show();
    return start;
  }

  /** Cambia la opacidad de unas copias (hojas de puerta que se aclaran). */
  setOpacity(index: number, opacity: number) {
    const attribute = this.geometry.getAttribute("aOpacity") as THREE.BufferAttribute;
    (attribute.array as Float32Array)[index] = opacity;
    attribute.addUpdateRange(index, 1);
    attribute.needsUpdate = true;
  }

  /** Cambia el color de una copia (piezas que siguen al tema). */
  setColor(index: number, color: THREE.Color) {
    const attribute = this.meshes[0].instanceColor!;
    (attribute.array as Float32Array).set([color.r, color.g, color.b], index * 3);
    attribute.addUpdateRange(index * 3, 3);
    attribute.needsUpdate = true;
  }

  /** Canal de una copia (para saber qué copias siguen al tema). */
  channelAt(index: number): number {
    return (this.geometry.getAttribute("aChannel").array as Float32Array)[index];
  }

  dispose() {
    this.geometry.dispose();
    for (const mesh of this.meshes) mesh.dispose();
  }
}
