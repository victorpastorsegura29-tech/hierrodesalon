// Suelo, techo y remates de una planta: caras planas que dicen con su imagen
// (`SurfaceData`) qué hay en cada sitio. Solo se levantan los rectángulos en los
// que hay algo que pintar, así que la tarjeta gráfica no recorre la planta
// entera para buscar los muros.

import * as THREE from "three";
import { BLOCK, FLAT_PIECE, FLAT_PIECE_STRIDE, type SurfaceData } from "./datos";

/** Partes de la pieza, cada una con su material: suelo, techo y remates. */
export const SURFACE_PART = { floor: 0, ceiling: 1, caps: 2 } as const;

/** Alturas a las que se separan las caras que irían pegadas, para que no parpadeen. */
const CAP_LIFT_M = 0.003;
const FOOTPRINT_LIFT_M = 0.0015;
const STRIP_LIFT_M = 0.003;
/** La sombra del terreno queda un poco por debajo del suelo. */
const GROUND_DROP_M = 0.03;
/** Lo que se pisan dos rectángulos vecinos: sin esto, entre ellos asomaría de vez en cuando un píxel de lo de detrás. */
const OVERLAP_M = 0.002;

/** Junta los bloques con esa marca en los menos rectángulos que puede: primero a lo ancho y luego hacia abajo. Cada uno: desde y hasta, en bloques. */
export function blockRects({ nx, ny, marks }: SurfaceData["blocks"], mark: number): Array<[x0: number, y0: number, x1: number, y1: number]> {
  const left = marks.map((value) => (value & mark ? 1 : 0));
  const rects: Array<[number, number, number, number]> = [];
  for (let y0 = 0; y0 < ny; y0++) {
    for (let x0 = 0; x0 < nx; x0++) {
      if (!left[y0 * nx + x0]) continue;
      let x1 = x0 + 1;
      while (x1 < nx && left[y0 * nx + x1]) x1++;
      let y1 = y0 + 1;
      const wholeRow = (y: number) => {
        for (let x = x0; x < x1; x++) if (!left[y * nx + x]) return false;
        return true;
      };
      while (y1 < ny && wholeRow(y1)) y1++;
      for (let y = y0; y < y1; y++) left.fill(0, y * nx + x0, y * nx + x1);
      rects.push([x0, y0, x1, y1]);
    }
  }
  return rects;
}

class Sheet {
  positions: number[] = [];
  normals: number[] = [];
  uvs: number[] = [];
  kinds: number[] = [];
  index: number[] = [];
  private sizeX: number;
  private sizeZ: number;

  constructor(private surface: SurfaceData) {
    this.sizeX = surface.width * surface.texel;
    this.sizeZ = surface.height * surface.texel;
  }

  vertex(x: number, y: number, z: number, down: boolean, kind: number): number {
    const { x0, z0 } = this.surface;
    this.positions.push(x, y, z);
    this.normals.push(0, down ? -1 : 1, 0);
    this.uvs.push((x - x0) / this.sizeX, (z0 - z) / this.sizeZ);
    this.kinds.push(kind);
    return this.kinds.length - 1;
  }

  /** Cuatro esquinas en el orden de la imagen (la V crece hacia la Y del plano, que es −Z). */
  quad([a, b, c, d]: readonly number[], down: boolean) {
    if (down) this.index.push(a, c, b, a, d, c);
    else this.index.push(a, b, c, a, c, d);
  }

  /** Lo que lleva esa marca, a una altura. */
  blocks(mark: number, y: number, kind: number, down = false) {
    const { blocks, width, height, texel, x0, z0 } = this.surface;
    const across = (block: number, size: number, by: number) => Math.min(size * texel, Math.max(0, Math.min(size, block * blocks.side) * texel + by * OVERLAP_M));
    for (const [bx0, by0, bx1, by1] of blockRects(blocks, mark)) {
      const [left, right] = [x0 + across(bx0, width, -1), x0 + across(bx1, width, 1)];
      const [low, high] = [z0 - across(by0, height, -1), z0 - across(by1, height, 1)];
      this.quad([[left, low], [right, low], [right, high], [left, high]].map(([x, z]) => this.vertex(x, y, z, down, kind)), down);
    }
  }

  done(floorIndex: number): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute("normal", new THREE.Float32BufferAttribute(this.normals, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(this.uvs, 2));
    geometry.setAttribute("aKind", new THREE.Float32BufferAttribute(this.kinds, 1));
    geometry.setAttribute("aFloor", new THREE.Float32BufferAttribute(new Array(this.kinds.length).fill(floorIndex), 1));
    geometry.setIndex(this.index);
    return geometry;
  }
}

/** Suelo, techo y remates de una planta, con sus piezas planas (antepechos y pletinas). `aKind` dice qué es cada cara. */
export function surfaceGeometry(surface: SurfaceData, elevation: number, ceilingM: number, floorIndex: number): THREE.BufferGeometry {
  const sheet = new Sheet(surface);
  const { pieces } = surface;
  const flat = (wanted: (kind: number) => boolean) => {
    for (let i = 0; i < pieces.length; i += FLAT_PIECE_STRIDE) {
      const kind = pieces[i + 8];
      if (!wanted(kind)) continue;
      let corners: Array<[number, number]> = [0, 2, 4, 6].map((k) => [pieces[i + k], pieces[i + k + 1]]);
      // Vista desde arriba, siempre en el mismo sentido.
      const turn = (corners[1][0] - corners[0][0]) * (corners[2][1] - corners[0][1]) - (corners[1][1] - corners[0][1]) * (corners[2][0] - corners[0][0]);
      if (turn > 0) corners = corners.reverse();
      const y = elevation + (kind === FLAT_PIECE.strip ? STRIP_LIFT_M : FOOTPRINT_LIFT_M);
      // Los remates de los antepechos llevan su altura en los decimales del tipo.
      const code = kind + (kind === FLAT_PIECE.sillCap ? pieces[i + 9] / 10 : 0);
      sheet.quad(corners.map(([x, z]) => sheet.vertex(x, y, z, false, code)), false);
    }
  };
  const starts: number[] = [];
  const part = (fill: () => void) => {
    starts.push(sheet.index.length);
    fill();
  };
  part(() => {
    sheet.blocks(BLOCK.floor, elevation, 0);
    flat((kind) => kind !== FLAT_PIECE.sillCap);
  });
  part(() => sheet.blocks(BLOCK.floor, elevation + ceilingM, 1, true));
  part(() => {
    sheet.blocks(BLOCK.wall, elevation + ceilingM + CAP_LIFT_M, 2);
    sheet.blocks(BLOCK.wall, elevation, 3);
    flat((kind) => kind === FLAT_PIECE.sillCap);
  });
  const geometry = sheet.done(floorIndex);
  starts.forEach((start, index) => geometry.addGroup(start, (starts[index + 1] ?? sheet.index.length) - start, index));
  return geometry;
}

/** Sombra de apoyo en el terreno, alrededor de la planta más baja. */
export function groundGeometry(surface: SurfaceData, elevation: number, floorIndex: number): THREE.BufferGeometry {
  const sheet = new Sheet(surface);
  sheet.blocks(BLOCK.ground, elevation - GROUND_DROP_M, 0);
  return sheet.done(floorIndex);
}
