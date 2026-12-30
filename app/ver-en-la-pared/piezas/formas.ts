// Formas con las que se hacen las piezas que se ven con la cámara: contornos que
// se van metiendo hacia dentro según suben (placas, teclas, carcasas), tornos,
// tubos y tapas. Las medidas, en milímetros: la X hacia la derecha de quien mira
// la pared, la Y hacia arriba y la Z hacia fuera.
//
// Cada forma son triángulos sueltos. Las normales se sacan al final: entre caras
// casi seguidas se reparten, según lo grande que es cada una, y así un canto
// redondeado con cuatro cortes se ve redondo y la cara plana sigue plana.

import * as THREE from "three";

export type Pair = readonly [number, number];
export type Triple = readonly [number, number, number];

/** Contorno cerrado, en sentido antihorario, metido hacia dentro lo que se pida. Siempre con los mismos puntos. */
export type Outline = (inset: number) => Pair[];

interface Middle {
  x?: number;
  y?: number;
}

/** Rectángulo de esquinas redondeadas. */
export function slab(width: number, height: number, radius: number, { x = 0, y = 0 }: Middle = {}, steps = 6): Outline {
  return (inset) => {
    const [halfW, halfH] = [width / 2 - inset, height / 2 - inset];
    const r = Math.max(0.02, Math.min(radius - inset, halfW, halfH));
    return ([[1, -1, -90], [1, 1, 0], [-1, 1, 90], [-1, -1, 180]] as const).flatMap(([sideX, sideY, from]) =>
      Array.from({ length: steps + 1 }, (_, step): Pair => {
        const angle = THREE.MathUtils.degToRad(from + (step / steps) * 90);
        return [x + sideX * (halfW - r) + Math.cos(angle) * r, y + sideY * (halfH - r) + Math.sin(angle) * r];
      }),
    );
  };
}

export function disc(radius: number, { x = 0, y = 0 }: Middle = {}, steps = 40): Outline {
  return (inset) =>
    Array.from({ length: steps }, (_, step): Pair => {
      const angle = (step / steps) * Math.PI * 2;
      return [x + Math.cos(angle) * (radius - inset), y + Math.sin(angle) * (radius - inset)];
    });
}

/** Contorno cualquiera, dado por sus puntos: cada lado se mete hacia dentro en paralelo. */
export function polygon(points: readonly Pair[]): Outline {
  return (inset) =>
    points.map((point, at) => {
      if (inset === 0) return point;
      const [before, after] = [inward(points[(at + points.length - 1) % points.length], point), inward(point, points[(at + 1) % points.length])];
      const share = inset / Math.max(0.3, 1 + before[0] * after[0] + before[1] * after[1]);
      return [point[0] + (before[0] + after[0]) * share, point[1] + (before[1] + after[1]) * share];
    });
}

/** Línea quebrada cerrada con las esquinas redondeadas: cada punto lleva su radio. */
export function fillet(points: ReadonlyArray<readonly [x: number, y: number, radius?: number]>, steps = 6): Pair[] {
  return points.flatMap(([x, y, radius = 0], at): Pair[] => {
    const [before, after] = [points[(at + points.length - 1) % points.length], points[(at + 1) % points.length]];
    const [ax, ay] = [before[0] - x, before[1] - y];
    const [bx, by] = [after[0] - x, after[1] - y];
    const [a, b] = [Math.hypot(ax, ay), Math.hypot(bx, by)];
    const half = Math.acos(THREE.MathUtils.clamp((ax * bx + ay * by) / (a * b), -1, 1)) / 2;
    if (radius <= 0 || half > Math.PI / 2 - 0.01) return [[x, y]];
    // Hasta dónde llega el redondeo por cada lado, sin pasar de la mitad.
    const reach = Math.min(radius / Math.tan(half), a / 2, b / 2);
    const [from, to]: [Pair, Pair] = [[x + (ax / a) * reach, y + (ay / a) * reach], [x + (bx / b) * reach, y + (by / b) * reach]];
    return Array.from({ length: steps + 1 }, (_, step): Pair => {
      const t = step / steps;
      const [p, q, r] = [(1 - t) ** 2, 2 * t * (1 - t), t ** 2];
      return [from[0] * p + x * q + to[0] * r, from[1] * p + y * q + to[1] * r];
    });
  });
}

/** Normal de un lado hacia dentro de la forma. */
function inward([x0, y0]: Pair, [x1, y1]: Pair): Pair {
  const length = Math.hypot(x1 - x0, y1 - y0) || 1;
  return [-(y1 - y0) / length, (x1 - x0) / length];
}

/** Cuarto de vuelta de un perfil: de (metido, altura) `from` a `to`, saliendo recto hacia arriba o hacia dentro. */
export function rounded(from: Pair, to: Pair, first: "up" | "in", steps = 4): Pair[] {
  return Array.from({ length: steps + 1 }, (_, step): Pair => {
    const angle = (step / steps) * (Math.PI / 2);
    const [slow, fast] = [1 - Math.cos(angle), Math.sin(angle)];
    const [along, up] = first === "up" ? [slow, fast] : [fast, slow];
    return [from[0] + (to[0] - from[0]) * along, from[1] + (to[1] - from[1]) * up];
  });
}

export class Shape {
  /** Nueve números por triángulo. */
  private corners: number[] = [];

  get triangles(): number {
    return this.corners.length / 9;
  }

  triangle(a: Triple, b: Triple, c: Triple): this {
    this.corners.push(...a, ...b, ...c);
    return this;
  }

  quad(a: Triple, b: Triple, c: Triple, d: Triple): this {
    return this.triangle(a, b, c).triangle(a, c, d);
  }

  /** Banda entre dos anillos con los mismos puntos: mira hacia la derecha de quien sube por ella. */
  band(low: readonly Triple[], high: readonly Triple[], closed = true): this {
    const count = low.length;
    for (let at = 0; at < (closed ? count : count - 1); at++) {
      const next = (at + 1) % count;
      this.quad(low[at], low[next], high[next], high[at]);
    }
    return this;
  }

  /**
   * Superficie que sigue un perfil alrededor de un contorno. Cada punto del
   * perfil es [metido hacia dentro, altura]: subiendo, mira hacia fuera; metido
   * sin subir, hacia quien mira, y bajando, hacia dentro (las paredes de un hueco).
   */
  sweep(outline: Outline, profile: readonly Pair[]): this {
    const rings = profile.map(([inset, z]) => outline(inset).map(([x, y]): Triple => [x, y, z]));
    for (let at = 0; at + 1 < rings.length; at++) this.band(rings[at], rings[at + 1]);
    return this;
  }

  /** Torno: el perfil es [radio, altura]. */
  lathe(profile: readonly Pair[], { x = 0, y = 0 }: Middle = {}, steps = 40): this {
    return this.sweep(disc(0, { x, y }, steps), profile.map(([radius, z]) => [-radius, z]));
  }

  /** Cara plana de un contorno, con sus agujeros. */
  cap(contour: readonly Pair[], z: number, { holes = [], back = false }: { holes?: ReadonlyArray<readonly Pair[]>; back?: boolean } = {}): this {
    // Una esquina muy cerrada repite puntos, y con puntos repetidos no se puede trocear.
    const loops = [contour, ...holes].map((loop) => loop.filter(([x, y], id) => Math.hypot(x - loop[(id + 1) % loop.length][0], y - loop[(id + 1) % loop.length][1]) > 1e-4));
    const [outer, ...inner] = loops.map((loop) => loop.map(([x, y]) => new THREE.Vector2(x, y)));
    const points = loops.flat();
    for (const face of THREE.ShapeUtils.triangulateShape(outer, inner)) {
      const [p, q, r] = face.map((id): Triple => [points[id][0], points[id][1], z]);
      const front = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]) > 0;
      if (front !== back) this.triangle(p, q, r);
      else this.triangle(p, r, q);
    }
    return this;
  }

  /** Cuerpo macizo de cantos redondeados, con la espalda abierta (va contra la pared). */
  solid(outline: Outline, z0: number, z1: number, round = 0.5, steps = 3): this {
    const edge = round > 0 ? rounded([0, z1 - round], [round, z1], "up", steps) : [[0, z1] as const];
    return this.sweep(outline, [[0, z0], ...edge]).cap(outline(round), z1);
  }

  /** Tubo por una línea de puntos. `radius` puede cambiar a lo largo (de 0 a 1). */
  tube(path: readonly Triple[], radius: number | ((share: number) => number), sides = 12, closed = false): this {
    const points = path.map((point) => new THREE.Vector3(...point));
    const count = points.length;
    const tangents = points.map((_, at) => {
      const [before, after] = closed ? [points[(at + count - 1) % count], points[(at + 1) % count]] : [points[Math.max(0, at - 1)], points[Math.min(count - 1, at + 1)]];
      return after.clone().sub(before).normalize();
    });
    // El primer lado, en cualquier dirección que no sea la del tubo; los demás lo arrastran sin retorcerlo.
    const side = new THREE.Vector3(Math.abs(tangents[0].x) < 0.9 ? 1 : 0, Math.abs(tangents[0].x) < 0.9 ? 0 : 1, 0).cross(tangents[0]).normalize();
    const rings: Triple[][] = [];
    for (let at = 0; at < count; at++) {
      if (at > 0) side.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(tangents[at - 1], tangents[at])).normalize();
      const other = tangents[at].clone().cross(side);
      const r = typeof radius === "number" ? radius : radius(at / (count - 1));
      rings.push(
        Array.from({ length: sides }, (_, step): Triple => {
          const angle = (step / sides) * Math.PI * 2;
          const point = points[at].clone().addScaledVector(side, Math.cos(angle) * r).addScaledVector(other, Math.sin(angle) * r);
          return [point.x, point.y, point.z];
        }),
      );
    }
    for (let at = 0; at + 1 < count; at++) this.band(rings[at], rings[at + 1]);
    if (closed) return this;
    for (const [ring, end] of [
      [rings[0], 0],
      [rings[count - 1], count - 1],
    ] as const) {
      const middle: Triple = [points[end].x, points[end].y, points[end].z];
      for (let step = 0; step < sides; step++) {
        const [a, b] = [ring[step], ring[(step + 1) % sides]];
        if (end === 0) this.triangle(middle, b, a);
        else this.triangle(middle, a, b);
      }
    }
    return this;
  }

  /** Lleva cada punto a otro sitio. No vale para reflejar (las caras quedarían del revés): para eso, `mirror`. */
  map(move: (point: Triple) => Triple): this {
    const moved: number[] = [];
    for (let at = 0; at < this.corners.length; at += 3) moved.push(...move([this.corners[at], this.corners[at + 1], this.corners[at + 2]]));
    this.corners = moved;
    return this;
  }

  shift(x: number, y: number, z = 0): this {
    return this.map((point) => [point[0] + x, point[1] + y, point[2] + z]);
  }

  /** Lo que se ha hecho mirando hacia +Z pasa a mirar hacia +X: el perfil (X, Y) queda en (Y, Z). */
  toSide(): this {
    return this.map(([x, y, z]) => [z, x, y]);
  }

  /** Lo que se ha hecho mirando hacia +Z pasa a mirar hacia abajo: lo de arriba queda contra la pared. */
  toFloor(): this {
    return this.map(([x, y, z]) => [x, -z, y]);
  }

  /** Gira alrededor de un eje que pasa por `through`, en grados. */
  turn(axis: "x" | "y" | "z", degrees: number, through: Triple = [0, 0, 0]): this {
    const matrix = new THREE.Matrix4()[axis === "x" ? "makeRotationX" : axis === "y" ? "makeRotationY" : "makeRotationZ"](THREE.MathUtils.degToRad(degrees));
    const point = new THREE.Vector3();
    return this.map(([x, y, z]) => {
      point.set(x - through[0], y - through[1], z - through[2]).applyMatrix4(matrix);
      return [point.x + through[0], point.y + through[1], point.z + through[2]];
    });
  }

  /** La misma forma al otro lado del eje de la Y, además de la que había. */
  mirror(): this {
    const { corners } = this;
    const other: number[] = [];
    for (let at = 0; at < corners.length; at += 9) for (const corner of [0, 2, 1]) other.push(-corners[at + corner * 3], corners[at + corner * 3 + 1], corners[at + corner * 3 + 2]);
    this.corners = [...corners, ...other];
    return this;
  }

  add(other: Shape): this {
    for (const value of other.corners) this.corners.push(value);
    return this;
  }

  /**
   * Puntos, normales y triángulos, ya soldados. Dos caras se reparten la luz si
   * no hacen más de `crease` grados entre ellas.
   */
  weld(crease = 40): { positions: number[]; normals: number[]; index: number[] } {
    const { corners } = this;
    const limit = Math.cos(THREE.MathUtils.degToRad(crease));
    const count = corners.length / 9;
    /** Normal de cada triángulo, tan larga como el doble de su superficie. */
    const faces = new Float64Array(count * 3);
    const keys: string[] = [];
    const around = new Map<string, number[]>();
    for (let face = 0; face < count; face++) {
      const at = face * 9;
      const [ux, uy, uz] = [corners[at + 3] - corners[at], corners[at + 4] - corners[at + 1], corners[at + 5] - corners[at + 2]];
      const [vx, vy, vz] = [corners[at + 6] - corners[at], corners[at + 7] - corners[at + 1], corners[at + 8] - corners[at + 2]];
      faces.set([uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx], face * 3);
      const flat = Math.hypot(faces[face * 3], faces[face * 3 + 1], faces[face * 3 + 2]) < 1e-9;
      for (let corner = 0; corner < 3; corner++) {
        const key = [0, 1, 2].map((axis) => Math.round(corners[at + corner * 3 + axis] * 1e4)).join();
        keys.push(key);
        // Un triángulo sin superficie no cuenta.
        if (flat) continue;
        const list = around.get(key);
        if (list) list.push(face);
        else around.set(key, [face]);
      }
    }
    const result = { positions: [] as number[], normals: [] as number[], index: [] as number[] };
    const seen = new Map<string, number>();
    for (let face = 0; face < count; face++) {
      const [nx, ny, nz] = faces.subarray(face * 3, face * 3 + 3);
      const size = Math.hypot(nx, ny, nz);
      if (size < 1e-9) continue;
      for (let corner = 0; corner < 3; corner++) {
        const key = keys[face * 3 + corner];
        let [x, y, z] = [0, 0, 0];
        for (const other of around.get(key)!) {
          const [ox, oy, oz] = faces.subarray(other * 3, other * 3 + 3);
          if (ox * nx + oy * ny + oz * nz < limit * size * Math.hypot(ox, oy, oz)) continue;
          x += ox;
          y += oy;
          z += oz;
        }
        const length = Math.hypot(x, y, z) || 1;
        const vertex = `${key}|${(x / length).toFixed(2)},${(y / length).toFixed(2)},${(z / length).toFixed(2)}`;
        let id = seen.get(vertex);
        if (id === undefined) {
          id = result.positions.length / 3;
          seen.set(vertex, id);
          const at = face * 9 + corner * 3;
          result.positions.push(corners[at], corners[at + 1], corners[at + 2]);
          result.normals.push(x / length, y / length, z / length);
        }
        result.index.push(id);
      }
    }
    return result;
  }
}
