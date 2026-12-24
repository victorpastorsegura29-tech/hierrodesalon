// Contornos: de casillas marcadas a líneas limpias.
//
// El plano se mide en una cuadrícula, y de ella salen la forma de cada estancia,
// de cada planta y de cada forjado. Aquí se sigue el borde de lo marcado y se le
// quitan los escalones de las casillas. Solo cuentas: ni página ni three.js.

export type Corner = [number, number];

/** Contornos de las casillas marcadas, en casillas (con los huecos de dentro). */
export function traceOutlines(width: number, height: number, filled: (x: number, y: number) => boolean): Corner[][] {
  // Cada lado entre una casilla marcada y otra que no, con lo marcado a la derecha del sentido de la marcha.
  const next = new Map<number, number[]>();
  const stride = width + 1;
  const edge = (x0: number, y0: number, x1: number, y1: number) => {
    const from = y0 * stride + x0;
    const list = next.get(from);
    if (list) list.push(y1 * stride + x1);
    else next.set(from, [y1 * stride + x1]);
  };
  // Con una casilla vacía alrededor: así no hay que mirar si se sale del borde.
  const row = width + 2;
  const mask = new Uint8Array(row * (height + 2));
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (filled(x, y)) mask[(y + 1) * row + x + 1] = 1;
  for (let y = 0; y < height; y++) {
    for (let x = 0, i = (y + 1) * row + 1; x < width; x++, i++) {
      if (mask[i] === 0) continue;
      if (mask[i - row] === 0) edge(x, y, x + 1, y);
      if (mask[i + 1] === 0) edge(x + 1, y, x + 1, y + 1);
      if (mask[i + row] === 0) edge(x + 1, y + 1, x, y + 1);
      if (mask[i - 1] === 0) edge(x, y + 1, x, y);
    }
  }
  const loops: Corner[][] = [];
  const point = (id: number): Corner => [id % stride, Math.floor(id / stride)];
  for (const start of next.keys()) {
    while (next.get(start)?.length) {
      const loop: Corner[] = [];
      let id = start;
      let [px, py] = point(start);
      let heading: Corner = [0, 0];
      do {
        const options = next.get(id)!;
        // Donde se tocan dos casillas en diagonal, se gira a la derecha para no juntarlas.
        let pick = 0;
        if (options.length > 1) {
          pick = Math.max(
            0,
            options.findIndex((option) => {
              const [ox, oy] = point(option);
              return heading[0] * (oy - py) - heading[1] * (ox - px) > 0;
            }),
          );
        }
        const [following] = options.splice(pick, 1);
        const [nx, ny] = point(following);
        const turn: Corner = [nx - px, ny - py];
        if (turn[0] !== heading[0] || turn[1] !== heading[1]) loop.push([px, py]);
        heading = turn;
        id = following;
        [px, py] = [nx, ny];
      } while (id !== start);
      loops.push(loop);
    }
  }
  return loops;
}

/** Puntos que se quedan (por su número) al quitar los que se apartan menos de `tolerance` del trazo: Douglas-Peucker en un contorno cerrado. */
function keptCorners(loop: readonly Corner[], tolerance: number): number[] {
  // Se parte por dos puntos bien separados: el primero y el más lejano a él.
  let far = 0;
  let best = -1;
  loop.forEach((corner, i) => {
    const gap = Math.hypot(corner[0] - loop[0][0], corner[1] - loop[0][1]);
    if (gap > best) [best, far] = [gap, i];
  });
  const at = (i: number) => loop[i % loop.length];
  const open = (from: number, to: number): number[] => {
    const [a, b] = [at(from), at(to)];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1e-9;
    let worst = tolerance;
    let split = -1;
    for (let i = from + 1; i < to; i++) {
      const gap = Math.abs((b[0] - a[0]) * (at(i)[1] - a[1]) - (b[1] - a[1]) * (at(i)[0] - a[0])) / length;
      if (gap > worst) [worst, split] = [gap, i];
    }
    return split < 0 ? [from] : [...open(from, split), ...open(split, to)];
  };
  return [...open(0, far), ...open(far, loop.length)];
}

/**
 * Contorno sin los escalones de las casillas: un muro girado queda en una sola
 * línea y uno a escuadra, exactamente recto, aunque la cuadrícula le deje un
 * escalón suelto junto a una puerta.
 */
export function simplifyLoop(loop: readonly Corner[], tolerance: number): Corner[] {
  if (loop.length < 5) return [...loop];
  const kept = keptCorners(loop, tolerance);
  const count = kept.length;
  // Lado a escuadra: la coordenada que no cambia (0: X, 1: Y) y dónde está su tramo más largo.
  const sides = kept.map((from, i) => {
    const to = i + 1 < count ? kept[i + 1] : loop.length;
    const [a, b] = [loop[from], loop[to % loop.length]];
    const gaps = [Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])];
    const axis: 0 | 1 | null = gaps[1] <= 1 && gaps[0] > gaps[1] ? 1 : gaps[0] <= 1 && gaps[1] > gaps[0] ? 0 : null;
    if (axis === null) return null;
    const along = axis === 0 ? 1 : 0;
    let longest = 0;
    let value = a[axis];
    for (let j = from; j < to; j++) {
      const [p, q] = [loop[j], loop[(j + 1) % loop.length]];
      const run = p[axis] === q[axis] ? Math.abs(q[along] - p[along]) : 0;
      if (run > longest) [longest, value] = [run, p[axis]];
    }
    return { axis, value };
  });
  const result: Corner[] = [];
  const push = (corner: Corner) => {
    const last = result[result.length - 1];
    if (!last || last[0] !== corner[0] || last[1] !== corner[1]) result.push(corner);
  };
  kept.forEach((index, i) => {
    const [x, y] = loop[index];
    const before = sides[(i + count - 1) % count];
    const after = sides[i];
    const on = (side: NonNullable<typeof before>): Corner => (side.axis === 1 ? [x, side.value] : [side.value, y]);
    if (before && after && before.axis !== after.axis) push(before.axis === 1 ? [after.value, before.value] : [before.value, after.value]);
    else {
      if (before) push(on(before));
      if (after) push(on(after));
      if (!before && !after) push([x, y]);
    }
  });
  return result;
}
