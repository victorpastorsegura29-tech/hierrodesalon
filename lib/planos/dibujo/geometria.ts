// Geometría del plano dibujado a mano: vectores, paredes y polígonos.
//
// La Y crece hacia abajo, como en la pantalla. Un polígono «derecho» lleva sus
// vértices en el sentido de las agujas del reloj visto en pantalla: así su área
// sale positiva y la normal (−dy, dx) de cada pared mira hacia dentro.

export interface Vec {
  x: number;
  y: number;
}

export interface Line {
  a: Vec;
  b: Vec;
}

/** Dos medidas a menos de esto son la misma (medio milímetro). */
export const EPS = 0.0005;

export const vec = (x: number, y: number): Vec => ({ x, y });
export const add = (a: Vec, b: Vec): Vec => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a: Vec, b: Vec): Vec => ({ x: a.x - b.x, y: a.y - b.y });
export const scale = (a: Vec, k: number): Vec => ({ x: a.x * k, y: a.y * k });
export const dot = (a: Vec, b: Vec): number => a.x * b.x + a.y * b.y;
export const cross = (a: Vec, b: Vec): number => a.x * b.y - a.y * b.x;
export const length = (a: Vec): number => Math.hypot(a.x, a.y);
export const distance = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y);
export const middle = (a: Vec, b: Vec): Vec => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
/** Punto a `along` metros de `from` en la dirección `u` y a `across` en la de `n`. */
export const place = (from: Vec, u: Vec, along: number, n?: Vec, across = 0): Vec => ({
  x: from.x + u.x * along + (n ? n.x * across : 0),
  y: from.y + u.y * along + (n ? n.y * across : 0),
});

export function unit(a: Vec): Vec {
  const size = length(a);
  return size > 0 ? { x: a.x / size, y: a.y / size } : { x: 1, y: 0 };
}

/** Normal hacia dentro de una pared que va en la dirección `u` (de longitud 1). */
export const inwardOf = (u: Vec): Vec => ({ x: -u.y, y: u.x });

/** Redondea al milímetro: lo que se guarda no arrastra decimales de más. */
export const toMm = (value: number): number => {
  const rounded = Math.round(value * 1000) / 1000;
  return Object.is(rounded, -0) ? 0 : rounded;
};

export const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

// ---------------------------------------------------------------------------
// Polígonos
// ---------------------------------------------------------------------------

/** Área con signo: positiva si los vértices van en el sentido de las agujas del reloj (Y hacia abajo). */
export function signedArea(points: ReadonlyArray<Vec>): number {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum / 2;
}

export const areaOf = (points: ReadonlyArray<Vec>): number => Math.abs(signedArea(points));

export function perimeterOf(points: ReadonlyArray<Vec>): number {
  let sum = 0;
  for (let i = 0; i < points.length; i++) sum += distance(points[i], points[(i + 1) % points.length]);
  return sum;
}

export function centroidOf(points: ReadonlyArray<Vec>): Vec {
  const area = signedArea(points);
  if (Math.abs(area) < 1e-9) {
    const count = points.length || 1;
    return { x: points.reduce((sum, p) => sum + p.x, 0) / count, y: points.reduce((sum, p) => sum + p.y, 0) / count };
  }
  // Respecto al primer vértice, para no perder decimales lejos del origen.
  const origin = points[0];
  let x = 0;
  let y = 0;
  for (let i = 0; i < points.length; i++) {
    const a = sub(points[i], origin);
    const b = sub(points[(i + 1) % points.length], origin);
    const c = cross(a, b);
    x += (a.x + b.x) * c;
    y += (a.y + b.y) * c;
  }
  return { x: origin.x + x / (6 * area), y: origin.y + y / (6 * area) };
}

export interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function boxOf(points: Iterable<Vec>): Box {
  const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const point of points) {
    box.minX = Math.min(box.minX, point.x);
    box.minY = Math.min(box.minY, point.y);
    box.maxX = Math.max(box.maxX, point.x);
    box.maxY = Math.max(box.maxY, point.y);
  }
  return box;
}

export const growBox = (box: Box, by: number): Box => ({ minX: box.minX - by, minY: box.minY - by, maxX: box.maxX + by, maxY: box.maxY + by });
export const boxesMeet = (a: Box, b: Box): boolean => a.minX <= b.maxX && b.minX <= a.maxX && a.minY <= b.maxY && b.minY <= a.maxY;

/** `true` si el punto cae dentro del polígono (el borde no cuenta de forma fiable: usar `edgeDistance`). */
export function insidePolygon(points: ReadonlyArray<Vec>, p: Vec): boolean {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i];
    const b = points[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Sitio más cercano de un tramo: a cuánto queda y a qué distancia de `a` está. */
export function nearestOn(p: Vec, a: Vec, b: Vec): { distance: number; along: number; point: Vec } {
  const edge = sub(b, a);
  const size = length(edge);
  if (size === 0) return { distance: distance(p, a), along: 0, point: a };
  const u = scale(edge, 1 / size);
  const along = clamp(dot(sub(p, a), u), 0, size);
  const point = place(a, u, along);
  return { distance: distance(p, point), along, point };
}

/** Distancia de un punto al borde del polígono. */
export function edgeDistance(points: ReadonlyArray<Vec>, p: Vec): number {
  let best = Infinity;
  for (let i = 0; i < points.length; i++) best = Math.min(best, nearestOn(p, points[i], points[(i + 1) % points.length]).distance);
  return best;
}

/** Dónde se cortan dos rectas (no tramos), o `null` si son paralelas. */
export function crossingOf(p: Vec, u: Vec, q: Vec, v: Vec): Vec | null {
  const denominator = cross(u, v);
  if (Math.abs(denominator) < 1e-6) return null;
  return place(p, u, cross(sub(q, p), v) / denominator);
}

/** `true` si los dos tramos se cruzan de verdad (tocarse en un extremo no cuenta). */
export function segmentsCross(a: Vec, b: Vec, c: Vec, d: Vec): boolean {
  const u = sub(b, a);
  const v = sub(d, c);
  const denominator = cross(u, v);
  if (Math.abs(denominator) < 1e-9) return false;
  const t = cross(sub(c, a), v) / denominator;
  const s = cross(sub(c, a), u) / denominator;
  const slackT = EPS / (length(u) || 1);
  const slackS = EPS / (length(v) || 1);
  return t > slackT && t < 1 - slackT && s > slackS && s < 1 - slackS;
}

/** `true` si el contorno no se cruza ni se toca consigo mismo. */
export function isSimple(points: ReadonlyArray<Vec>): boolean {
  const count = points.length;
  if (count < 3) return false;
  for (let i = 0; i < count; i++) {
    const a = points[i];
    const b = points[(i + 1) % count];
    if (distance(a, b) < EPS) return false;
    for (let j = i + 1; j < count; j++) {
      const c = points[j];
      const d = points[(j + 1) % count];
      const next = j === i + 1 || (i === 0 && j === count - 1);
      if (next) {
        // Dos paredes seguidas que se doblan sobre sí mismas.
        const [u, v] = [unit(sub(b, a)), unit(sub(d, c))];
        if (dot(u, v) < -0.99999) return false;
        continue;
      }
      if (segmentsCross(a, b, c, d)) return false;
      if (nearestOn(c, a, b).distance < EPS || nearestOn(a, c, d).distance < EPS) return false;
    }
  }
  return true;
}

/**
 * Lo que se pisan dos polígonos, en metros: lo más hondo que entra uno en el
 * otro (0 si no se pisan). Vale para polígonos cualesquiera sin cruces propios.
 */
export function overlapDepth(first: ReadonlyArray<Vec>, second: ReadonlyArray<Vec>): number {
  if (!boxesMeet(boxOf(first), boxOf(second))) return 0;
  let depth = 0;
  const probe = (points: ReadonlyArray<Vec>, other: ReadonlyArray<Vec>) => {
    for (let i = 0; i < points.length; i++) {
      const a = points[i];
      const b = points[(i + 1) % points.length];
      // Los vértices y unos puntos de cada pared: con los cortes de abajo bastan para saber si hay solape.
      const steps = Math.max(2, Math.min(24, Math.ceil(distance(a, b) / 0.25)));
      for (let step = 0; step < steps; step++) {
        const p = { x: a.x + ((b.x - a.x) * step) / steps, y: a.y + ((b.y - a.y) * step) / steps };
        if (insidePolygon(other, p)) depth = Math.max(depth, edgeDistance(other, p));
      }
    }
  };
  probe(first, second);
  probe(second, first);
  // Uno encima del otro sin vértices dentro (dos rectángulos en cruz, o idénticos).
  if (depth < EPS) {
    const spot = innerPoint(first);
    if (insidePolygon(second, spot)) depth = Math.max(depth, edgeDistance(second, spot));
    const other = innerPoint(second);
    if (insidePolygon(first, other)) depth = Math.max(depth, edgeDistance(first, other));
  }
  return depth;
}

/** Sitio de dentro de un polígono con más holgura hasta el borde, midiéndola con `gap` (de un punto a una pared). */
function roomiest(points: ReadonlyArray<Vec>, start: Vec, gap: (p: Vec, a: Vec, b: Vec) => number): { spot: Vec; value: number; startValue: number } {
  const clearance = (p: Vec): number => {
    let least = Infinity;
    for (let i = 0; i < points.length; i++) least = Math.min(least, gap(p, points[i], points[(i + 1) % points.length]));
    return insidePolygon(points, p) ? least : -least;
  };
  const box = boxOf(points);
  let best = start;
  let bestValue = clearance(start);
  const startValue = bestValue;
  const look = (p: Vec) => {
    const value = clearance(p);
    if (value > bestValue + 1e-9) [best, bestValue] = [p, value];
  };
  // Una rejilla y cuatro pasadas más finas alrededor de lo mejor.
  let stepX = (box.maxX - box.minX) / 12;
  let stepY = (box.maxY - box.minY) / 12;
  for (let i = 0; i <= 12; i++) for (let j = 0; j <= 12; j++) look({ x: box.minX + i * stepX, y: box.minY + j * stepY });
  for (let pass = 0; pass < 4; pass++) {
    stepX /= 3;
    stepY /= 3;
    const from = best;
    for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) look({ x: from.x + i * stepX, y: from.y + j * stepY });
  }
  return { spot: best, value: bestValue, startValue };
}

const innerPoints = new WeakMap<ReadonlyArray<Vec>, Vec>();

/**
 * Punto bien metido en el polígono: el centro del mayor círculo que cabe, o el
 * centro de gravedad si queda casi tan desahogado (se ve más centrado). Ahí van
 * el rótulo y el punto de luz de una estancia con un solo punto.
 */
export function innerPoint(points: ReadonlyArray<Vec>): Vec {
  const known = innerPoints.get(points);
  if (known) return known;
  const centre = centroidOf(points);
  const { spot, value, startValue } = roomiest(points, centre, (p, a, b) => nearestOn(p, a, b).distance);
  const chosen = startValue >= 0.7 * value ? centre : spot;
  innerPoints.set(points, chosen);
  return chosen;
}

/** Distancia de un punto a un tramo medida en cuadrado: la mitad del lado del cuadrado centrado en él que lo toca. */
function squareGap(p: Vec, a: Vec, b: Vec): number {
  const [ax, ay, dx, dy] = [a.x - p.x, a.y - p.y, b.x - a.x, b.y - a.y];
  let best = Infinity;
  // El mínimo está en una punta, donde el tramo cruza uno de los ejes o donde cruza una diagonal.
  for (const t of [0, 1, -ax / dx, -ay / dy, (ay - ax) / (dx - dy), -(ax + ay) / (dx + dy)]) {
    if (t >= 0 && t <= 1) best = Math.min(best, Math.max(Math.abs(ax + dx * t), Math.abs(ay + dy * t)));
  }
  return best;
}

const inscribedSquares = new WeakMap<ReadonlyArray<Vec>, number>();

/** Lado del mayor cuadrado que cabe dentro: lo ancha que es de verdad una estancia, también si va en L. */
export function inscribedSquare(points: ReadonlyArray<Vec>): number {
  const known = inscribedSquares.get(points);
  if (known !== undefined) return known;
  const side = 2 * Math.max(0, roomiest(points, centroidOf(points), squareGap).value);
  inscribedSquares.set(points, side);
  return side;
}

/**
 * Reparte `count` puntos por el polígono, cada uno en el centro de su trozo:
 * para dos o más puntos de luz en una estancia grande, larga o en L.
 */
export function spreadPoints(points: ReadonlyArray<Vec>, count: number): Vec[] {
  if (count <= 1) return [innerPoint(points)];
  const box = boxOf(points);
  const step = Math.max(0.05, Math.sqrt(((box.maxX - box.minX) * (box.maxY - box.minY)) / 1600));
  const samples: Vec[] = [];
  for (let x = box.minX + step / 2; x < box.maxX; x += step) {
    for (let y = box.minY + step / 2; y < box.maxY; y += step) if (insidePolygon(points, { x, y })) samples.push({ x, y });
  }
  if (samples.length < count) return [innerPoint(points)];
  // De partida, trozos iguales a lo largo de lo más largo; luego, cada punto al centro de lo que le queda más cerca.
  const alongX = box.maxX - box.minX >= box.maxY - box.minY;
  const sorted = [...samples].sort((a, b) => (alongX ? a.x - b.x || a.y - b.y : a.y - b.y || a.x - b.x));
  let centres = Array.from({ length: count }, (_, index) => {
    const part = sorted.slice(Math.floor((index * sorted.length) / count), Math.floor(((index + 1) * sorted.length) / count));
    return { x: part.reduce((sum, p) => sum + p.x, 0) / part.length, y: part.reduce((sum, p) => sum + p.y, 0) / part.length };
  });
  for (let pass = 0; pass < 12; pass++) {
    const sums = centres.map(() => ({ x: 0, y: 0, count: 0 }));
    for (const p of samples) {
      let nearest = 0;
      for (let k = 1; k < centres.length; k++) if (distance(p, centres[k]) < distance(p, centres[nearest])) nearest = k;
      sums[nearest].x += p.x;
      sums[nearest].y += p.y;
      sums[nearest].count++;
    }
    centres = centres.map((centre, k) => (sums[k].count > 0 ? { x: sums[k].x / sums[k].count, y: sums[k].y / sums[k].count } : centre));
  }
  // Un centro que cae fuera (una estancia en U) se va al sitio de dentro más cercano.
  return centres.map((centre) => {
    if (insidePolygon(points, centre) && edgeDistance(points, centre) > 0.15) return centre;
    let best = samples[0];
    for (const p of samples) if (edgeDistance(points, p) > 0.15 && distance(p, centre) < distance(best, centre)) best = p;
    return best;
  });
}

// ---------------------------------------------------------------------------
// Tramos sobre una recta
// ---------------------------------------------------------------------------

/** Trozo de una pared, en metros desde su principio. */
export interface Span {
  from: number;
  to: number;
}

/** Quita de un tramo los trozos ocupados. */
export function subtractSpans(whole: Span, taken: ReadonlyArray<Span>): Span[] {
  const left: Span[] = [];
  let from = whole.from;
  for (const span of [...taken].sort((a, b) => a.from - b.from)) {
    if (span.to <= from) continue;
    if (span.from >= whole.to) break;
    if (span.from > from + EPS) left.push({ from, to: Math.min(span.from, whole.to) });
    from = Math.max(from, span.to);
  }
  if (from < whole.to - EPS) left.push({ from, to: whole.to });
  return left;
}

export const spanLength = (span: Span): number => span.to - span.from;
