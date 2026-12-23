// Piezas de partida del visor: caja, cilindro, base de enchufe y lámpara, de un
// metro de lado. Cada copia se estira a su tamaño con su matriz; el canto
// matado lo pone la tarjeta gráfica en milímetros de verdad (`aInset` dice hacia
// dónde se mete cada vértice y el atributo `aLight.w` de cada copia, cuánto), así
// que una puerta y un interruptor llevan el canto que les toca con la misma
// pieza.
//
// `aInset`: x, y, z = dirección en la que se mete el vértice; w = tono propio
// (1 = el de la copia; menos, más oscuro, como el fondo de un enchufe) o cómo se
// ilumina toda la pieza (`GLOW`).

import * as THREE from "three";

/** Piezas que no reciben la luz de su sitio: las de color propio (el filete de cada circuito) y el difusor de una lámpara. */
export const GLOW = { own: 2, lamp: 3 } as const;

class Builder {
  positions: number[] = [];
  normals: number[] = [];
  insets: number[] = [];
  index: number[] = [];

  vertex(position: [number, number, number], normal: [number, number, number], inset: [number, number, number] = [0, 0, 0], tone = 1): number {
    this.positions.push(...position);
    this.normals.push(...normal);
    this.insets.push(...inset, tone);
    return this.positions.length / 3 - 1;
  }

  /** Triángulo que mira hacia `outward` (la pieza se mide con el canto ya matado, para que ninguno salga del revés). */
  triangle(a: number, b: number, c: number, outward: [number, number, number]) {
    const at = (i: number): [number, number, number] => [0, 1, 2].map((k) => this.positions[i * 3 + k] + this.insets[i * 4 + k] * 0.02) as [number, number, number];
    const [p, q, r] = [at(a), at(b), at(c)];
    const u = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
    const v = [r[0] - p[0], r[1] - p[1], r[2] - p[2]];
    const cross = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const facing = cross[0] * outward[0] + cross[1] * outward[1] + cross[2] * outward[2];
    if (facing >= 0) this.index.push(a, b, c);
    else this.index.push(a, c, b);
  }

  quad(a: number, b: number, c: number, d: number, outward: [number, number, number]) {
    this.triangle(a, b, c, outward);
    this.triangle(a, c, d, outward);
  }

  /** `plain`: dónde empiezan y cuántos son los índices de la pieza sin cantos, para verla de lejos (ver `InstanceBatch`). */
  done(plain?: { start: number; count: number }): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    const range = plain ?? { start: 0, count: this.index.length };
    // Los índices de la pieza sin cantos que sobran al dibujarla entera van detrás.
    geometry.userData = { whole: { start: 0, count: range.start > 0 ? range.start : this.index.length }, plain: range };
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute("normal", new THREE.Float32BufferAttribute(this.normals, 3));
    geometry.setAttribute("aInset", new THREE.Float32BufferAttribute(this.insets, 4));
    geometry.setIndex(this.index);
    return geometry;
  }
}

/**
 * Caja de 1 × 1 × 1 con todos los cantos matados. Son los mismos 24 vértices que
 * una caja normal: cada uno lleva la normal de su cara, y las tiras de los
 * cantos pasan de una a otra, así que se ven redondeadas.
 */
export function bevelBox(tone = 1): THREE.BufferGeometry {
  const builder = new Builder();
  const signs = [-1, 1];
  const id = (x: number, y: number, z: number, axis: number) => (((x + 1) / 2) * 4 + ((y + 1) / 2) * 2 + (z + 1) / 2) * 3 + axis;
  for (const x of signs) {
    for (const y of signs) {
      for (const z of signs) {
        const corner = [x, y, z];
        for (let axis = 0; axis < 3; axis++) {
          const normal: [number, number, number] = [0, 0, 0];
          normal[axis] = corner[axis];
          const inset = corner.map((sign, k) => (k === axis ? 0 : -sign)) as [number, number, number];
          builder.vertex([x / 2, y / 2, z / 2], normal, inset, tone);
        }
      }
    }
  }
  const at = (axis: number, sign: number, p: number, q: number): [number, number, number] => {
    const corner: [number, number, number] = [0, 0, 0];
    corner[axis] = sign;
    corner[(axis + 1) % 3] = p;
    corner[(axis + 2) % 3] = q;
    return corner;
  };
  // Primero las seis caras: de lejos basta con ellas.
  for (let axis = 0; axis < 3; axis++) {
    for (const sign of signs) {
      const outward: [number, number, number] = [0, 0, 0];
      outward[axis] = sign;
      const ring = [at(axis, sign, -1, -1), at(axis, sign, 1, -1), at(axis, sign, 1, 1), at(axis, sign, -1, 1)];
      builder.quad(...(ring.map((corner) => id(...corner, axis)) as [number, number, number, number]), outward);
    }
  }
  const faces = { start: 0, count: builder.index.length };
  // Cantos: entre la cara de cada eje y la del siguiente.
  for (let axis = 0; axis < 3; axis++) {
    const next = (axis + 1) % 3;
    const along = (axis + 2) % 3;
    for (const s of signs) {
      for (const t of signs) {
        const outward: [number, number, number] = [0, 0, 0];
        outward[axis] = s;
        outward[next] = t;
        const corner = (end: number): [number, number, number] => {
          const value: [number, number, number] = [0, 0, 0];
          value[axis] = s;
          value[next] = t;
          value[along] = end;
          return value;
        };
        builder.quad(id(...corner(-1), axis), id(...corner(1), axis), id(...corner(1), next), id(...corner(-1), next), outward);
      }
    }
  }
  for (const x of signs) for (const y of signs) for (const z of signs) builder.triangle(id(x, y, z, 0), id(x, y, z, 1), id(x, y, z, 2), [x, y, z]);
  return builder.done(faces);
}

/** Cilindro de radio 1 y alto 1, con el eje en Y y los cantos matados. */
export function bevelCylinder(sides: number): THREE.BufferGeometry {
  const builder = new Builder();
  const side: number[][] = [];
  const cap: number[][] = [];
  for (const sign of [-1, 1]) {
    const sideRing: number[] = [];
    const capRing: number[] = [];
    for (let i = 0; i < sides; i++) {
      const angle = (i / sides) * Math.PI * 2;
      const [c, s] = [Math.cos(angle), Math.sin(angle)];
      sideRing.push(builder.vertex([c, sign / 2, s], [c, 0, s], [0, -sign, 0]));
      capRing.push(builder.vertex([c, sign / 2, s], [0, sign, 0], [-c, 0, -s]));
    }
    side.push(sideRing);
    cap.push(capRing);
  }
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    const middle = ((i + 0.5) / sides) * Math.PI * 2;
    const out: [number, number, number] = [Math.cos(middle), 0, Math.sin(middle)];
    builder.quad(side[0][i], side[0][j], side[1][j], side[1][i], out);
    for (const [end, sign] of [
      [0, -1],
      [1, 1],
    ]) {
      builder.quad(side[end][i], side[end][j], cap[end][j], cap[end][i], [out[0], sign, out[2]]);
      // Tapa: abanico desde el primer vértice del anillo.
      if (i > 0 && j > 0) builder.triangle(cap[end][0], cap[end][i], cap[end][j], [0, sign, 0]);
    }
  }
  // De lejos, uno de cada dos lados y sin cantos.
  const start = builder.index.length;
  for (let i = 0; i < sides; i += 2) {
    const j = (i + 2) % sides;
    const middle = ((i + 1) / sides) * Math.PI * 2;
    builder.quad(side[0][i], side[0][j], side[1][j], side[1][i], [Math.cos(middle), 0, Math.sin(middle)]);
    if (i > 0 && j > 0) for (const [end, sign] of [[0, -1], [1, 1]]) builder.triangle(cap[end][0], cap[end][i], cap[end][j], [0, sign, 0]);
  }
  return builder.done({ start, count: builder.index.length - start });
}

/** Parte del grueso hasta la que se hunde el hueco del enchufe, y su radio respecto al lado. */
const SOCKET_FLOOR = -0.34;
const SOCKET_RADIUS = 0.385;

/**
 * Pieza cuadrada de 1 × 1 × 1 (mira hacia +Z) con un hueco redondo hundido,
 * como el de una base de enchufe. El canto del hueco lleva un filo que recoge
 * la luz, el fondo es más oscuro y los cantos de fuera van matados. Por detrás
 * no se cierra: va contra la pared.
 */
export function socketFace(sides = 32): THREE.BufferGeometry {
  const builder = new Builder();
  const front = 0.5;
  const rim = 0.018;
  const outer: number[] = [];
  const edge: number[] = [];
  const lip: number[] = [];
  const wallTop: number[] = [];
  const wallLow: number[] = [];
  const floor: number[] = [];
  const angles = Array.from({ length: sides }, (_, i) => ((i + 0.5) / sides) * Math.PI * 2);
  for (const angle of angles) {
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    const reach = 0.5 / Math.max(Math.abs(c), Math.abs(s));
    const x = c * reach;
    const y = s * reach;
    const inset: [number, number, number] = [Math.abs(x) > 0.499 ? -Math.sign(x) : 0, Math.abs(y) > 0.499 ? -Math.sign(y) : 0, 0];
    outer.push(builder.vertex([x, y, front], [0, 0, 1], inset));
    edge.push(builder.vertex([c * (SOCKET_RADIUS + rim), s * (SOCKET_RADIUS + rim), front], [0, 0, 1]));
    lip.push(builder.vertex([c * SOCKET_RADIUS, s * SOCKET_RADIUS, front - 0.05], [-c * 0.72, -s * 0.72, 0.69]));
    wallTop.push(builder.vertex([c * SOCKET_RADIUS, s * SOCKET_RADIUS, front - 0.05], [-c, -s, 0], [0, 0, 0], 0.94));
    wallLow.push(builder.vertex([c * SOCKET_RADIUS * 0.97, s * SOCKET_RADIUS * 0.97, SOCKET_FLOOR], [-c, -s, 0], [0, 0, 0], 0.55));
    floor.push(builder.vertex([c * SOCKET_RADIUS * 0.97, s * SOCKET_RADIUS * 0.97, SOCKET_FLOOR], [0, 0, 1], [0, 0, 0], 0.62));
  }
  const middle = builder.vertex([0, 0, SOCKET_FLOOR], [0, 0, 1], [0, 0, 0], 0.8);
  const corners = [
    [1, 1],
    [-1, 1],
    [-1, -1],
    [1, -1],
  ].map(([x, y]) => builder.vertex([x / 2, y / 2, front], [0, 0, 1], [-x, -y, 0]));
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    const center = (angles[i] + angles[j] + (j === 0 ? Math.PI * 2 : 0)) / 2;
    const inward: [number, number, number] = [-Math.cos(center), -Math.sin(center), 0];
    builder.quad(outer[i], outer[j], edge[j], edge[i], [0, 0, 1]);
    builder.quad(edge[i], edge[j], lip[j], lip[i], [inward[0], inward[1], 1]);
    builder.quad(wallTop[i], wallTop[j], wallLow[j], wallLow[i], inward);
    builder.triangle(middle, floor[i], floor[j], [0, 0, 1]);
    // Esquina del cuadrado entre dos puntos que están en lados distintos.
    const [ax, ay] = [builder.positions[outer[i] * 3], builder.positions[outer[i] * 3 + 1]];
    const [bx, by] = [builder.positions[outer[j] * 3], builder.positions[outer[j] * 3 + 1]];
    if (Math.abs(ax - bx) > 1e-6 && Math.abs(ay - by) > 1e-6) {
      const corner = corners.find((item) => Math.sign(builder.positions[item * 3]) === Math.sign(ax + bx) && Math.sign(builder.positions[item * 3 + 1]) === Math.sign(ay + by));
      if (corner !== undefined) builder.triangle(outer[i], corner, outer[j], [0, 0, 1]);
    }
  }
  // Costados, con la tira del canto matado entre cada uno y la cara de delante.
  for (let k = 0; k < 4; k++) {
    const first = corners[k];
    const second = corners[(k + 1) % 4];
    const [ax, ay] = [builder.positions[first * 3], builder.positions[first * 3 + 1]];
    const [bx, by] = [builder.positions[second * 3], builder.positions[second * 3 + 1]];
    const normal: [number, number, number] = Math.abs(ax - bx) < 1e-6 ? [Math.sign(ax), 0, 0] : [0, Math.sign(ay), 0];
    const near = [builder.vertex([ax, ay, front], normal, [0, 0, -1]), builder.vertex([bx, by, front], normal, [0, 0, -1])];
    const far = [builder.vertex([ax, ay, -0.5], normal), builder.vertex([bx, by, -0.5], normal)];
    builder.quad(near[0], near[1], far[1], far[0], normal);
    builder.quad(first, second, near[1], near[0], [normal[0], normal[1], 1]);
  }
  return builder.done();
}

/** Casquete de radio 1 que cuelga del plano Y = 0 (difusor de una lámpara de techo). */
export function lampDome(sides = 24, rings = 5): THREE.BufferGeometry {
  const builder = new Builder();
  const grid: number[][] = [];
  for (let r = 0; r <= rings; r++) {
    const polar = (r / rings) * (Math.PI / 2);
    const ring: number[] = [];
    for (let i = 0; i < sides; i++) {
      const angle = (i / sides) * Math.PI * 2;
      const n: [number, number, number] = [Math.sin(polar) * Math.cos(angle), -Math.cos(polar), Math.sin(polar) * Math.sin(angle)];
      ring.push(builder.vertex(n, n, [0, 0, 0], GLOW.lamp));
    }
    grid.push(ring);
  }
  for (let r = 0; r < rings; r++) {
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      const angle = ((i + 0.5) / sides) * Math.PI * 2;
      const polar = ((r + 0.5) / rings) * (Math.PI / 2);
      const out: [number, number, number] = [Math.sin(polar) * Math.cos(angle), -Math.cos(polar), Math.sin(polar) * Math.sin(angle)];
      if (r === 0) builder.triangle(grid[0][0], grid[1][i], grid[1][j], out);
      else builder.quad(grid[r][i], grid[r][j], grid[r + 1][j], grid[r + 1][i], out);
    }
  }
  return builder.done();
}
