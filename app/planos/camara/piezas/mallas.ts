// Reúne geometrías en mallas de un solo material, que es como las quieren los
// visores de realidad aumentada: cada color con su acabado, por separado, y
// todo en metros.
//
// Las piezas vienen de la mesa de montaje del cuadro (`Mesher`): cada vértice
// trae su color, lo mate que es, si es de metal y cuánta luz le tapan las piezas
// de al lado. Esa sombra se lleva como un color algo más oscuro, por escalones.

import * as THREE from "three";
import type { CameraMesh, CameraPicture } from "@/lib/planos/camara/usdz";

/** Escalones en los que se reparte la sombra de los rincones. */
const SHADE_STEPS = 8;

interface Group extends Omit<CameraMesh, "positions" | "normals" | "uvs" | "index"> {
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
  opacity?: number;
}

export class MeshCollector {
  private groups = new Map<string, Group>();

  private group(look: Omit<CameraMesh, "positions" | "normals" | "uvs" | "index">): Group {
    const { color, glow, roughness, metallic = 0, opacity = 1, picture } = look;
    const key = [...color.map((channel) => channel.toFixed(4)), glow, roughness.toFixed(3), metallic.toFixed(3), opacity, picture?.name ?? ""].join("|");
    let group = this.groups.get(key);
    if (!group) this.groups.set(key, (group = { color, glow, roughness, metallic, opacity, ...(picture ? { picture } : {}), positions: [], normals: [], uvs: picture ? [] : null, index: [], seen: new Map() }));
    return group;
  }

  /** Añade una pieza de `Mesher`. `place`: su sitio en metros (con la escala dentro). */
  add(geometry: THREE.BufferGeometry, place: THREE.Matrix4, { tint, glow = 0, opacity = 1 }: MeshLook = {}): this {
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
      const group = this.group({ color: [color.r * shade, color.g * shade, color.b * shade], glow, roughness: surface.getX(first), metallic: surface.getY(first), opacity });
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
    const group = this.group({ color: [1, 1, 1], glow, roughness, picture });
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

  done(): CameraMesh[] {
    return [...this.groups.values()].map(({ positions, normals, uvs, index, color, glow, roughness, metallic, opacity, picture }) => ({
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
    }));
  }
}
