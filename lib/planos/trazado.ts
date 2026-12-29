// Trazado de los tubos: por dónde va el cable desde el cuadro hasta cada punto.
//
// Criterio (de la herramienta, no normativo): los tubos van por el techo o por
// el suelo, en tramos rectos paralelos a los ejes del plano, sin salirse de la
// planta de la vivienda. Pueden atravesar tabiques (es lo habitual), pero no
// cruzar por el exterior. Al llegar a la vertical de cada mecanismo, bajan o
// suben por la pared; esa parte vertical se suma aparte.
//
// Un circuito no lleva un tubo desde el cuadro a cada punto: los puntos se
// encadenan y comparten recorrido. Por eso cada circuito se traza como un
// «árbol»: se empieza en el cuadro y se va enganchando cada vez el punto que
// queda más cerca de lo ya tendido.

import type { Point2 } from "./dxf";
import type { Segment } from "./aplanar";
import type { FloorMap } from "./estancias";

/** Separación entre las líneas por las que puede ir un tubo, en metros. */
export const ROUTE_STEP_M = 0.1;

/** Tope de cruces de la red: en una planta enorme las líneas se separan más, para que la memoria no se dispare. */
const MAX_ROUTE_NODES = 2_500_000;

/**
 * Lo que «cuesta» cada metro fuera de la planta frente a un metro por dentro.
 * Es tan alto que solo se sale cuando no hay otra forma de llegar (un punto
 * dibujado fuera de los muros, o una planta que no se ha podido cerrar).
 */
const OUTSIDE_PENALTY = 1000;

const EPSILON = 1e-7;

/** Un borde de la planta de al menos esta longitud lleva su propia línea de trazado. */
const BORDER_RUN_M = 0.3;

/** A menos de esta distancia de la raya entre dos celdas, una línea está «sobre la raya». */
const ON_CELL_EDGE_M = 1e-6;

export interface RouteGraph {
  xs: Float64Array;
  ys: Float64Array;
  /** Coste de ir de cada nudo al de su derecha (0 = no hay nudo a la derecha). */
  costRight: Float64Array;
  /** Coste de ir de cada nudo al de arriba. */
  costUp: Float64Array;
}

/** Montículo binario mínimo de parejas (coste, nudo). */
class MinHeap {
  private costs: number[] = [];
  private nodes: number[] = [];

  get size(): number {
    return this.costs.length;
  }

  push(cost: number, node: number) {
    let index = this.costs.length;
    this.costs.push(cost);
    this.nodes.push(node);
    while (index > 0) {
      const parent = (index - 1) >> 1;
      if (this.costs[parent] <= cost) break;
      this.costs[index] = this.costs[parent];
      this.nodes[index] = this.nodes[parent];
      index = parent;
    }
    this.costs[index] = cost;
    this.nodes[index] = node;
  }

  /** Saca el de menor coste. Devuelve el nudo y deja el coste en `lastCost`. */
  lastCost = 0;

  pop(): number {
    const topNode = this.nodes[0];
    this.lastCost = this.costs[0];
    const cost = this.costs.pop()!;
    const node = this.nodes.pop()!;
    const count = this.costs.length;
    if (count > 0) {
      let index = 0;
      for (;;) {
        let child = 2 * index + 1;
        if (child >= count) break;
        if (child + 1 < count && this.costs[child + 1] < this.costs[child]) child++;
        if (this.costs[child] >= cost) break;
        this.costs[index] = this.costs[child];
        this.nodes[index] = this.nodes[child];
        index = child;
      }
      this.costs[index] = cost;
      this.nodes[index] = node;
    }
    return topNode;
  }
}

function uniqueSorted(values: number[]): Float64Array {
  const sorted = [...values].sort((a, b) => a - b);
  const result: number[] = [];
  for (const value of sorted) {
    // Dos líneas a menos de 1 mm son la misma.
    if (result.length === 0 || value - result[result.length - 1] > 1e-3) result.push(value);
  }
  return Float64Array.from(result);
}

function nearestIndex(values: Float64Array, target: number): number {
  let low = 0;
  let high = values.length - 1;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (values[mid] < target) low = mid + 1;
    else high = mid;
  }
  if (low > 0 && Math.abs(values[low - 1] - target) <= Math.abs(values[low] - target)) return low - 1;
  return low;
}

/**
 * Prepara la red de líneas por las que puede ir un tubo: una cada 10 cm, más
 * las que pasan exactamente por cada punto del plano (así las longitudes
 * salen exactas, sin redondear a la red).
 */
export function buildRouteGraph(map: FloorMap, terminals: Point2[]): RouteGraph {
  const { grid, inside } = map;
  // Zona a cubrir: la planta y todos los puntos.
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let iy = 0; iy < grid.ny; iy++) {
    for (let ix = 0; ix < grid.nx; ix++) {
      if (inside[iy * grid.nx + ix] === 0) continue;
      if (ix < minX) minX = ix;
      if (ix > maxX) maxX = ix;
      if (iy < minY) minY = iy;
      if (iy > maxY) maxY = iy;
    }
  }
  const hasFloor = Number.isFinite(minX);
  let left = hasFloor ? grid.originX + minX * grid.cell : Infinity;
  let right = hasFloor ? grid.originX + (maxX + 1) * grid.cell : -Infinity;
  let bottom = hasFloor ? grid.originY + minY * grid.cell : Infinity;
  let top = hasFloor ? grid.originY + (maxY + 1) * grid.cell : -Infinity;
  for (const terminal of terminals) {
    left = Math.min(left, terminal.x);
    right = Math.max(right, terminal.x);
    bottom = Math.min(bottom, terminal.y);
    top = Math.max(top, terminal.y);
  }

  const xValues: number[] = terminals.map((terminal) => terminal.x);
  const yValues: number[] = terminals.map((terminal) => terminal.y);
  // Las líneas regulares pasan por el centro de las celdas de la cuadrícula:
  // nunca coinciden con una cara de muro dibujada en centímetros redondos.
  const offset = grid.cell / 2;
  const step = Math.max(ROUTE_STEP_M, Math.sqrt(((right - left) * (top - bottom)) / MAX_ROUTE_NODES));
  for (let x = Math.floor((left - grid.originX) / step) * step + grid.originX + offset; x <= right + step; x += step) {
    xValues.push(x);
  }
  for (let y = Math.floor((bottom - grid.originY) / step) * step + grid.originY + offset; y <= top + step; y += step) {
    yValues.push(y);
  }
  // Y una línea pegada por dentro a cada borde largo de la planta, para poder
  // rodear un entrante sin separarse de él más de lo necesario.
  if (hasFloor) {
    const isIn = (ix: number, iy: number): boolean => ix >= 0 && iy >= 0 && ix < grid.nx && iy < grid.ny && inside[iy * grid.nx + ix] === 1;
    const minRun = Math.max(3, Math.round(BORDER_RUN_M / grid.cell));
    for (let ix = minX; ix <= maxX; ix++) {
      let leftBorder = 0;
      let rightBorder = 0;
      for (let iy = minY; iy <= maxY; iy++) {
        if (!isIn(ix, iy)) continue;
        if (!isIn(ix - 1, iy)) leftBorder++;
        if (!isIn(ix + 1, iy)) rightBorder++;
      }
      if (leftBorder >= minRun || rightBorder >= minRun) xValues.push(grid.originX + (ix + 0.5) * grid.cell);
    }
    for (let iy = minY; iy <= maxY; iy++) {
      let bottomBorder = 0;
      let topBorder = 0;
      for (let ix = minX; ix <= maxX; ix++) {
        if (!isIn(ix, iy)) continue;
        if (!isIn(ix, iy - 1)) bottomBorder++;
        if (!isIn(ix, iy + 1)) topBorder++;
      }
      if (bottomBorder >= minRun || topBorder >= minRun) yValues.push(grid.originY + (iy + 0.5) * grid.cell);
    }
  }
  const xs = uniqueSorted(xValues);
  const ys = uniqueSorted(yValues);
  const columns = xs.length;
  const rows = ys.length;

  // Celdas de la cuadrícula que toca cada línea. Una línea que cae justo en la
  // raya entre dos celdas (un punto dibujado sobre el eje de un muro) toca las
  // dos: si solo contara una, el mismo plano saldría «por fuera de la planta»
  // o no según hacia dónde estuviera girado.
  const cellsOf = (value: number, origin: number): [number, number] => {
    const position = (value - origin) / grid.cell;
    const nearest = Math.round(position);
    if (Math.abs(position - nearest) * grid.cell <= ON_CELL_EDGE_M) return [nearest - 1, nearest];
    const index = Math.floor(position);
    return [index, index];
  };
  const cellsX = Array.from(xs, (x) => cellsOf(x, grid.originX));
  const cellsY = Array.from(ys, (y) => cellsOf(y, grid.originY));
  const insideAt = (ix: number, iy: number): boolean =>
    ix >= 0 && iy >= 0 && ix < grid.nx && iy < grid.ny && inside[iy * grid.nx + ix] === 1;

  const costRight = new Float64Array(columns * rows);
  const costUp = new Float64Array(columns * rows);
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const node = row * columns + column;
      if (column + 1 < columns) {
        // De la celda que queda a la derecha del primer nudo a la que queda a la izquierda del segundo.
        const [below, above] = cellsY[row];
        let allInside = true;
        for (let ix = cellsX[column][1]; ix <= cellsX[column + 1][0]; ix++) {
          if (!insideAt(ix, below) && !insideAt(ix, above)) {
            allInside = false;
            break;
          }
        }
        costRight[node] = (xs[column + 1] - xs[column]) * (allInside ? 1 : OUTSIDE_PENALTY);
      }
      if (row + 1 < rows) {
        const [before, after] = cellsX[column];
        let allInside = true;
        for (let iy = cellsY[row][1]; iy <= cellsY[row + 1][0]; iy++) {
          if (!insideAt(before, iy) && !insideAt(after, iy)) {
            allInside = false;
            break;
          }
        }
        costUp[node] = (ys[row + 1] - ys[row]) * (allInside ? 1 : OUTSIDE_PENALTY);
      }
    }
  }
  return { xs, ys, costRight, costUp };
}

/** Nudo de la red que corresponde a un punto del plano. */
export function nodeOf(graph: RouteGraph, point: Point2): number {
  return nearestIndex(graph.ys, point.y) * graph.xs.length + nearestIndex(graph.xs, point.x);
}

export interface RouteTree {
  /** Tramos del trazado en planta, ya unidos en rectas largas. */
  segments: Segment[];
  /** Longitud total en planta, en metros (cada tramo cuenta una vez). */
  lengthM: number;
  /** Parte de esa longitud que va por fuera de la planta detectada. */
  outsideM: number;
  /** Longitud en planta desde el origen hasta cada punto, siguiendo el trazado. */
  pathM: number[];
  /** Recorrido en planta desde el origen hasta cada punto (lista de esquinas). */
  paths: Point2[][];
}

/**
 * Traza el árbol que une `root` (el cuadro) con todos los `terminals`.
 * Método: se parte del cuadro y se engancha cada vez el punto más cercano a
 * lo ya tendido, por el camino más corto.
 */
export function routeTree(graph: RouteGraph, root: Point2, terminals: Point2[]): RouteTree {
  const columns = graph.xs.length;
  const rows = graph.ys.length;
  const count = columns * rows;
  const { costRight, costUp } = graph;

  const cost = new Float64Array(count).fill(Infinity);
  const heap = new MinHeap();
  const inTree = new Uint8Array(count);
  /** Nudo anterior de cada nudo del árbol, hacia el cuadro (−1 en el cuadro). */
  const parent = new Int32Array(count).fill(-1);

  const rootNode = nodeOf(graph, root);
  inTree[rootNode] = 1;
  cost[rootNode] = 0;
  heap.push(0, rootNode);

  /** Coste del paso entre dos nudos vecinos. */
  const stepCost = (from: number, direction: 0 | 1 | 2 | 3): number => {
    // 0 = izquierda, 1 = derecha, 2 = abajo, 3 = arriba
    if (direction === 0) return from % columns > 0 ? costRight[from - 1] : 0;
    if (direction === 1) return from % columns < columns - 1 ? costRight[from] : 0;
    if (direction === 2) return from >= columns ? costUp[from - columns] : 0;
    return from < count - columns ? costUp[from] : 0;
  };
  const neighbour = (from: number, direction: 0 | 1 | 2 | 3): number =>
    direction === 0 ? from - 1 : direction === 1 ? from + 1 : direction === 2 ? from - columns : from + columns;
  const DIRECTIONS = [0, 1, 2, 3] as const;

  /** Propaga los costes hasta que no mejora ninguno. */
  const relax = () => {
    while (heap.size > 0) {
      const node = heap.pop();
      if (heap.lastCost > cost[node]) continue;
      for (const direction of DIRECTIONS) {
        const step = stepCost(node, direction);
        if (step === 0) continue;
        const next = neighbour(node, direction);
        const candidate = cost[node] + step;
        if (candidate < cost[next] - EPSILON) {
          cost[next] = candidate;
          heap.push(candidate, next);
        }
      }
    }
  };

  const terminalNodes = terminals.map((terminal) => nodeOf(graph, terminal));
  const pending = new Set<number>();
  terminalNodes.forEach((node, index) => {
    if (!inTree[node]) pending.add(index);
  });

  relax();
  while (pending.size > 0) {
    // El punto pendiente más cercano a lo ya tendido.
    let chosen = -1;
    for (const index of pending) {
      if (chosen === -1 || cost[terminalNodes[index]] < cost[terminalNodes[chosen]] - EPSILON) chosen = index;
    }
    // Camino de vuelta hasta el árbol, siguiendo recto mientras se pueda.
    let current = terminalNodes[chosen];
    let heading: 0 | 1 | 2 | 3 | -1 = -1;
    const path: number[] = [current];
    let guard = count + 4;
    while (!inTree[current] && guard-- > 0) {
      let best: 0 | 1 | 2 | 3 | -1 = -1;
      const candidates: ReadonlyArray<0 | 1 | 2 | 3> = heading === -1 ? DIRECTIONS : [heading, ...DIRECTIONS.filter((direction) => direction !== heading)];
      for (const direction of candidates) {
        const step = stepCost(current, direction);
        if (step === 0) continue;
        const next = neighbour(current, direction);
        if (Math.abs(cost[next] + step - cost[current]) <= EPSILON * Math.max(1, cost[current])) {
          best = direction;
          break;
        }
      }
      if (best === -1) break;
      heading = best;
      current = neighbour(current, best);
      path.push(current);
    }
    if (!inTree[current]) {
      // No se ha podido volver hasta lo ya tendido (no debería ocurrir): se deja ese punto sin trazar.
      pending.delete(chosen);
      continue;
    }
    // Se incorpora el camino al árbol (de la parte tendida hacia el punto nuevo).
    for (let i = path.length - 2; i >= 0; i--) {
      const node = path[i];
      if (inTree[node]) continue;
      inTree[node] = 1;
      parent[node] = path[i + 1];
      cost[node] = 0;
      heap.push(0, node);
    }
    for (const index of [...pending]) if (inTree[terminalNodes[index]]) pending.delete(index);
    relax();
  }

  // ----- Medición -----
  const xOf = (node: number) => graph.xs[node % columns];
  const yOf = (node: number) => graph.ys[(node - (node % columns)) / columns];
  const edgeLength = (a: number, b: number) => Math.abs(xOf(a) - xOf(b)) + Math.abs(yOf(a) - yOf(b));
  const edgeOutside = (a: number, b: number): boolean => {
    const low = Math.min(a, b);
    const horizontal = Math.abs(a - b) === 1;
    const stored = horizontal ? costRight[low] : costUp[low];
    return stored > edgeLength(a, b) * 2;
  };

  let lengthM = 0;
  let outsideM = 0;
  const children = new Map<number, number[]>();
  for (let node = 0; node < count; node++) {
    if (!inTree[node] || parent[node] === -1) continue;
    const size = edgeLength(node, parent[node]);
    lengthM += size;
    if (edgeOutside(node, parent[node])) outsideM += size;
    const list = children.get(parent[node]);
    if (list) list.push(node);
    else children.set(parent[node], [node]);
  }

  // Longitud y recorrido desde el cuadro hasta cada punto.
  const pathM: number[] = [];
  const paths: Point2[][] = [];
  for (const node of terminalNodes) {
    let total = 0;
    const corners: Point2[] = [];
    let current = node;
    let previousHorizontal: boolean | null = null;
    corners.push({ x: xOf(current), y: yOf(current) });
    let guard = count + 4;
    while (parent[current] !== -1 && guard-- > 0) {
      const next = parent[current];
      total += edgeLength(current, next);
      const horizontal = Math.abs(current - next) === 1;
      if (previousHorizontal !== null && horizontal !== previousHorizontal) corners.push({ x: xOf(current), y: yOf(current) });
      previousHorizontal = horizontal;
      current = next;
    }
    if (current !== node) corners.push({ x: xOf(current), y: yOf(current) });
    pathM.push(inTree[node] ? total : Infinity);
    paths.push(corners.reverse());
  }

  // Tramos largos para dibujar: se unen los pasos seguidos en la misma dirección.
  const segments: Segment[] = [];
  const stack: number[] = [rootNode];
  while (stack.length > 0) {
    const from = stack.pop()!;
    for (const first of children.get(from) ?? []) {
      // Se avanza en línea recta mientras no haya ramas ni cambie la dirección.
      const horizontal = Math.abs(first - from) === 1;
      let end = first;
      for (;;) {
        const next = children.get(end);
        if (!next || next.length !== 1) break;
        if ((Math.abs(next[0] - end) === 1) !== horizontal) break;
        end = next[0];
      }
      segments.push({ a: { x: xOf(from), y: yOf(from) }, b: { x: xOf(end), y: yOf(end) } });
      stack.push(end);
    }
  }

  return { segments, lengthM, outsideM, pathM, paths };
}

export interface StarRoute {
  /** Longitud en planta desde el origen, en metros (`Infinity` si no se ha podido llegar). */
  lengthM: number;
  /** Parte de esa longitud que va por fuera de la planta detectada. */
  outsideM: number;
  /** Recorrido desde el origen (lista de esquinas). */
  path: Point2[];
  /** El mismo recorrido en tramos rectos. */
  segments: Segment[];
}

/**
 * Traza un camino independiente desde `root` hasta cada punto (red en estrella:
 * cada punto lleva su propio tubo, como la red interior de telecomunicaciones).
 * Es el camino más corto de cada uno, con una sola búsqueda desde el origen.
 */
export function routeStar(graph: RouteGraph, root: Point2, terminals: Point2[]): StarRoute[] {
  const columns = graph.xs.length;
  const rows = graph.ys.length;
  const count = columns * rows;
  const { costRight, costUp } = graph;
  const cost = new Float64Array(count).fill(Infinity);
  const heap = new MinHeap();
  const rootNode = nodeOf(graph, root);
  cost[rootNode] = 0;
  heap.push(0, rootNode);
  const stepCost = (from: number, direction: 0 | 1 | 2 | 3): number => {
    if (direction === 0) return from % columns > 0 ? costRight[from - 1] : 0;
    if (direction === 1) return from % columns < columns - 1 ? costRight[from] : 0;
    if (direction === 2) return from >= columns ? costUp[from - columns] : 0;
    return from < count - columns ? costUp[from] : 0;
  };
  const neighbour = (from: number, direction: 0 | 1 | 2 | 3): number =>
    direction === 0 ? from - 1 : direction === 1 ? from + 1 : direction === 2 ? from - columns : from + columns;
  const DIRECTIONS = [0, 1, 2, 3] as const;
  while (heap.size > 0) {
    const node = heap.pop();
    if (heap.lastCost > cost[node]) continue;
    for (const direction of DIRECTIONS) {
      const step = stepCost(node, direction);
      if (step === 0) continue;
      const next = neighbour(node, direction);
      const candidate = cost[node] + step;
      if (candidate < cost[next] - EPSILON) {
        cost[next] = candidate;
        heap.push(candidate, next);
      }
    }
  }
  const xOf = (node: number) => graph.xs[node % columns];
  const yOf = (node: number) => graph.ys[(node - (node % columns)) / columns];
  return terminals.map((terminal) => {
    const end = nodeOf(graph, terminal);
    if (!Number.isFinite(cost[end])) return { lengthM: Infinity, outsideM: 0, path: [], segments: [] };
    // Vuelta al origen siguiendo recto mientras se pueda (igual que en `routeTree`).
    const corners: Point2[] = [{ x: xOf(end), y: yOf(end) }];
    let current = end;
    let heading: 0 | 1 | 2 | 3 | -1 = -1;
    let lengthM = 0;
    let outsideM = 0;
    let guard = count + 4;
    while (current !== rootNode && guard-- > 0) {
      let best: 0 | 1 | 2 | 3 | -1 = -1;
      const candidates: ReadonlyArray<0 | 1 | 2 | 3> = heading === -1 ? DIRECTIONS : [heading, ...DIRECTIONS.filter((direction) => direction !== heading)];
      for (const direction of candidates) {
        const step = stepCost(current, direction);
        if (step === 0) continue;
        const next = neighbour(current, direction);
        if (Math.abs(cost[next] + step - cost[current]) <= EPSILON * Math.max(1, cost[current])) {
          best = direction;
          break;
        }
      }
      if (best === -1) break;
      const next = neighbour(current, best);
      const size = Math.abs(xOf(current) - xOf(next)) + Math.abs(yOf(current) - yOf(next));
      lengthM += size;
      if (stepCost(current, best) > size * 2) outsideM += size;
      if (heading !== -1 && best !== heading && (best < 2) !== (heading < 2)) corners.push({ x: xOf(current), y: yOf(current) });
      heading = best;
      current = next;
    }
    corners.push({ x: xOf(current), y: yOf(current) });
    corners.reverse();
    const segments: Segment[] = [];
    for (let index = 1; index < corners.length; index++) {
      const a = corners[index - 1];
      const b = corners[index];
      if (Math.abs(a.x - b.x) + Math.abs(a.y - b.y) > 1e-9) segments.push({ a, b });
    }
    return { lengthM, outsideM, path: corners, segments };
  });
}
