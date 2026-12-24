// Muebles de una planta listos para dibujar: sus copias, la sombra que dejan en
// el suelo y la huella de cada uno, para no atravesarlos al andar por dentro.
// Dónde va cada mueble lo decide `lib/planos/mobiliario.ts` y cómo es, `muebles.ts`.
//
// Aquí no se usa three.js ni el DOM: solo cuentas, dentro del trabajador.

import type { BuildingAnalysis, BuildingFloor } from "@/lib/planos/edificio";
import { roomIdAt, type PlanScene } from "@/lib/planos/escena";
import type { LightBake } from "@/lib/planos/luz";
import { furnish, type FurniturePiece } from "@/lib/planos/mobiliario";
import { addFurniture, SINK, type FurnitureSpot } from "./muebles";
import { Floats, InstanceSet, widestFirst, type FurnitureInstance, type InstanceChunk } from "./piezas";

export interface FloorFurniture {
  floorIndex: number;
  instances: Partial<Record<FurnitureInstance, InstanceChunk>>;
  /**
   * Sombra de los muebles en el suelo, con los mismos bordes que la imagen del
   * suelo. Dos números por píxel: apoyo (lo que oscurece alrededor de cada
   * mueble) y sombra del sol.
   */
  shade: { width: number; height: number; data: Uint8Array };
  /** Huella de cada mueble: centro (x, z), eje de su ancho (x, z), medio ancho, medio fondo y altura. */
  footprints: Float32Array;
}

/** Números de cada huella. */
export const FOOTPRINT_STRIDE = 7;

/** Lado de cada píxel de la imagen de sombras y píxeles que tiene como mucho. */
const SHADE_TEXEL_M = 0.025;
const SHADE_MAX_PX = 1100;
/** Hasta dónde llega la sombra de apoyo de un mueble. */
const CONTACT_M = 0.17;
/** Una parte que empieza más alta que esto ya no oscurece el suelo de debajo. */
const CONTACT_HEIGHT_M = 0.45;
/** Las partes más finas que esto (alfombras) no hacen sombra, ni las más pequeñas en planta. */
const THIN_M = 0.03;
const SMALL_M = 0.045;

/** Paso del plano al mundo y dirección del sol: los pone `datos.ts`. */
export interface FurnishWork {
  building: BuildingAnalysis;
  floor: BuildingFloor;
  floorIndex: number;
  scene: PlanScene;
  bake: LightBake;
  place: { x: (planX: number) => number; z: (planY: number) => number; y: (h: number) => number };
  /** Tamaño de la imagen del suelo en metros. */
  sizeX: number;
  sizeZ: number;
  sun: { x: number; y: number; z: number };
}

/** Estancias que se amueblan: en una vivienda, todas; en un edificio, las que no son zonas comunes. */
function furnishedRooms(building: BuildingAnalysis, floor: BuildingFloor): ReadonlySet<number> | undefined {
  if (building.single) return undefined;
  const common = new Set(building.units.filter((unit) => unit.type === "common").map((unit) => unit.key));
  return new Set(floor.analysis.rooms.filter((room) => !common.has(floor.roomUnits[room.id] ?? "")).map((room) => room.id));
}

/** Sitios (a lo ancho de la encimera) en los que se corta el hueco de un fregadero. */
function holesOf(worktop: FurniturePiece, pieces: readonly FurniturePiece[]): number[] {
  const holes: number[] = [];
  for (const piece of pieces) {
    if (piece.kind !== "sink" || piece.room !== worktop.room || piece.facing.x * worktop.facing.x + piece.facing.y * worktop.facing.y < 0.99) continue;
    const dx = piece.x - worktop.x;
    const dy = piece.y - worktop.y;
    const along = -dx * worktop.facing.y + dy * worktop.facing.x;
    const across = dx * worktop.facing.x + dy * worktop.facing.y;
    if (Math.abs(across) < worktop.depthM / 2 && Math.abs(along) < worktop.widthM / 2 - SINK.width / 2 + 0.01) holes.push(along);
  }
  return holes;
}

export function buildFurniture(work: FurnishWork): FloorFurniture {
  const { building, floor, floorIndex, scene, bake, place } = work;
  const map = floor.analysis.floor;
  const pieces = furnish(floor.analysis, scene, furnishedRooms(building, floor));
  const instances = new InstanceSet();
  const footprints = new Floats(FOOTPRINT_STRIDE * 64);
  const shade = new ShadeImage(work);
  for (const piece of pieces) {
    const { facing } = piece;
    const middle = piece.baseM + piece.heightM / 2;
    const spot: FurnitureSpot = {
      x: place.x(piece.x),
      y: place.y(piece.baseM),
      z: place.z(piece.y),
      floorIndex,
      light: bake.around(piece.room, piece.x, piece.y, middle),
      open: (side) => {
        const reach = side * (piece.widthM / 2 + 0.1);
        return [-0.3, 0, 0.3].every((share) => roomIdAt(map, piece.x - facing.y * reach + facing.x * share * piece.depthM, piece.y + facing.x * reach + facing.y * share * piece.depthM) === piece.room);
      },
      holes: piece.kind === "worktop" ? holesOf(piece, pieces) : undefined,
    };
    const before = instances.counts();
    addFurniture(instances, piece, spot);
    shade.add(instances, before, piece);
    const standing = piece.baseM < 1.2 && piece.heightM > THIN_M && (!piece.loose || piece.kind === "chair" || piece.kind === "officeChair");
    if (standing) footprints.push(spot.x, spot.z, -facing.y, -facing.x, piece.widthM / 2, piece.depthM / 2, piece.baseM + piece.heightM);
  }
  const { furnitureBox, furnitureSoft, furnitureRound, furnitureGlass } = instances.done();
  return {
    floorIndex,
    instances: {
      ...(furnitureBox && { furnitureBox: widestFirst(furnitureBox, [1, 1, 1]) }),
      ...(furnitureSoft && { furnitureSoft: widestFirst(furnitureSoft, [1, 1, 1]) }),
      // Los cilindros son de radio 1: a lo ancho miden el doble.
      ...(furnitureRound && { furnitureRound: widestFirst(furnitureRound, [2, 1, 2]) }),
      ...(furnitureGlass && { furnitureGlass }),
    },
    shade: shade.done(),
    footprints: footprints.done(),
  };
}

// ---------------------------------------------------------------------------
// Sombra en el suelo
// ---------------------------------------------------------------------------

type Corner = [number, number];

/** Contorno convexo de unos puntos, en orden. */
function hull(points: Corner[]): Corner[] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const turn = (o: Corner, a: Corner, b: Corner) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: Corner[]) => {
    const line: Corner[] = [];
    for (const point of list) {
      while (line.length >= 2 && turn(line[line.length - 2], line[line.length - 1], point) <= 1e-12) line.pop();
      line.push(point);
    }
    line.pop();
    return line;
  };
  return [...half(sorted), ...half(sorted.reverse())];
}

/** Esquinas de una caja y puntos de los dos cantos de un cilindro de radio 1, los dos de 1 de alto. */
const BOX_CORNERS = [-0.5, 0.5].flatMap((y) => [-0.5, 0.5].flatMap((x) => [-0.5, 0.5].map((z) => [x, y, z] as const)));
const ROUND_CORNERS = [-0.5, 0.5].flatMap((y) => Array.from({ length: 12 }, (_, i) => [Math.cos((i / 12) * Math.PI * 2), y, Math.sin((i / 12) * Math.PI * 2)] as const));

class ShadeImage {
  private width: number;
  private height: number;
  private texel: number;
  private data: Uint8Array;
  constructor(private work: FurnishWork) {
    this.texel = Math.max(SHADE_TEXEL_M, Math.max(work.sizeX, work.sizeZ) / SHADE_MAX_PX);
    this.width = Math.max(1, Math.round(work.sizeX / this.texel));
    this.height = Math.max(1, Math.round(work.sizeZ / this.texel));
    this.data = new Uint8Array(this.width * this.height * 2);
  }

  /** Sombra de las copias que ha añadido un mueble (las que hay de más desde `before`). */
  add(instances: InstanceSet, before: ReadonlyMap<string, number>, piece: FurniturePiece) {
    const { place, sun } = this.work;
    const ground = place.y(0);
    for (const [kind, corners] of [["furnitureBox", BOX_CORNERS], ["furnitureSoft", BOX_CORNERS], ["furnitureRound", ROUND_CORNERS]] as const) {
      const set = instances.of(kind);
      for (let i = before.get(kind) ?? 0; i < set.count; i++) {
        const m = set.matrices.array.subarray(i * 16, i * 16 + 16);
        const taper = set.opacity.array[i];
        let low = Infinity;
        let high = -Infinity;
        const under: Corner[] = [];
        const cast: Corner[] = [];
        for (const [cx, y, cz] of corners) {
          const x = y < 0 ? cx * taper : cx;
          const z = y < 0 ? cz * taper : cz;
          const wx = m[0] * x + m[4] * y + m[8] * z + m[12];
          const h = Math.max(0, m[1] * x + m[5] * y + m[9] * z + m[13] - ground);
          const wz = m[2] * x + m[6] * y + m[10] * z + m[14];
          low = Math.min(low, h);
          high = Math.max(high, h);
          under.push([wx, wz]);
          cast.push([wx - (h * sun.x) / sun.y, wz - (h * sun.z) / sun.y]);
        }
        if (high < THIN_M) continue;
        const outline = hull(under);
        if (low < CONTACT_HEIGHT_M) this.paint(outline, 0, CONTACT_M, 1 - low / CONTACT_HEIGHT_M, piece.room);
        const reach = Math.max(...outline.map((a) => Math.max(...outline.map((b) => Math.hypot(a[0] - b[0], a[1] - b[1])))));
        if (reach > SMALL_M) this.paint(hull(cast), 1, this.texel, 1, piece.room);
      }
    }
  }

  /** Pinta un contorno en un canal, con el borde difuminado hacia fuera en `soft` metros y sin salirse de la estancia. */
  private paint(outline: Corner[], channel: 0 | 1, soft: number, strength: number, room: number) {
    if (outline.length < 3) return;
    const { place, floor } = this.work;
    const map = floor.analysis.floor;
    const { originX, originY } = map.grid;
    const [x0, z0] = [place.x(originX), place.z(originY)];
    const { texel, width, height, data } = this;
    const xs = outline.map((corner) => corner[0]);
    const zs = outline.map((corner) => corner[1]);
    const fromX = Math.max(0, Math.floor((Math.min(...xs) - soft - x0) / texel));
    const toX = Math.min(width - 1, Math.ceil((Math.max(...xs) + soft - x0) / texel));
    const fromY = Math.max(0, Math.floor((z0 - Math.max(...zs) - soft) / texel));
    const toY = Math.min(height - 1, Math.ceil((z0 - Math.min(...zs) + soft) / texel));
    const count = outline.length;
    for (let py = fromY; py <= toY; py++) {
      const z = z0 - (py + 0.5) * texel;
      for (let px = fromX; px <= toX; px++) {
        const index = (py * width + px) * 2 + channel;
        if (data[index] >= strength * 255) continue;
        const x = x0 + (px + 0.5) * texel;
        // Distancia al contorno, con signo: negativa por dentro.
        let inside = true;
        let gap = Infinity;
        for (let i = 0; i < count; i++) {
          const a = outline[i];
          const b = outline[(i + 1) % count];
          const [ux, uz] = [b[0] - a[0], b[1] - a[1]];
          const length = Math.hypot(ux, uz) || 1e-9;
          if (ux * (z - a[1]) - uz * (x - a[0]) < 0) inside = false;
          const along = Math.min(1, Math.max(0, ((x - a[0]) * ux + (z - a[1]) * uz) / (length * length)));
          gap = Math.min(gap, Math.hypot(x - a[0] - ux * along, z - a[1] - uz * along));
        }
        const share = channel === 0 ? (inside ? 1 : Math.max(0, 1 - gap / soft) ** 2) : Math.min(1, Math.max(0, 0.5 + (inside ? gap : -gap) / (soft * 1.6)));
        const value = Math.round(share * strength * 255);
        if (value <= data[index]) continue;
        if (roomIdAt(map, originX + (px + 0.5) * texel, originY + (py + 0.5) * texel) === room) data[index] = value;
      }
    }
  }

  done(): FloorFurniture["shade"] {
    return { width: this.width, height: this.height, data: this.data };
  }
}
