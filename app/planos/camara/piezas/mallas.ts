// Reúne geometrías en mallas de un solo material, que es como las quieren los
// visores de realidad aumentada: cada color con su acabado, por separado, y
// todo en metros.
//
// Las piezas llegan de dos sitios: las formas de `formas.ts`, en milímetros, y
// la mesa de montaje del cuadro (`Mesher`), en la que cada vértice trae su
// color, lo mate que es, si es de metal y cuánta luz le tapan las de al lado.
//
// Esos visores no oscurecen los rincones, y sin eso un hueco no parece un hueco.
// En las formas la sombra va en un dibujo de un solo color, del negro al suyo:
// cada vértice dice en qué punto está. En lo del cuadro, por escalones.

import * as THREE from "three";
import { encodePng } from "@/lib/planos/camara/png";
import type { CameraMesh, CameraPicture } from "@/lib/planos/camara/usdz";
import type { Skin } from "./acabados";
import type { Shape } from "./formas";

/** Escalones en los que se reparte la sombra de los rincones en lo del cuadro. */
const SHADE_STEPS = 8;
/** Puntos del dibujo con los tonos de un color. */
const TONE = { width: 64, height: 4 };

type Look = Omit<CameraMesh, "positions" | "normals" | "uvs" | "index">;

interface Group extends Look {
  /** Color del que hay que hacer el dibujo de los tonos. */
  tone: string | null;
  positions: number[];
  normals: number[];
  uvs: number[] | null;
  index: number[];
  /** Vértices ya puestos, para no repetirlos. */
  seen: Map<string, number>;
}

export interface MeshLook {
  /** Color para toda la pieza, en vez del que trae. */
  tint?: string;
  glow?: number;
}

export interface ShapeLook {
  /** Grados entre dos caras a partir de los que hay arista. */
  crease?: number;
  /** Luz que llega a cada punto (en milímetros), de 0 a 1. */
  shade?: (x: number, y: number, z: number) => number;
}

/** Del color de una pieza al negro, por si le da menos la luz. */
async function tonePicture(color: string): Promise<CameraPicture> {
  const { width, height } = TONE;
  const pixels = new Uint8Array(width * height * 4);
  const base = new THREE.Color(color);
  for (let x = 0; x < width; x++) {
    const light = (x + 0.5) / width;
    const tone = base.clone().multiplyScalar(light).convertLinearToSRGB();
    for (let y = 0; y < height; y++) pixels.set([tone.r * 255, tone.g * 255, tone.b * 255, 255].map(Math.round), (y * width + x) * 4);
  }
  return { name: `tono-${color.replace("#", "")}`, png: await encodePng(width, height, pixels) };
}

export class MeshCollector {
  private groups = new Map<string, Group>();

  private group(look: Look, tone: string | null = null): Group {
    const { color, glow, roughness, metallic = 0, opacity = 1, picture } = look;
    const key = [...color.map((channel) => channel.toFixed(4)), glow, roughness.toFixed(3), metallic.toFixed(3), opacity, picture?.name ?? tone ?? ""].join("|");
    let group = this.groups.get(key);
    if (!group) this.groups.set(key, (group = { color, glow, roughness, metallic, opacity, ...(picture ? { picture } : {}), tone, positions: [], normals: [], uvs: picture || tone ? [] : null, index: [], seen: new Map() }));
    return group;
  }

  /** Añade una forma, en milímetros. */
  shape(shape: Shape, { color, rough, metal = 0, glow = 0 }: Skin, { crease, shade }: ShapeLook = {}): this {
    const { positions, normals, index } = shape.weld(crease);
    const { r, g, b } = new THREE.Color(color);
    const group = this.group({ color: [r, g, b], glow, roughness: rough, metallic: metal }, shade ? color : null);
    const first = group.positions.length / 3;
    for (let at = 0; at < positions.length; at += 3) {
      group.positions.push(positions[at] / 1000, positions[at + 1] / 1000, positions[at + 2] / 1000);
      if (shade) group.uvs!.push(THREE.MathUtils.clamp(shade(positions[at], positions[at + 1], positions[at + 2]), 0.5 / TONE.width, 1 - 0.5 / TONE.width), 0.5);
    }
    for (const value of normals) group.normals.push(value);
    for (const id of index) group.index.push(first + id);
    return this;
  }

  /** Añade una pieza de `Mesher`. `place`: su sitio en metros (con la escala dentro). */
  add(geometry: THREE.BufferGeometry, place: THREE.Matrix4, { tint, glow = 0 }: MeshLook = {}): this {
    const position = geometry.getAttribute("position");
    const normal = geometry.getAttribute("normal");
    const paint = geometry.getAttribute("aColor");
    const surface = geometry.getAttribute("aSurface");
    const index = geometry.getIndex()!;
    const turn = new THREE.Matrix3().getNormalMatrix(place);
    const point = new THREE.Vector3();
    const color = new THREE.Color();
    for (let at = 0; at < index.count; at += 3) {
      const corners = [index.getX(at), index.getX(at + 1), index.getX(at + 2)];
      const first = corners[0];
      const shade = Math.round((corners.reduce((sum, corner) => sum + surface.getZ(corner), 0) / 3) * SHADE_STEPS) / SHADE_STEPS;
      if (tint) color.set(tint);
      else color.setRGB(paint.getX(first), paint.getY(first), paint.getZ(first), THREE.SRGBColorSpace);
      const group = this.group({ color: [color.r * shade, color.g * shade, color.b * shade], glow, roughness: surface.getX(first), metallic: surface.getY(first) });
      for (const corner of corners) {
        point.fromBufferAttribute(position, corner).applyMatrix4(place);
        const facing = new THREE.Vector3().fromBufferAttribute(normal, corner).applyNormalMatrix(turn);
        group.index.push(this.vertex(group, point, facing));
      }
    }
    return this;
  }

  /** Cara plana con un dibujo impreso: un rectángulo de frente (mirando a +Z), en metros. `uv`: [u0, v0, u1, v1]. */
  print(picture: CameraPicture, rect: readonly [x0: number, y0: number, x1: number, y1: number], z: number, uv: readonly [number, number, number, number], { glow = 0, roughness = 0.4 }: { glow?: number; roughness?: number } = {}): this {
    const group = this.group({ color: picture.shadow ? [0, 0, 0] : [1, 1, 1], glow, roughness, picture });
    const facing = new THREE.Vector3(0, 0, 1);
    const [x0, y0, x1, y1] = rect;
    const [u0, v0, u1, v1] = uv;
    const ids = (
      [
        [x0, y0, u0, v0],
        [x1, y0, u1, v0],
        [x1, y1, u1, v1],
        [x0, y1, u0, v1],
      ] as const
    ).map(([x, y, u, v]) => this.vertex(group, new THREE.Vector3(x, y, z), facing, [u, v]));
    group.index.push(ids[0], ids[1], ids[2], ids[0], ids[2], ids[3]);
    return this;
  }

  private vertex(group: Group, point: THREE.Vector3, facing: THREE.Vector3, uv?: readonly [number, number]): number {
    const key = `${point.x.toFixed(5)},${point.y.toFixed(5)},${point.z.toFixed(5)},${facing.x.toFixed(2)},${facing.y.toFixed(2)},${facing.z.toFixed(2)},${uv ? uv.map((value) => value.toFixed(5)).join() : ""}`;
    const known = group.seen.get(key);
    if (known !== undefined) return known;
    const id = group.positions.length / 3;
    group.seen.set(key, id);
    group.positions.push(point.x, point.y, point.z);
    group.normals.push(facing.x, facing.y, facing.z);
    if (uv && group.uvs) group.uvs.push(...uv);
    return id;
  }

  async done(): Promise<CameraMesh[]> {
    const tones = new Map<string, Promise<CameraPicture>>();
    const pictureOf = ({ picture, tone }: Group) => {
      if (picture || !tone) return picture;
      if (!tones.has(tone)) tones.set(tone, tonePicture(tone));
      return tones.get(tone);
    };
    return Promise.all(
      [...this.groups.values()].map(async (group) => {
        const picture = await pictureOf(group);
        const { positions, normals, uvs, index, color, glow, roughness, metallic, opacity } = group;
        return {
          color,
          glow,
          roughness,
          metallic,
          opacity,
          ...(picture ? { picture } : {}),
          ...(uvs ? { uvs: Float32Array.from(uvs) } : {}),
          positions: Float32Array.from(positions),
          normals: Float32Array.from(normals),
          index: Uint32Array.from(index),
        };
      }),
    );
  }
}
