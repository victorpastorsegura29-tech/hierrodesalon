// «Aplanar» el DXF: deshacer los bloques y dejar todo el dibujo como una lista
// de piezas sencillas (tramos rectos, arcos, círculos, textos y puntos) en las
// coordenadas del plano.
//
// Un bloque es un dibujo pequeño que se repite (un enchufe, una puerta). En el
// DXF aparece una sola vez y luego se «inserta» muchas veces con su posición,
// giro y escala. Aquí se calcula dónde cae cada pieza de cada inserción, y se
// apunta de qué inserción viene, para poder decidir después si esa inserción
// es un símbolo eléctrico, una puerta o parte de los muros.

import type { DxfDocument, DxfEntity, DxfInsert, Point2 } from "./dxf";

export interface Segment {
  a: Point2;
  b: Point2;
}

export interface FlatSegment extends Segment {
  layer: string;
  /** Inserción de bloque de la que viene (índice en `inserts`), o −1 si está suelto. */
  owner: number;
}

export interface FlatArc {
  center: Point2;
  radius: number;
  /** Extremos del arco, recorrido en sentido antihorario de `start` a `end`. */
  start: Point2;
  end: Point2;
  /** Ángulo que abarca, en radianes (siempre positivo). */
  sweep: number;
  layer: string;
  owner: number;
}

export interface FlatCircle {
  center: Point2;
  radius: number;
  layer: string;
  owner: number;
}

export interface FlatText {
  text: string;
  /** Centro aproximado del texto. */
  position: Point2;
  height: number;
  layer: string;
  owner: number;
}

export interface FlatPoint {
  position: Point2;
  layer: string;
  owner: number;
}

/** Rango [desde, hasta) dentro de una lista de piezas. */
type Range = [number, number];

export interface FlatInsert {
  /** Nombre del bloque. */
  name: string;
  layer: string;
  /** Punto de inserción, ya en coordenadas del plano. */
  position: Point2;
  attributes: Record<string, string>;
  /** Inserción que la contiene (bloques dentro de bloques), o −1. */
  parent: number;
  /** Piezas que ha generado esta inserción, incluidas las de sus bloques interiores. */
  ranges: { segments: Range; arcs: Range; circles: Range; texts: Range; points: Range };
}

export interface FlatPlan {
  segments: FlatSegment[];
  arcs: FlatArc[];
  circles: FlatCircle[];
  texts: FlatText[];
  points: FlatPoint[];
  inserts: FlatInsert[];
  /** Bloques que se insertan pero no están definidos en el archivo. */
  missingBlocks: string[];
  /** Capas apagadas o inutilizadas que tenían dibujo (no se ha leído). */
  hiddenLayers: string[];
  /** Piezas con coordenadas imposibles (ver `MAX_COORDINATE`), que no se han leído. */
  brokenPieces: number;
}

// ---------------------------------------------------------------------------
// Transformaciones (mover, girar, escalar y reflejar)
// ---------------------------------------------------------------------------

/** Matriz afín: x' = a·x + c·y + e ; y' = b·x + d·y + f. */
type Matrix = readonly [number, number, number, number, number, number];

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];
/** Reflejo en X: lo que hace AutoCAD con las entidades «del revés». */
const MIRROR_X: Matrix = [-1, 0, 0, 1, 0, 0];

/** Devuelve la transformación «primero `second`, luego `first`». */
function compose(first: Matrix, second: Matrix): Matrix {
  return [
    first[0] * second[0] + first[2] * second[1],
    first[1] * second[0] + first[3] * second[1],
    first[0] * second[2] + first[2] * second[3],
    first[1] * second[2] + first[3] * second[3],
    first[0] * second[4] + first[2] * second[5] + first[4],
    first[1] * second[4] + first[3] * second[5] + first[5],
  ];
}

function apply(matrix: Matrix, point: Point2): Point2 {
  return {
    x: matrix[0] * point.x + matrix[2] * point.y + matrix[4],
    y: matrix[1] * point.x + matrix[3] * point.y + matrix[5],
  };
}

function determinant(matrix: Matrix): number {
  return matrix[0] * matrix[3] - matrix[1] * matrix[2];
}

/** `true` si la transformación conserva las formas (misma escala en las dos direcciones). */
function isUniform(matrix: Matrix): boolean {
  const scaleX = Math.hypot(matrix[0], matrix[1]);
  const scaleY = Math.hypot(matrix[2], matrix[3]);
  const perpendicular = Math.abs(matrix[0] * matrix[2] + matrix[1] * matrix[3]);
  const reference = Math.max(scaleX, scaleY, 1e-12);
  return Math.abs(scaleX - scaleY) <= 1e-6 * reference && perpendicular <= 1e-6 * reference * reference;
}

function translation(x: number, y: number): Matrix {
  return [1, 0, 0, 1, x, y];
}

function rotation(degrees: number): Matrix {
  const radians = (degrees * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  return [cos, sin, -sin, cos, 0, 0];
}

function scaling(x: number, y: number): Matrix {
  return [x, 0, 0, y, 0, 0];
}

// ---------------------------------------------------------------------------
// Curvas
// ---------------------------------------------------------------------------

/** Número de tramos rectos con los que se aproxima una curva al trocearla. */
const CURVE_STEPS_PER_TURN = 48;

/** Puntos de un arco de circunferencia, de `startAngle` a `startAngle + sweep` (radianes). */
export function arcPoints(center: Point2, radius: number, startAngle: number, sweep: number): Point2[] {
  const steps = Math.max(2, Math.ceil((Math.abs(sweep) / (Math.PI * 2)) * CURVE_STEPS_PER_TURN));
  const points: Point2[] = [];
  for (let i = 0; i <= steps; i++) {
    const angle = startAngle + (sweep * i) / steps;
    points.push({ x: center.x + radius * Math.cos(angle), y: center.y + radius * Math.sin(angle) });
  }
  return points;
}

/** Trocea un arco ya aplanado en tramos rectos. */
export function tessellateArc(arc: Pick<FlatArc, "center" | "radius" | "start" | "sweep">): Point2[] {
  const startAngle = Math.atan2(arc.start.y - arc.center.y, arc.start.x - arc.center.x);
  return arcPoints(arc.center, arc.radius, startAngle, arc.sweep);
}

/** Trocea un círculo en tramos rectos (el último punto repite el primero). */
export function tessellateCircle(circle: Pick<FlatCircle, "center" | "radius">): Point2[] {
  return arcPoints(circle.center, circle.radius, 0, Math.PI * 2);
}

/** Ángulo de `from` a `to` en sentido antihorario, entre 0 (excluido) y 2π. */
function counterclockwiseSweep(from: number, to: number): number {
  let sweep = (to - from) % (Math.PI * 2);
  if (sweep <= 1e-12) sweep += Math.PI * 2;
  return sweep;
}

// ---------------------------------------------------------------------------
// Aplanado
// ---------------------------------------------------------------------------

/** Bloques dentro de bloques: a partir de esta profundidad se deja de bajar. */
const MAX_DEPTH = 12;
/** Tope de inserciones, para que un archivo mal hecho no bloquee el navegador. */
const MAX_INSERTS = 200_000;
/**
 * Ningún plano llega a esta coordenada: ni uno en milímetros con coordenadas de
 * topógrafo, que se queda en unos miles de millones. Es un archivo estropeado.
 */
const MAX_COORDINATE = 1e12;

export interface FlattenOptions {
  /** Leer también las capas apagadas o inutilizadas. Por defecto, no. */
  includeHiddenLayers?: boolean;
}

/** Deshace los bloques del DXF y devuelve todas sus piezas en coordenadas del dibujo. */
export function flattenDxf(document: DxfDocument, options: FlattenOptions = {}): FlatPlan {
  const plan: FlatPlan = {
    segments: [],
    arcs: [],
    circles: [],
    texts: [],
    points: [],
    inserts: [],
    missingBlocks: [],
    hiddenLayers: [],
    brokenPieces: 0,
  };
  const missing = new Set<string>();
  const hidden = new Set<string>();

  const isLayerHidden = (layer: string): boolean => {
    if (options.includeHiddenLayers) return false;
    const info = document.layers.get(layer);
    if (!info || info.visible) return false;
    hidden.add(layer);
    return true;
  };

  /** `true` si los puntos caen en un sitio posible; si no, apunta la pieza como estropeada. */
  const readable = (...points: Point2[]): boolean => {
    const fine = points.every((point) => Math.abs(point.x) <= MAX_COORDINATE && Math.abs(point.y) <= MAX_COORDINATE);
    if (!fine) plan.brokenPieces++;
    return fine;
  };

  /** Añade los tramos rectos de una lista de puntos. */
  const pushPath = (points: Point2[], matrix: Matrix, layer: string, owner: number) => {
    for (let i = 0; i + 1 < points.length; i++) {
      const a = apply(matrix, points[i]);
      const b = apply(matrix, points[i + 1]);
      if (a.x === b.x && a.y === b.y) continue;
      if (!readable(a, b)) continue;
      plan.segments.push({ a, b, layer, owner });
    }
  };

  /** Añade un arco que va de `startAngle` barriendo `sweep` radianes en sentido antihorario. */
  const pushArc = (center: Point2, radius: number, startAngle: number, sweep: number, matrix: Matrix, layer: string, owner: number) => {
    if (!(radius > 0) || !(sweep > 0)) return;
    if (!isUniform(matrix)) {
      // Con escalas distintas en X e Y el arco deja de ser circular: se trocea.
      pushPath(arcPoints(center, radius, startAngle, sweep), matrix, layer, owner);
      return;
    }
    const first = apply(matrix, { x: center.x + radius * Math.cos(startAngle), y: center.y + radius * Math.sin(startAngle) });
    const endAngle = startAngle + sweep;
    const last = apply(matrix, { x: center.x + radius * Math.cos(endAngle), y: center.y + radius * Math.sin(endAngle) });
    const det = determinant(matrix);
    // Un reflejo invierte el sentido de giro: se intercambian los extremos.
    const flipped = det < 0;
    const middle = apply(matrix, center);
    if (!readable(middle, first, last)) return;
    plan.arcs.push({
      center: middle,
      radius: radius * Math.sqrt(Math.abs(det)),
      start: flipped ? last : first,
      end: flipped ? first : last,
      sweep,
      layer,
      owner,
    });
  };

  const visit = (
    entities: DxfEntity[],
    matrix: Matrix,
    inheritedLayer: string | null,
    owner: number,
    stack: string[],
  ) => {
    for (const entity of entities) {
      // Dentro de un bloque, lo dibujado en la capa "0" toma la capa de la inserción.
      const layer = entity.layer === "0" && inheritedLayer !== null ? inheritedLayer : entity.layer;
      if (isLayerHidden(layer)) continue;
      const local = entity.mirrored ? compose(matrix, MIRROR_X) : matrix;

      switch (entity.type) {
        case "LINE":
          pushPath([entity.start, entity.end], local, layer, owner);
          break;

        case "POLYLINE": {
          const count = entity.vertices.length;
          const last = entity.closed ? count : count - 1;
          for (let i = 0; i < last; i++) {
            const from = entity.vertices[i];
            const to = entity.vertices[(i + 1) % count];
            const chord = Math.hypot(to.x - from.x, to.y - from.y);
            if (chord === 0) continue;
            if (Math.abs(from.bulge) < 1e-9) {
              pushPath([from, to], local, layer, owner);
              continue;
            }
            // Tramo curvo: «bulge» = tangente de la cuarta parte del ángulo del arco.
            const bulge = from.bulge;
            const offset = (chord * (1 - bulge * bulge)) / (4 * bulge);
            const center = {
              x: (from.x + to.x) / 2 - ((to.y - from.y) / chord) * offset,
              y: (from.y + to.y) / 2 + ((to.x - from.x) / chord) * offset,
            };
            const radius = (chord * (1 + bulge * bulge)) / (4 * Math.abs(bulge));
            const sweep = 4 * Math.atan(Math.abs(bulge));
            // Con curvatura negativa el arco va en sentido horario: se recorre desde el otro extremo.
            const first = bulge > 0 ? from : to;
            pushArc(center, radius, Math.atan2(first.y - center.y, first.x - center.x), sweep, local, layer, owner);
          }
          break;
        }

        case "ARC": {
          const startAngle = (entity.startAngle * Math.PI) / 180;
          const endAngle = (entity.endAngle * Math.PI) / 180;
          pushArc(entity.center, entity.radius, startAngle, counterclockwiseSweep(startAngle, endAngle), local, layer, owner);
          break;
        }

        case "CIRCLE":
          if (!(entity.radius > 0)) break;
          if (isUniform(local)) {
            const center = apply(local, entity.center);
            const radius = entity.radius * Math.sqrt(Math.abs(determinant(local)));
            if (readable({ x: center.x - radius, y: center.y - radius }, { x: center.x + radius, y: center.y + radius })) {
              plan.circles.push({ center, radius, layer, owner });
            }
          } else {
            pushPath(arcPoints(entity.center, entity.radius, 0, Math.PI * 2), local, layer, owner);
          }
          break;

        case "ELLIPSE": {
          const major = Math.hypot(entity.majorAxis.x, entity.majorAxis.y);
          if (!(major > 0)) break;
          const tilt = Math.atan2(entity.majorAxis.y, entity.majorAxis.x);
          const sweep = counterclockwiseSweep(entity.startParam, entity.endParam);
          const steps = Math.max(8, Math.ceil((sweep / (Math.PI * 2)) * CURVE_STEPS_PER_TURN));
          const points: Point2[] = [];
          for (let i = 0; i <= steps; i++) {
            const t = entity.startParam + (sweep * i) / steps;
            const px = major * Math.cos(t);
            const py = major * entity.ratio * Math.sin(t);
            points.push({
              x: entity.center.x + px * Math.cos(tilt) - py * Math.sin(tilt),
              y: entity.center.y + px * Math.sin(tilt) + py * Math.cos(tilt),
            });
          }
          pushPath(points, local, layer, owner);
          break;
        }

        case "TEXT": {
          // Centro aproximado del texto a partir de su punto de referencia.
          const width = entity.text.length * entity.height * 0.6;
          const along = (-entity.anchor.h * width) / 2;
          const across = (-entity.anchor.v * entity.height) / 2;
          const turn = (entity.rotation * Math.PI) / 180;
          const position = apply(local, {
            x: entity.position.x + along * Math.cos(turn) - across * Math.sin(turn),
            y: entity.position.y + along * Math.sin(turn) + across * Math.cos(turn),
          });
          if (!readable(position)) break;
          plan.texts.push({
            text: entity.text,
            position,
            height: entity.height * Math.sqrt(Math.abs(determinant(local))),
            layer,
            owner,
          });
          break;
        }

        case "POINT": {
          const position = apply(local, entity.position);
          if (readable(position)) plan.points.push({ position, layer, owner });
          break;
        }

        case "INSERT":
          visitInsert(entity, local, layer, owner, stack);
          break;
      }
    }
  };

  const visitInsert = (insert: DxfInsert, matrix: Matrix, layer: string, owner: number, stack: string[]) => {
    const block = document.blocks.get(insert.name);
    if (!block) {
      missing.add(insert.name);
      return;
    }
    // Un bloque que se contiene a sí mismo (archivo corrupto) no se sigue.
    if (stack.includes(insert.name) || stack.length >= MAX_DEPTH) return;

    for (let row = 0; row < insert.rows; row++) {
      for (let column = 0; column < insert.columns; column++) {
        if (plan.inserts.length >= MAX_INSERTS) return;
        // Orden: llevar el punto base al origen, escalar, girar y colocar.
        const placement = compose(
          compose(translation(insert.position.x, insert.position.y), rotation(insert.rotation)),
          compose(
            translation(column * insert.columnSpacing, row * insert.rowSpacing),
            compose(scaling(insert.scaleX, insert.scaleY), translation(-block.base.x, -block.base.y)),
          ),
        );
        const full = compose(matrix, placement);
        const position = apply(full, block.base);
        if (!readable(position)) continue;
        const id = plan.inserts.length;
        const instance: FlatInsert = {
          name: insert.name,
          layer,
          position,
          attributes: insert.attributes,
          parent: owner,
          ranges: {
            segments: [plan.segments.length, 0],
            arcs: [plan.arcs.length, 0],
            circles: [plan.circles.length, 0],
            texts: [plan.texts.length, 0],
            points: [plan.points.length, 0],
          },
        };
        plan.inserts.push(instance);
        visit(block.entities, full, layer, id, [...stack, insert.name]);
        instance.ranges.segments[1] = plan.segments.length;
        instance.ranges.arcs[1] = plan.arcs.length;
        instance.ranges.circles[1] = plan.circles.length;
        instance.ranges.texts[1] = plan.texts.length;
        instance.ranges.points[1] = plan.points.length;
      }
    }
  };

  visit(document.entities, IDENTITY, null, -1, []);
  plan.missingBlocks = [...missing].sort();
  plan.hiddenLayers = [...hidden].sort();
  return plan;
}

/** Multiplica todas las medidas del plano por `factor` (para pasarlo a metros). */
export function scalePlan(plan: FlatPlan, factor: number): FlatPlan {
  const scale = (point: Point2): Point2 => ({ x: point.x * factor, y: point.y * factor });
  return {
    ...plan,
    segments: plan.segments.map((segment) => ({ ...segment, a: scale(segment.a), b: scale(segment.b) })),
    arcs: plan.arcs.map((arc) => ({
      ...arc,
      center: scale(arc.center),
      start: scale(arc.start),
      end: scale(arc.end),
      radius: arc.radius * factor,
    })),
    circles: plan.circles.map((circle) => ({ ...circle, center: scale(circle.center), radius: circle.radius * factor })),
    texts: plan.texts.map((text) => ({ ...text, position: scale(text.position), height: text.height * factor })),
    points: plan.points.map((point) => ({ ...point, position: scale(point.position) })),
    inserts: plan.inserts.map((insert) => ({ ...insert, position: scale(insert.position) })),
  };
}

/**
 * Ángulo dominante de un conjunto de tramos, en radianes, entre −45° y 45°.
 *
 * Casi todos los muros de una planta son paralelos o perpendiculares entre sí.
 * Si el plano está dibujado girado (por ejemplo, orientado al norte), este es
 * el giro que hay que deshacer para que los muros queden horizontales y
 * verticales. Los tramos cuentan según su longitud.
 */
export function dominantAngle(segments: Segment[]): number {
  const BINS = 360; // 0,25° cada uno, de 0° a 90°
  const histogram = new Float64Array(BINS);
  const items: Array<{ degrees: number; weight: number }> = [];
  for (const segment of segments) {
    const dx = segment.b.x - segment.a.x;
    const dy = segment.b.y - segment.a.y;
    const weight = Math.hypot(dx, dy);
    if (weight < 1e-9) continue;
    let degrees = ((Math.atan2(dy, dx) * 180) / Math.PI) % 90;
    if (degrees < 0) degrees += 90;
    histogram[Math.min(BINS - 1, Math.floor(degrees * 4))] += weight;
    items.push({ degrees, weight });
  }
  if (items.length === 0) return 0;
  let peak = 0;
  let peakWeight = -1;
  for (let bin = 0; bin < BINS; bin++) {
    const weight = histogram[(bin + BINS - 1) % BINS] + histogram[bin] + histogram[(bin + 1) % BINS];
    if (weight > peakWeight) {
      peakWeight = weight;
      peak = bin;
    }
  }
  // Afinar: media, ponderada por longitud, de los tramos a menos de 0,5° del máximo.
  const center = (peak + 0.5) / 4;
  let sum = 0;
  let total = 0;
  for (const item of items) {
    let offset = item.degrees - center;
    if (offset > 45) offset -= 90;
    if (offset < -45) offset += 90;
    if (Math.abs(offset) > 0.5) continue;
    sum += offset * item.weight;
    total += item.weight;
  }
  let angle = center + (total > 0 ? sum / total : 0);
  if (angle > 45) angle -= 90;
  return (angle * Math.PI) / 180;
}

/** Gira todas las piezas de un plano `angle` radianes alrededor de `pivot`. */
export function rotatePlan(plan: FlatPlan, angle: number, pivot: Point2): FlatPlan {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const turn = (point: Point2): Point2 => {
    const x = point.x - pivot.x;
    const y = point.y - pivot.y;
    return { x: pivot.x + x * cos - y * sin, y: pivot.y + x * sin + y * cos };
  };
  return {
    ...plan,
    segments: plan.segments.map((segment) => ({ ...segment, a: turn(segment.a), b: turn(segment.b) })),
    arcs: plan.arcs.map((arc) => ({ ...arc, center: turn(arc.center), start: turn(arc.start), end: turn(arc.end) })),
    circles: plan.circles.map((circle) => ({ ...circle, center: turn(circle.center) })),
    texts: plan.texts.map((text) => ({ ...text, position: turn(text.position) })),
    points: plan.points.map((point) => ({ ...point, position: turn(point.position) })),
    inserts: plan.inserts.map((insert) => ({ ...insert, position: turn(insert.position) })),
  };
}
