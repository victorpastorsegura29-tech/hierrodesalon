// Del dibujo de una página de PDF a un plano DXF que el resto de la
// herramienta ya sabe leer.
//
// Un PDF exportado desde un programa de CAD guarda el plano como trazos
// (líneas y curvas) y textos, en milímetros de papel. Lo que se pierde por el
// camino es justo lo que el lector de DXF usa para entender el plano:
//   - la ESCALA: el PDF no dice a cuántos metros reales equivale un
//     milímetro de papel. Se busca el rótulo «E 1:50» del plano; si no está,
//     se deduce por el tamaño de las puertas; si tampoco, se supone 1:100 y
//     se avisa (la persona la cambia en los ajustes).
//   - las CAPAS: AutoCAD y otros programas las guardan en el PDF si se marca
//     «incluir información de capas» (grupos de contenido opcional). Si no
//     están, se agrupan los trazos por grosor y se toman como muros los más
//     gruesos, que es como se dibujan los muros cortados en un plano.
//   - los BLOQUES: un enchufe es un puñado de trazos sueltos. Se buscan los
//     dibujos pequeños que se repiten igual (aunque estén girados) y cada
//     grupo se convierte en un «símbolo» que se puede asignar a mano. Si el
//     plano tiene leyenda, el texto que va junto al símbolo le da nombre y se
//     reconoce solo («Base de enchufe 16 A»).
//
// Este archivo no sabe nada de PDF: recibe los trazos y textos de la página ya
// sacados (pdf.ts) y devuelve el dibujo para escribirlo como DXF. Así se puede
// probar sin abrir ningún PDF.
//
// Son criterios de la herramienta, no valores normativos.

import type { Point2 } from "./dxf";
import type { DrawBlock, DrawItem, Drawing } from "./escribir-dxf";
import { classifyLayer, classifyRoomLabel, normalizeName } from "./clasificar";

// ---------------------------------------------------------------------------
// Datos de entrada (lo que se saca de la página)
// ---------------------------------------------------------------------------

/** Un tramo de un trazo, en puntos de PDF (1/72 de pulgada) y coordenadas de la página. */
export type PdfSegment = { type: "line"; to: Point2 } | { type: "curve"; c1: Point2; c2: Point2; to: Point2 };

export interface PdfSubpath {
  start: Point2;
  segments: PdfSegment[];
  closed: boolean;
}

export interface PdfPath {
  subpaths: PdfSubpath[];
  stroke: boolean;
  fill: boolean;
  /** Grosor del trazo en puntos de PDF (0 = el más fino que pinte la pantalla). */
  lineWidth: number;
  /** Color del trazo y del relleno, de 0 a 1. */
  strokeColor: [number, number, number];
  fillColor: [number, number, number];
  /** Capa del PDF (grupo de contenido opcional), o `null` si no está en ninguna. */
  layer: string | null;
}

export interface PdfText {
  text: string;
  /** Inicio de la línea base del texto, en puntos de PDF. */
  x: number;
  y: number;
  /** Altura de la letra y ancho del texto, en puntos de PDF. */
  height: number;
  width: number;
  /** Giro, en grados (sentido antihorario). */
  angleDeg: number;
  layer: string | null;
}

export interface PdfPage {
  /** Número de página, desde 1. */
  number: number;
  /** Tamaño de la página, en puntos de PDF. */
  width: number;
  height: number;
  paths: PdfPath[];
  texts: PdfText[];
  /** Capas que trae el PDF, con si están encendidas. */
  layers: Array<{ name: string; visible: boolean }>;
  /** Imágenes pintadas en la página (un plano escaneado es solo una imagen). */
  images: number;
}

// ---------------------------------------------------------------------------
// Resultado
// ---------------------------------------------------------------------------

/** Palabras de una leyenda de instalación. */
const LEGEND_WORDS = /\b(toma\w*|enchuf\w*|base\w*|punto\w*|interrupt\w*|conmut\w*|luz|lumin\w*|cuadro\w*|circuit\w*|\d+ ?a)\b/;

/** Escalas habituales de un plano de planta. */
export const PLAN_SCALES = [10, 20, 25, 50, 75, 100, 125, 150, 200, 250, 500] as const;

export type ScaleSource = "manual" | "text" | "doors" | "default";

export interface ScaleDispute {
  /** Lo que medirían de ancho las puertas con la escala escrita, en metros. */
  doorM: number;
  /** Escala con la que miden lo que mide una puerta. */
  scale: number;
}

export interface PdfConversion {
  /** El plano listo para escribir como DXF (en milímetros reales). */
  drawing: Drawing;
  /** Denominador de la escala usada (50 = 1:50). */
  scale: number;
  scaleSource: ScaleSource;
  /** Texto del plano del que sale la escala, si sale de un rótulo. */
  scaleText: string | null;
  /** Las puertas del dibujo desmienten la escala escrita (ver `doorsAgainst`), o `null` si cuadran. */
  scaleDispute: ScaleDispute | null;
  /** `true` si el PDF trae las capas del dibujo. */
  hasLayers: boolean;
  /** Grosor (mm de papel) de los trazos que se han tomado como muros, si se ha decidido por grosor. */
  wallWidthsMm: number[];
  /** Cuántas líneas, arcos y textos se han sacado. */
  counts: { lines: number; arcs: number; circles: number; texts: number };
  /** Grupos de dibujos repetidos convertidos en símbolos. */
  symbols: PdfSymbol[];
}

export interface PdfSymbol {
  /** Nombre del bloque que se le da en el DXF («Símbolo PDF 3»). */
  name: string;
  count: number;
  /** Texto de la leyenda del plano que lo acompaña, si lo hay. */
  legend: string | null;
  /** Dibujo del símbolo para enseñarlo: trazo SVG y su caja (`viewBox`). */
  preview: { path: string; viewBox: string };
}

export interface ConvertOptions {
  /** Escala elegida a mano (denominador), o `null` para deducirla. */
  scale: number | null;
  /**
   * Símbolos ya vistos en otras páginas u otros PDF: el mismo dibujo recibe
   * el mismo nombre (y lo que se le asigne a mano vale para todos). Se va llenando.
   */
  registry?: SymbolRegistry;
}

/** Nombres dados a cada dibujo de símbolo. */
export type SymbolRegistry = Array<{ shape: unknown; name: string }>;

// ---------------------------------------------------------------------------
// Medidas
// ---------------------------------------------------------------------------

/** Milímetros de papel por punto de PDF. */
const MM_PER_PT = 25.4 / 72;
/** Tolerancia de un arco ajustado a una curva, relativa al radio. */
const ARC_FIT_TOLERANCE = 0.015;
/** Un dibujo de más de esto (mm de papel) no es un símbolo. */
const MAX_SYMBOL_MM = 9;
/** Piezas a menos de esto (mm de papel) se consideran del mismo dibujo. */
const SYMBOL_JOIN_MM = 0.25;
/** Hoja de puerta habitual, en metros, para deducir la escala. */
const DOOR_RADIUS_M = { min: 0.6, max: 1.05, usual: 0.8 };
/** Fuera de estas medidas, en metros, no hay hoja de puerta que valga: la escala escrita no es la del dibujo. */
const POSSIBLE_DOOR_M = { min: 0.45, max: 1.3 };
/** Puertas que se miran para contrastar la escala escrita. */
const DOOR_SAMPLE = 100;

// ---------------------------------------------------------------------------
// Piezas del dibujo, en milímetros de papel
// ---------------------------------------------------------------------------

interface Style {
  layer: string | null;
  /** Grosor en mm de papel. */
  width: number;
  /** `true` si es el contorno de un relleno (sin trazo). */
  fillOnly: boolean;
  /** Luminosidad del relleno (0 negro, 1 blanco). */
  fillLuma: number;
}

interface Line {
  kind: "line";
  a: Point2;
  b: Point2;
  style: Style;
}

interface Arc {
  kind: "arc";
  center: Point2;
  radius: number;
  /** Ángulos en grados, de `start` a `end` en sentido antihorario. */
  start: number;
  end: number;
  style: Style;
}

interface Circle {
  kind: "circle";
  center: Point2;
  radius: number;
  style: Style;
}

type Piece = Line | Arc | Circle;

const sub = (a: Point2, b: Point2): Point2 => ({ x: a.x - b.x, y: a.y - b.y });
const dist = (a: Point2, b: Point2): number => Math.hypot(a.x - b.x, a.y - b.y);
const toMm = (point: Point2): Point2 => ({ x: point.x * MM_PER_PT, y: point.y * MM_PER_PT });
const luma = (color: [number, number, number]): number => 0.299 * color[0] + 0.587 * color[1] + 0.114 * color[2];
const normDeg = (deg: number): number => ((deg % 360) + 360) % 360;
const angleOf = (center: Point2, point: Point2): number => normDeg((Math.atan2(point.y - center.y, point.x - center.x) * 180) / Math.PI);

/** Punto de una curva de Bézier cúbica. */
function bezierAt(p0: Point2, c1: Point2, c2: Point2, p3: Point2, t: number): Point2 {
  const u = 1 - t;
  return {
    x: u * u * u * p0.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * p3.x,
    y: u * u * u * p0.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * p3.y,
  };
}

/** Circunferencia que pasa por tres puntos, o `null` si están alineados. */
function circleThrough(a: Point2, b: Point2, c: Point2): { center: Point2; radius: number } | null {
  const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
  if (Math.abs(d) < 1e-12) return null;
  const a2 = a.x * a.x + a.y * a.y;
  const b2 = b.x * b.x + b.y * b.y;
  const c2 = c.x * c.x + c.y * c.y;
  const center = {
    x: (a2 * (b.y - c.y) + b2 * (c.y - a.y) + c2 * (a.y - b.y)) / d,
    y: (a2 * (c.x - b.x) + b2 * (a.x - c.x) + c2 * (b.x - a.x)) / d,
  };
  return { center, radius: dist(center, a) };
}

/** `true` si el giro a → b → c es antihorario. */
const ccw = (a: Point2, b: Point2, c: Point2): boolean => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x) > 0;

/** Arco de circunferencia que va de `from` a `to` pasando por `via`. */
function arcThrough(from: Point2, via: Point2, to: Point2, style: Style): Arc | null {
  const circle = circleThrough(from, via, to);
  if (!circle) return null;
  const a0 = angleOf(circle.center, from);
  const a1 = angleOf(circle.center, to);
  // Si se recorre en sentido horario, el arco en sentido antihorario va de `to` a `from`.
  return ccw(from, via, to)
    ? { kind: "arc", center: circle.center, radius: circle.radius, start: a0, end: a1, style }
    : { kind: "arc", center: circle.center, radius: circle.radius, start: a1, end: a0, style };
}

/** Barrido de un arco en grados (de 0 a 360). */
const sweepOf = (arc: Arc): number => {
  const sweep = normDeg(arc.end - arc.start);
  return sweep === 0 ? 360 : sweep;
};

/** Si una curva de Bézier es (casi) un arco de circunferencia, ese arco. */
function fitArc(p0: Point2, c1: Point2, c2: Point2, p3: Point2, style: Style): Arc | null {
  const mid = bezierAt(p0, c1, c2, p3, 0.5);
  const arc = arcThrough(p0, mid, p3, style);
  if (!arc || arc.radius < 1e-6) return null;
  // Un arco de más de 180° en una sola curva no lo dibuja ningún programa de CAD.
  if (sweepOf(arc) > 181) return null;
  for (const t of [0.15, 0.3, 0.7, 0.85]) {
    if (Math.abs(dist(bezierAt(p0, c1, c2, p3, t), arc.center) - arc.radius) > ARC_FIT_TOLERANCE * arc.radius) return null;
  }
  return arc;
}

/** Une arcos seguidos de la misma circunferencia. Devuelve un círculo si dan la vuelta entera. */
function mergeArcs(arcs: Arc[]): Array<Arc | Circle> {
  const out: Array<Arc | Circle> = [];
  const same = (a: Arc, b: Arc) => dist(a.center, b.center) < 0.02 * a.radius + 1e-6 && Math.abs(a.radius - b.radius) < 0.02 * a.radius + 1e-6;
  const close = (a: number, b: number) => Math.min(normDeg(a - b), normDeg(b - a)) < 0.5;
  for (const arc of arcs) {
    const last = out[out.length - 1];
    if (last && last.kind === "arc" && same(last, arc)) {
      if (close(last.end, arc.start)) {
        last.end = arc.end;
        continue;
      }
      if (close(arc.end, last.start)) {
        last.start = arc.start;
        continue;
      }
    }
    out.push({ ...arc });
  }
  return out.map((piece) =>
    piece.kind === "arc" && (close(piece.start, piece.end) || sweepOf(piece) > 359) ? { kind: "circle", center: piece.center, radius: piece.radius, style: piece.style } : piece,
  );
}

/**
 * Busca arcos dibujados como muchos tramos rectos cortos (algunos programas
 * no guardan curvas en el PDF). Devuelve los tramos que siguen siendo rectos
 * y los arcos encontrados.
 */
function findPolygonArcs(points: Point2[], style: Style): { kept: Array<[Point2, Point2]>; arcs: Arc[] } {
  const kept: Array<[Point2, Point2]> = [];
  const arcs: Arc[] = [];
  const n = points.length - 1;
  let i = 0;
  while (i < n) {
    // Tramo largo de tramos cortos que giran todos hacia el mismo lado y lo mismo.
    let j = i;
    if (n - i >= 4) {
      const len = dist(points[i], points[i + 1]);
      const turn = (k: number) => {
        const a = sub(points[k + 1], points[k]);
        const b = sub(points[k + 2], points[k + 1]);
        return Math.atan2(a.x * b.y - a.y * b.x, a.x * b.x + a.y * b.y);
      };
      const first = turn(i);
      if (len > 0 && Math.abs(first) > 0.02 && Math.abs(first) < 0.8) {
        j = i + 1;
        while (j + 1 <= n && j - i < 400) {
          // Cada tramo, del mismo largo que el primero y girando lo mismo respecto al anterior.
          const next = dist(points[j], points[j + 1]);
          if (Math.abs(next - len) > 0.25 * len) break;
          const t = turn(j - 1);
          if (Math.sign(t) !== Math.sign(first) || Math.abs(t - first) > 0.35 * Math.abs(first) + 0.01) break;
          j++;
        }
      }
    }
    if (j - i >= 4) {
      const mid = points[Math.round((i + j) / 2)];
      // Vuelta entera (circunferencia en tramos): el principio y el final coinciden.
      const loop = dist(points[i], points[j]) < 1e-6;
      const fitted = loop ? circleThrough(points[i], points[i + Math.floor((j - i) / 3)], points[i + Math.floor((2 * (j - i)) / 3)]) : null;
      const arc: Arc | null = loop
        ? fitted && { kind: "arc", center: fitted.center, radius: fitted.radius, start: 0, end: 0, style }
        : arcThrough(points[i], mid, points[j], style);
      const fits =
        arc !== null &&
        points.slice(i, j + 1).every((point) => Math.abs(dist(point, arc.center) - arc.radius) < Math.max(0.03 * arc.radius, 0.05));
      if (arc && fits) {
        arcs.push(arc);
        i = j;
        continue;
      }
    }
    kept.push([points[i], points[i + 1]]);
    i++;
  }
  return { kept, arcs };
}

/** Convierte un trazo del PDF en piezas (líneas, arcos y círculos) en mm de papel. */
function piecesOf(path: PdfPath, scaleWidth: number): Piece[] {
  const style: Style = {
    layer: path.layer,
    width: path.lineWidth * MM_PER_PT * scaleWidth,
    fillOnly: path.fill && !path.stroke,
    fillLuma: luma(path.fillColor),
  };
  const pieces: Piece[] = [];
  for (const subpath of path.subpaths) {
    // Tramos rectos seguidos y curvas ya convertidas en arcos.
    let run: Point2[] = [toMm(subpath.start)];
    let arcs: Arc[] = [];
    const flushRun = () => {
      if (run.length >= 2) {
        const found = findPolygonArcs(run, style);
        for (const [a, b] of found.kept) if (dist(a, b) > 1e-6) pieces.push({ kind: "line", a, b, style });
        arcs.push(...found.arcs);
      }
      run = [run[run.length - 1]];
    };
    const flushArcs = () => {
      pieces.push(...mergeArcs(arcs));
      arcs = [];
    };
    let current = toMm(subpath.start);
    const segments: PdfSegment[] = [...subpath.segments];
    if (subpath.closed && segments.length > 0 && dist(current, toMm(segments[segments.length - 1].to)) > 1e-6) {
      segments.push({ type: "line", to: subpath.start });
    }
    for (const segment of segments) {
      const to = toMm(segment.to);
      if (segment.type === "line") {
        run.push(to);
      } else {
        flushRun();
        const c1 = toMm(segment.c1);
        const c2 = toMm(segment.c2);
        const arc = fitArc(current, c1, c2, to, style);
        if (arc) {
          arcs.push(arc);
        } else {
          // Curva libre: se dibuja como tramos rectos.
          flushArcs();
          const steps = 8;
          let previous = current;
          for (let k = 1; k <= steps; k++) {
            const point = bezierAt(current, c1, c2, to, k / steps);
            pieces.push({ kind: "line", a: previous, b: point, style });
            previous = point;
          }
        }
        run = [to];
      }
      current = to;
    }
    flushRun();
    flushArcs();
  }
  return pieces;
}

/** Rectángulo que ocupa un trazo, en mm de papel. */
function pathBox(path: PdfPath): { width: number; height: number } {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const grow = (point: Point2) => {
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
  };
  for (const subpath of path.subpaths) {
    grow(subpath.start);
    for (const segment of subpath.segments) grow(segment.to);
  }
  return { width: (maxX - minX) * MM_PER_PT, height: (maxY - minY) * MM_PER_PT };
}

/**
 * Un relleno pequeño hecho de curvas que no son arcos, o de muchos tramos, es
 * una letra (o varias) dibujada como figura, no un muro.
 */
function looksLikeGlyph(path: PdfPath, box: { width: number; height: number }): boolean {
  if (box.height > 8 || box.height < 0.3) return false;
  let freeCurves = 0;
  let segments = 0;
  for (const subpath of path.subpaths) {
    let current = subpath.start;
    for (const segment of subpath.segments) {
      segments++;
      if (segment.type === "curve" && !fitArc(toMm(current), toMm(segment.c1), toMm(segment.c2), toMm(segment.to), NO_STYLE)) freeCurves++;
      current = segment.to;
    }
  }
  return freeCurves >= 2 || (path.subpaths.length >= 2 && segments >= 12 && box.width / box.height > 1.5);
}

const NO_STYLE: Style = { layer: null, width: 0, fillOnly: true, fillLuma: 0 };

// ---------------------------------------------------------------------------
// Marco de la hoja
// ---------------------------------------------------------------------------

/** Distancia de un punto a un segmento. */
function pointSegmentDistance(p: Point2, a: Point2, b: Point2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/**
 * Quita el marco de la hoja (líneas largas pegadas al borde del papel) y el
 * cajetín, que va colgado del marco: todo lo que toca el marco, y lo que toca
 * a eso, se va con él.
 */
function withoutSheetFrame(pieces: Piece[], widthMm: number, heightMm: number): Piece[] {
  const edge = Math.min(30, 0.1 * Math.min(widthMm, heightMm));
  const removed = new Set<Piece>();
  // Candidatas: líneas casi tan largas como la hoja y cerca del borde. De
  // ellas, solo las más exteriores de cada lado (y otra pegada, si el marco es doble).
  const horizontals: Line[] = [];
  const verticals: Line[] = [];
  for (const piece of pieces) {
    if (piece.kind !== "line") continue;
    const length = dist(piece.a, piece.b);
    if (Math.abs(piece.a.y - piece.b.y) < 0.05 && length > 0.8 * widthMm && (piece.a.y < edge || piece.a.y > heightMm - edge)) horizontals.push(piece);
    if (Math.abs(piece.a.x - piece.b.x) < 0.05 && length > 0.8 * heightMm && (piece.a.x < edge || piece.a.x > widthMm - edge)) verticals.push(piece);
  }
  const outermost = (side: Line[], coordinate: (line: Line) => number, low: boolean) => {
    if (side.length === 0) return;
    const extreme = low ? Math.min(...side.map(coordinate)) : Math.max(...side.map(coordinate));
    for (const line of side) if (Math.abs(coordinate(line) - extreme) < 3) removed.add(line);
  };
  outermost(horizontals.filter((line) => line.a.y < edge), (line) => line.a.y, true);
  outermost(horizontals.filter((line) => line.a.y > heightMm - edge), (line) => line.a.y, false);
  outermost(verticals.filter((line) => line.a.x < edge), (line) => line.a.x, true);
  outermost(verticals.filter((line) => line.a.x > widthMm - edge), (line) => line.a.x, false);
  if (removed.size === 0) return pieces;
  // Lo que cuelga del marco (cajetín, cuadro de revisiones...).
  const lines = pieces.filter((piece): piece is Line => piece.kind === "line" && !removed.has(piece));
  let frontier = [...removed] as Line[];
  for (let round = 0; round < 50 && frontier.length > 0; round++) {
    const next: Line[] = [];
    for (const line of lines) {
      if (removed.has(line)) continue;
      const touches = frontier.some((other) => pointSegmentDistance(line.a, other.a, other.b) < 0.3 || pointSegmentDistance(line.b, other.a, other.b) < 0.3);
      if (touches) {
        removed.add(line);
        next.push(line);
      }
    }
    frontier = next;
  }
  return pieces.filter((piece) => !removed.has(piece));
}

// ---------------------------------------------------------------------------
// Capas
// ---------------------------------------------------------------------------

const LENGTH_OF = (piece: Piece): number =>
  piece.kind === "line" ? dist(piece.a, piece.b) : piece.kind === "circle" ? 2 * Math.PI * piece.radius : (sweepOf(piece) * Math.PI * piece.radius) / 180;

/** Grosor redondeado a 0,05 mm, como texto con coma ("0,35"). */
const widthLabel = (width: number): string => (Math.round(width * 20) / 20).toFixed(2).replace(".", ",");

/**
 * Pone nombre de capa a cada pieza. Con capas en el PDF, la suya. Sin capas,
 * una por grosor de trazo, y las más gruesas se llaman «muros».
 */
function assignLayers(pieces: Piece[], hasLayers: boolean): { layerOf: (piece: Piece) => string; wallWidths: number[] } {
  if (hasLayers) return { layerOf: (piece) => piece.style.layer ?? "PDF sin capa", wallWidths: [] };

  // Longitud dibujada con cada grosor de trazo (los rellenos van aparte).
  const byWidth = new Map<string, { width: number; length: number }>();
  let total = 0;
  for (const piece of pieces) {
    if (piece.style.fillOnly) continue;
    const key = widthLabel(piece.style.width);
    const entry = byWidth.get(key) ?? { width: Math.round(piece.style.width * 20) / 20, length: 0 };
    entry.length += LENGTH_OF(piece);
    total += LENGTH_OF(piece);
    byWidth.set(key, entry);
  }
  const classes = [...byWidth.values()].sort((a, b) => b.width - a.width);
  // Muros: el grosor más grueso que dibuja una parte apreciable del plano (y
  // los aún más gruesos que no sean anecdóticos), siempre que quede algo más
  // fino dibujado (mobiliario, cotas...). Si todo va con el mismo grosor no se
  // puede saber.
  const wallWidths: number[] = [];
  const main = classes.find((entry) => entry.length >= 0.1 * total);
  const thinner = main ? classes.filter((entry) => entry.width < main.width - 0.04).reduce((sum, entry) => sum + entry.length, 0) : 0;
  if (main && thinner >= 0.05 * total) {
    for (const entry of classes) {
      if (entry.width < main.width) break;
      if (entry.length >= 0.03 * total) wallWidths.push(entry.width);
    }
  }
  const walls = new Set(wallWidths.map(widthLabel));
  const layerOf = (piece: Piece): string => {
    if (piece.style.fillOnly) {
      // Rellenos oscuros: muros macizos (poché). Claros: suelos y tramas.
      return piece.style.fillLuma < 0.8 ? "PDF muros (relleno)" : "PDF trama (relleno claro)";
    }
    const label = widthLabel(piece.style.width);
    return walls.has(label) ? `PDF muros (trazo ${label} mm)` : `PDF trazo ${label} mm`;
  };
  return { layerOf, wallWidths };
}

// ---------------------------------------------------------------------------
// Símbolos repetidos
// ---------------------------------------------------------------------------

interface Cluster {
  pieces: Piece[];
  box: { minX: number; minY: number; maxX: number; maxY: number };
  shape: Shape;
  layer: string;
}

function boxOf(piece: Piece) {
  if (piece.kind === "line") {
    return { minX: Math.min(piece.a.x, piece.b.x), minY: Math.min(piece.a.y, piece.b.y), maxX: Math.max(piece.a.x, piece.b.x), maxY: Math.max(piece.a.y, piece.b.y) };
  }
  return { minX: piece.center.x - piece.radius, minY: piece.center.y - piece.radius, maxX: piece.center.x + piece.radius, maxY: piece.center.y + piece.radius };
}

function boxOfPieces(pieces: Piece[]): Cluster["box"] {
  const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const piece of pieces) {
    const pieceBox = boxOf(piece);
    box.minX = Math.min(box.minX, pieceBox.minX);
    box.minY = Math.min(box.minY, pieceBox.minY);
    box.maxX = Math.max(box.maxX, pieceBox.maxX);
    box.maxY = Math.max(box.maxY, pieceBox.maxY);
  }
  return box;
}

/**
 * Forma de un dibujo que no cambia al girarlo ni reflejarlo: para cada pieza,
 * su largo (o radio y barrido) y la distancia de sus extremos al centro del
 * dibujo. Dos dibujos son el mismo símbolo si sus piezas casan una a una.
 */
interface Shape {
  /** [largo, extremo más cerca del centro, extremo más lejos] */
  lines: Array<[number, number, number]>;
  /** [radio, barrido en grados, distancia del centro del arco] */
  arcs: Array<[number, number, number]>;
  /** [radio, distancia del centro] */
  circles: Array<[number, number]>;
}

function shapeOf(pieces: Piece[]): Shape {
  const center = centroid(pieces) ?? { x: 0, y: 0 };
  const shape: Shape = { lines: [], arcs: [], circles: [] };
  for (const piece of pieces) {
    if (piece.kind === "line") {
      const da = dist(piece.a, center);
      const db = dist(piece.b, center);
      shape.lines.push([dist(piece.a, piece.b), Math.min(da, db), Math.max(da, db)]);
    } else if (piece.kind === "arc") {
      shape.arcs.push([piece.radius, sweepOf(piece), dist(piece.center, center)]);
    } else {
      shape.circles.push([piece.radius, dist(piece.center, center)]);
    }
  }
  return shape;
}

/** Margen al comparar medidas de dos dibujos, en mm de papel. */
const SHAPE_TOLERANCE_MM = 0.12;

/** `true` si las dos listas casan una a una (cada medida dentro del margen). */
function sameTuples(a: number[][], b: number[][], tolerance: (index: number, value: number) => number): boolean {
  if (a.length !== b.length) return false;
  const used = new Array<boolean>(b.length).fill(false);
  for (const tuple of a) {
    let found = -1;
    for (let j = 0; j < b.length && found < 0; j++) {
      if (used[j]) continue;
      if (tuple.every((value, index) => Math.abs(value - b[j][index]) <= tolerance(index, value))) found = j;
    }
    if (found < 0) return false;
    used[found] = true;
  }
  return true;
}

function sameShape(a: Shape, b: Shape): boolean {
  const length = (_: number, value: number) => SHAPE_TOLERANCE_MM + 0.02 * value;
  return (
    sameTuples(a.lines, b.lines, length) &&
    sameTuples(a.circles, b.circles, length) &&
    sameTuples(a.arcs, b.arcs, (index, value) => (index === 1 ? 8 : length(index, value)))
  );
}

/** Medida principal de una pieza (largo o radio), para buscar las de un símbolo. */
const sizeKey = (piece: Piece): number => (piece.kind === "line" ? dist(piece.a, piece.b) : piece.radius);

/**
 * Agrupa las piezas pequeñas que se tocan en dibujos y devuelve los que se
 * repiten (mismo dibujo, aunque esté girado). Solo se buscan entre las piezas
 * que no son muros.
 */
function findSymbols(
  pieces: Piece[],
  isCandidate: (piece: Piece) => boolean,
  layerOf: (piece: Piece) => string,
  wallsKnown: boolean,
): { clusters: Cluster[]; oversized: Cluster[] } {
  // Si no se sabe qué es muro: los tramos cortos de muro son los que empalman
  // con una línea larga, o con otro tramo que ya empalma (los muros se cortan
  // en trozos en puertas y esquinas).
  const wallEnds = new Map<string, number>();
  const endKey = (point: Point2) => `${Math.round(point.x * 20)},${Math.round(point.y * 20)}`;
  const markEnds = (line: Line) => {
    for (const point of [line.a, line.b]) {
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) wallEnds.set(`${Math.round(point.x * 20) + dx},${Math.round(point.y * 20) + dy}`, 1);
      }
    }
  };
  const lines = pieces.filter((piece): piece is Line => piece.kind === "line");
  if (!wallsKnown) for (const line of lines) if (dist(line.a, line.b) > MAX_SYMBOL_MM) markEnds(line);
  const wallStub = new Set<Piece>();
  for (let round = 0; round < 20 && !wallsKnown; round++) {
    let added = 0;
    for (const line of lines) {
      if (wallStub.has(line) || dist(line.a, line.b) > MAX_SYMBOL_MM) continue;
      if (wallEnds.has(endKey(line.a)) || wallEnds.has(endKey(line.b))) {
        wallStub.add(line);
        markEnds(line);
        added++;
      }
    }
    if (added === 0) break;
  }
  const small = pieces.filter((piece) => {
    if (!isCandidate(piece) || wallStub.has(piece)) return false;
    const box = boxOf(piece);
    return box.maxX - box.minX <= MAX_SYMBOL_MM && box.maxY - box.minY <= MAX_SYMBOL_MM;
  });
  if (small.length === 0 || small.length > 60000) return { clusters: [], oversized: [] };
  // Unión de piezas que se tocan, con una rejilla para no compararlas todas.
  const parent = small.map((_, index) => index);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  const boxes = small.map(boxOf);
  const cell = 2;
  const grid = new Map<string, number[]>();
  boxes.forEach((box, index) => {
    for (let gx = Math.floor((box.minX - SYMBOL_JOIN_MM) / cell); gx <= Math.floor((box.maxX + SYMBOL_JOIN_MM) / cell); gx++) {
      for (let gy = Math.floor((box.minY - SYMBOL_JOIN_MM) / cell); gy <= Math.floor((box.maxY + SYMBOL_JOIN_MM) / cell); gy++) {
        const key = `${gx},${gy}`;
        const list = grid.get(key);
        if (list) list.push(index);
        else grid.set(key, [index]);
      }
    }
  });
  const touches = (i: number, j: number): boolean => {
    const a = boxes[i];
    const b = boxes[j];
    if (a.minX - SYMBOL_JOIN_MM > b.maxX || b.minX - SYMBOL_JOIN_MM > a.maxX || a.minY - SYMBOL_JOIN_MM > b.maxY || b.minY - SYMBOL_JOIN_MM > a.maxY) return false;
    return gap(small[i], small[j]) <= SYMBOL_JOIN_MM;
  };
  for (const list of grid.values()) {
    if (list.length > 400) continue;
    for (let x = 0; x < list.length; x++) {
      for (let y = x + 1; y < list.length; y++) {
        const a = find(list[x]);
        const b = find(list[y]);
        if (a !== b && touches(list[x], list[y])) parent[a] = b;
      }
    }
  }
  const groups = new Map<number, number[]>();
  small.forEach((_, index) => {
    const root = find(index);
    const list = groups.get(root);
    if (list) list.push(index);
    else groups.set(root, [index]);
  });
  const clusters: Cluster[] = [];
  const oversized: Cluster[] = [];
  for (const members of groups.values()) {
    const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    for (const index of members) {
      box.minX = Math.min(box.minX, boxes[index].minX);
      box.minY = Math.min(box.minY, boxes[index].minY);
      box.maxX = Math.max(box.maxX, boxes[index].maxX);
      box.maxY = Math.max(box.maxY, boxes[index].maxY);
    }
    const memberPieces = members.map((index) => small[index]);
    if (box.maxX - box.minX > MAX_SYMBOL_MM || box.maxY - box.minY > MAX_SYMBOL_MM) {
      // Varios dibujos pegados (símbolos juntos, un símbolo sobre un mueble):
      // no es un símbolo, pero puede tener alguno dentro.
      if (box.maxX - box.minX <= 4 * MAX_SYMBOL_MM && box.maxY - box.minY <= 4 * MAX_SYMBOL_MM && memberPieces.length <= 80) {
        oversized.push({ pieces: memberPieces, box, shape: shapeOf(memberPieces), layer: layerOf(memberPieces[0]) });
      }
      continue;
    }
    // Un símbolo eléctrico lleva alguna curva o es un dibujo cerrado pequeño
    // (cuadro); las letras dibujadas con trazos no.
    const hasCurve = memberPieces.some((piece) => piece.kind !== "line");
    if (!hasCurve && memberPieces.length < 3) continue;
    if (memberPieces.length > 40) continue;
    clusters.push({ pieces: memberPieces, box, shape: shapeOf(memberPieces), layer: layerOf(memberPieces[0]) });
  }
  return { clusters, oversized };
}

/** Centro de masas de los extremos y centros de las piezas. */
function centroid(pieces: Piece[]): Point2 | null {
  let x = 0;
  let y = 0;
  let n = 0;
  for (const piece of pieces) {
    if (piece.kind === "line") {
      x += piece.a.x + piece.b.x;
      y += piece.a.y + piece.b.y;
      n += 2;
    } else {
      x += piece.center.x;
      y += piece.center.y;
      n += 1;
    }
  }
  return n > 0 ? { x: x / n, y: y / n } : null;
}

/** Distancia aproximada entre dos piezas (0 si se tocan). */
function gap(a: Piece, b: Piece): number {
  const samples = (piece: Piece): Point2[] => {
    if (piece.kind === "line") {
      const out: Point2[] = [];
      const steps = Math.max(1, Math.ceil(dist(piece.a, piece.b) / 0.2));
      for (let k = 0; k <= steps; k++) out.push({ x: piece.a.x + ((piece.b.x - piece.a.x) * k) / steps, y: piece.a.y + ((piece.b.y - piece.a.y) * k) / steps });
      return out;
    }
    const from = piece.kind === "arc" ? piece.start : 0;
    const sweep = piece.kind === "arc" ? sweepOf(piece) : 360;
    const steps = Math.max(4, Math.ceil(((sweep / 180) * Math.PI * piece.radius) / 0.2));
    const out: Point2[] = [];
    for (let k = 0; k <= steps; k++) {
      const angle = ((from + (sweep * k) / steps) * Math.PI) / 180;
      out.push({ x: piece.center.x + piece.radius * Math.cos(angle), y: piece.center.y + piece.radius * Math.sin(angle) });
    }
    return out;
  };
  const pa = samples(a);
  const pb = samples(b);
  let best = Infinity;
  for (const p of pa) for (const q of pb) best = Math.min(best, dist(p, q));
  return best;
}

/** Trazo SVG de un dibujo (y hacia abajo, como en pantalla), centrado en su caja. */
function previewOf(cluster: Cluster): PdfSymbol["preview"] {
  const { box } = cluster;
  const cx = (box.minX + box.maxX) / 2;
  const cy = (box.minY + box.maxY) / 2;
  const f = (value: number) => (Math.round(value * 100) / 100).toString();
  const p = (point: Point2) => `${f(point.x - cx)} ${f(cy - point.y)}`;
  const at = (center: Point2, radius: number, deg: number): Point2 => ({
    x: center.x + radius * Math.cos((deg * Math.PI) / 180),
    y: center.y + radius * Math.sin((deg * Math.PI) / 180),
  });
  const parts: string[] = [];
  for (const piece of cluster.pieces) {
    if (piece.kind === "line") {
      parts.push(`M${p(piece.a)}L${p(piece.b)}`);
    } else if (piece.kind === "arc") {
      const sweep = sweepOf(piece);
      // En pantalla la y va hacia abajo: un arco antihorario se dibuja en sentido horario.
      parts.push(`M${p(at(piece.center, piece.radius, piece.start))}A${f(piece.radius)} ${f(piece.radius)} 0 ${sweep > 180 ? 1 : 0} 0 ${p(at(piece.center, piece.radius, piece.end))}`);
    } else {
      const r = f(piece.radius);
      parts.push(`M${p(at(piece.center, piece.radius, 0))}A${r} ${r} 0 1 0 ${p(at(piece.center, piece.radius, 180))}A${r} ${r} 0 1 0 ${p(at(piece.center, piece.radius, 0))}`);
    }
  }
  const half = Math.max(box.maxX - box.minX, box.maxY - box.minY) / 2 + 0.4;
  return { path: parts.join(""), viewBox: `${f(-half)} ${f(-half)} ${f(2 * half)} ${f(2 * half)}` };
}

/** Texto de leyenda de un grupo de símbolos iguales, o `null`. */
function findLegend(group: Cluster[], texts: TextMm[]): string | null {
  for (const cluster of group) {
    const size = Math.max(cluster.box.maxX - cluster.box.minX, cluster.box.maxY - cluster.box.minY, 1);
    const midY = (cluster.box.minY + cluster.box.maxY) / 2;
    const candidates = texts.filter(
      (text) =>
        Math.abs(text.angleDeg) < 1 &&
        text.position.x > (cluster.box.minX + cluster.box.maxX) / 2 &&
        text.position.x < cluster.box.maxX + Math.max(3 * size, 15) &&
        Math.abs(text.position.y + text.height / 2 - midY) < Math.max(size, 1.2 * text.height),
    );
    candidates.sort((a, b) => a.position.x - b.position.x);
    // Un rótulo de estancia junto a un símbolo no es su leyenda, salvo que
    // hable de la instalación («Toma de cocina 25 A»).
    const found = candidates.find(
      (text) => /[a-zA-ZÁÉÍÓÚáéíóúñÑ]{3}/.test(text.text) && (classifyRoomLabel(text.text) === null || LEGEND_WORDS.test(normalizeName(text.text))),
    );
    if (found) return found.text;
  }
  return null;
}

/**
 * Busca dentro de unas piezas que se tocan las que forman un dibujo dado:
 * todas, o quitando hasta tres que sobran (de otro dibujo pegado).
 */
function subsetWithShape(part: Piece[], size: number, shape: Shape): Piece[] | null {
  const extra = part.length - size;
  if (extra < 0 || extra > 3 || part.length > 16) return null;
  if (extra === 0) return sameShape(shapeOf(part), shape) ? part : null;
  const drop = (start: number, left: number, removed: Set<number>): Piece[] | null => {
    if (left === 0) {
      const subset = part.filter((_, index) => !removed.has(index));
      return sameShape(shapeOf(subset), shape) ? subset : null;
    }
    for (let i = start; i < part.length; i++) {
      removed.add(i);
      const found = drop(i + 1, left - 1, removed);
      removed.delete(i);
      if (found) return found;
    }
    return null;
  };
  return drop(0, extra, new Set());
}

/** Reparte unas piezas en grupos de piezas que se tocan. */
function connectedParts(pieces: Piece[]): Piece[][] {
  const parts: Piece[][] = [];
  const seen = new Set<Piece>();
  for (const start of pieces) {
    if (seen.has(start)) continue;
    const part = [start];
    seen.add(start);
    for (let i = 0; i < part.length; i++) {
      for (const other of pieces) {
        if (!seen.has(other) && gap(part[i], other) <= SYMBOL_JOIN_MM) {
          seen.add(other);
          part.push(other);
        }
      }
    }
    parts.push(part);
  }
  return parts;
}

// ---------------------------------------------------------------------------
// Textos
// ---------------------------------------------------------------------------

interface TextMm {
  text: string;
  position: Point2;
  height: number;
  width: number;
  angleDeg: number;
  layer: string | null;
}

/** Dos rótulos de estancia seguidos son de dos estancias, no uno partido. */
const bothLabels = (a: string, b: string): boolean => classifyRoomLabel(a) !== null && classifyRoomLabel(b) !== null && !/^\s*(de|del)\b/i.test(b);

/** `true` si los segmentos ab y cd se cortan. */
function segmentsCross(a: Point2, b: Point2, c: Point2, d: Point2): boolean {
  const side = (p: Point2, q: Point2, r: Point2) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
}

/**
 * Une los trozos de una misma línea de texto (el PDF los suele partir), salvo
 * que entre los dos haya una línea dibujada: son rótulos de dos estancias
 * vecinas a la misma altura.
 */
function joinTexts(texts: PdfText[], lines: Line[]): TextMm[] {
  const items: TextMm[] = texts
    .filter((text) => text.text.trim() !== "")
    .map((text) => ({
      text: text.text,
      position: toMm({ x: text.x, y: text.y }),
      height: text.height * MM_PER_PT,
      width: text.width * MM_PER_PT,
      angleDeg: text.angleDeg,
      layer: text.layer,
    }));
  const out: TextMm[] = [];
  for (const item of items) {
    const last = out[out.length - 1];
    if (last && Math.abs(last.angleDeg - item.angleDeg) < 1 && Math.abs(last.height - item.height) < 0.2 * last.height) {
      const rad = (last.angleDeg * Math.PI) / 180;
      const along = (item.position.x - last.position.x) * Math.cos(rad) + (item.position.y - last.position.y) * Math.sin(rad);
      const across = -(item.position.x - last.position.x) * Math.sin(rad) + (item.position.y - last.position.y) * Math.cos(rad);
      const gapAlong = along - last.width;
      const midHeight = { x: -Math.sin(rad) * 0.4 * last.height, y: Math.cos(rad) * 0.4 * last.height };
      const from = { x: last.position.x + Math.cos(rad) * last.width + midHeight.x, y: last.position.y + Math.sin(rad) * last.width + midHeight.y };
      const to = { x: item.position.x + midHeight.x, y: item.position.y + midHeight.y };
      const blocked = () =>
        lines.some(
          (line) =>
            Math.max(line.a.x, line.b.x) >= Math.min(from.x, to.x) &&
            Math.min(line.a.x, line.b.x) <= Math.max(from.x, to.x) &&
            Math.max(line.a.y, line.b.y) >= Math.min(from.y, to.y) &&
            Math.min(line.a.y, line.b.y) <= Math.max(from.y, to.y) &&
            segmentsCross(from, to, line.a, line.b),
        );
      if (Math.abs(across) < 0.2 * last.height && gapAlong > -0.1 * last.height && gapAlong < 1.0 * last.height && !bothLabels(last.text, item.text) && !blocked()) {
        const space = gapAlong > 0.15 * last.height && !last.text.endsWith(" ") && !item.text.startsWith(" ") ? " " : "";
        last.text = `${last.text}${space}${item.text}`;
        last.width = along + item.width;
        continue;
      }
    }
    out.push({ ...item });
  }
  for (const item of out) item.text = item.text.replace(/\s+/g, " ").trim();
  return out.filter((item) => item.text !== "");
}

/**
 * Quita las líneas cortas que caen dentro de un texto: son las letras de los
 * textos SHX de AutoCAD, que el PDF dibuja con trazos (el texto en sí llega
 * aparte, oculto o como comentario).
 */
function withoutTextStrokes(pieces: Piece[], texts: TextMm[]): Piece[] {
  if (texts.length === 0) return pieces;
  const boxes = texts.map((text) => {
    const rad = (text.angleDeg * Math.PI) / 180;
    return { origin: text.position, cos: Math.cos(rad), sin: Math.sin(rad), width: text.width, height: text.height, pad: 0.2 * text.height };
  });
  const inside = (point: Point2, box: (typeof boxes)[number]) => {
    const dx = point.x - box.origin.x;
    const dy = point.y - box.origin.y;
    const along = dx * box.cos + dy * box.sin;
    const across = -dx * box.sin + dy * box.cos;
    return along >= -box.pad && along <= box.width + box.pad && across >= -0.35 * box.height - box.pad && across <= box.height + box.pad;
  };
  // Solo si dentro del texto hay muchas líneas cortas (unas cuantas por letra):
  // un símbolo junto a un rótulo no se toca.
  const removed = new Set<Piece>();
  boxes.forEach((box, index) => {
    const letters = texts[index].text.replace(/\s/g, "").length;
    const inner = pieces.filter((piece) => {
      if (piece.kind !== "line" && piece.kind !== "arc") return false;
      const pieceBox = boxOf(piece);
      if (Math.max(pieceBox.maxX - pieceBox.minX, pieceBox.maxY - pieceBox.minY) > 1.3 * box.height) return false;
      const ends = piece.kind === "line" ? [piece.a, piece.b] : [{ x: pieceBox.minX, y: pieceBox.minY }, { x: pieceBox.maxX, y: pieceBox.maxY }];
      return ends.every((point) => inside(point, box));
    });
    if (inner.length >= Math.max(3, 1.5 * letters)) for (const piece of inner) removed.add(piece);
  });
  return removed.size === 0 ? pieces : pieces.filter((piece) => !removed.has(piece));
}

// ---------------------------------------------------------------------------
// Escala
// ---------------------------------------------------------------------------

const SCALE_PATTERN = /(?:^|[^\d.,])1\s*[:/]\s*(\d{1,3})(?![\d.,]*\d)/;

/** Escala escrita en el plano («E 1:50», «ESCALA 1/100»), o `null`. */
export function scaleFromTexts(texts: Array<{ text: string }>): { scale: number; text: string } | null {
  const votes = new Map<number, { count: number; text: string; labelled: boolean }>();
  for (const { text } of texts) {
    const match = SCALE_PATTERN.exec(text);
    if (!match) continue;
    const scale = Number(match[1]);
    if (!(PLAN_SCALES as readonly number[]).includes(scale)) continue;
    const labelled = /\b(e|esc|escala|scale)\b/.test(normalizeName(text));
    const entry = votes.get(scale) ?? { count: 0, text: text.trim(), labelled: false };
    entry.count += labelled ? 3 : 1;
    if (labelled && !entry.labelled) {
      entry.text = text.trim();
      entry.labelled = true;
    }
    votes.set(scale, entry);
  }
  let best: { scale: number; text: string } | null = null;
  let bestCount = 0;
  for (const [scale, entry] of votes) {
    if (entry.count > bestCount) {
      best = { scale, text: entry.text };
      bestCount = entry.count;
    }
  }
  return best;
}

/** Escala con la que más arcos de 90° (hojas de puerta) miden entre 60 cm y 1 m. */
function scaleFromDoors(arcs: Arc[]): number | null {
  const radii = arcs.filter((arc) => !arc.style.fillOnly && Math.abs(sweepOf(arc) - 90) < 8 && arc.radius > 1).map((arc) => arc.radius);
  if (radii.length === 0) return null;
  let best: number | null = null;
  let bestVotes = 0;
  let bestError = Infinity;
  for (const scale of PLAN_SCALES) {
    let votes = 0;
    let error = 0;
    for (const radius of radii) {
      const meters = (radius * scale) / 1000;
      if (meters >= DOOR_RADIUS_M.min && meters <= DOOR_RADIUS_M.max) {
        votes++;
        error += Math.abs(meters - DOOR_RADIUS_M.usual);
      }
    }
    if (votes === 0) continue;
    error /= votes;
    if (votes > bestVotes || (votes === bestVotes && error < bestError)) {
      best = scale;
      bestVotes = votes;
      bestError = error;
    }
  }
  return best;
}

/**
 * Lo que dicen las puertas contra la escala escrita, o `null` si no la
 * desmienten. Solo cuentan las que se ven sin duda (un cuarto de círculo con su
 * hoja, una línea del eje a una punta): un arco suelto puede ser un lavabo.
 */
function doorsAgainst(written: number, pieces: Piece[]): ScaleDispute | null {
  const lines = pieces.filter((piece): piece is Line => piece.kind === "line");
  const doors = pieces
    .filter((piece): piece is Arc => piece.kind === "arc" && !piece.style.fillOnly && piece.radius > 1 && Math.abs(sweepOf(piece) - 90) < 8)
    .slice(0, DOOR_SAMPLE)
    .filter(({ center, radius, start, end }) => {
      const near = (a: Point2, b: Point2) => dist(a, b) <= radius * 0.1;
      const tips = [start, end].map((deg) => ({ x: center.x + radius * Math.cos((deg * Math.PI) / 180), y: center.y + radius * Math.sin((deg * Math.PI) / 180) }));
      return lines.some(({ a, b }) => tips.some((tip) => (near(a, center) && near(b, tip)) || (near(b, center) && near(a, tip))));
    });
  const scale = scaleFromDoors(doors);
  if (scale === null) return null;
  const radii = doors.map((door) => door.radius).sort((a, b) => a - b);
  const doorAt = (denominator: number) => (radii[Math.floor(radii.length / 2)] * denominator) / 1000;
  const within = (value: number, range: { min: number; max: number }) => value >= range.min && value <= range.max;
  return !within(doorAt(written), POSSIBLE_DOOR_M) && within(doorAt(scale), DOOR_RADIUS_M) ? { doorM: doorAt(written), scale } : null;
}

// ---------------------------------------------------------------------------
// Conversión
// ---------------------------------------------------------------------------

/** Escala por defecto si no hay forma de deducirla. */
export const DEFAULT_PLAN_SCALE = 100;

/** Convierte una página de PDF en un plano en milímetros reales. */
export function convertPdfPage(page: PdfPage, options: ConvertOptions): PdfConversion {
  const visible = new Map(page.layers.map((layer) => [layer.name, layer.visible]));
  const hasLayers = page.paths.some((path) => path.layer !== null);

  // ----- Piezas, en mm de papel -----
  let pieces: Piece[] = [];
  const pageWidthMm = page.width * MM_PER_PT;
  const pageHeightMm = page.height * MM_PER_PT;
  for (const path of page.paths) {
    if (!path.stroke && !path.fill) continue;
    if (!path.stroke) {
      // Rellenos blancos: tapan cosas, no dibujan nada.
      if (luma(path.fillColor) > 0.97) continue;
      const box = pathBox(path);
      // Fondo de la hoja.
      if (box.width > 0.5 * pageWidthMm && box.height > 0.5 * pageHeightMm) continue;
      // Letras dibujadas como relleno (textos que el programa no guardó como texto).
      if (looksLikeGlyph(path, box)) continue;
    }
    pieces.push(...piecesOf(path, 1));
  }
  pieces = withoutSheetFrame(pieces, pageWidthMm, pageHeightMm);
  const texts = joinTexts(page.texts, pieces.filter((piece): piece is Line => piece.kind === "line"));
  pieces = withoutTextStrokes(pieces, texts);

  // ----- Escala -----
  let scale = options.scale ?? 0;
  let scaleSource: ScaleSource = "manual";
  let scaleText: string | null = null;
  let scaleDispute: ScaleDispute | null = null;
  if (!options.scale) {
    const written = scaleFromTexts(texts);
    const byDoors = scaleFromDoors(pieces.filter((piece): piece is Arc => piece.kind === "arc"));
    if (written) {
      scale = written.scale;
      scaleSource = "text";
      scaleText = written.text;
      scaleDispute = doorsAgainst(scale, pieces);
    } else if (byDoors) {
      scale = byDoors;
      scaleSource = "doors";
    } else {
      scale = DEFAULT_PLAN_SCALE;
      scaleSource = "default";
    }
  }

  // ----- Capas -----
  const { layerOf, wallWidths } = assignLayers(pieces, hasLayers);
  const isWallLike = (piece: Piece): boolean => {
    const layer = layerOf(piece);
    const role = classifyLayer(layer);
    return role === "wall" || role === "opening";
  };

  // ----- Símbolos repetidos -----
  // Con capas, los símbolos se buscan en las de instalación y las que no se
  // reconocen (no en muebles, cotas ni textos). Sin capas, en todo lo que no es muro.
  const symbolCandidate = (piece: Piece): boolean => {
    if (piece.style.fillOnly || isWallLike(piece)) return false;
    if (!hasLayers) return true;
    const role = classifyLayer(layerOf(piece));
    return role === "electrical" || role === "other";
  };
  const wallsKnown = pieces.some((piece) => classifyLayer(layerOf(piece)) === "wall");
  const { clusters, oversized } = findSymbols(pieces, symbolCandidate, layerOf, wallsKnown);
  const groups: Cluster[][] = [];
  for (const cluster of clusters) {
    const group = groups.find((candidate) => sameShape(candidate[0].shape, cluster.shape));
    if (group) group.push(cluster);
    else groups.push([cluster]);
  }
  // Leyenda de cada grupo: un texto a la derecha de uno de sus dibujos, en su misma línea.
  const legendOf = new Map<Cluster[], string>();
  for (const group of groups) {
    const legend = findLegend(group, texts);
    if (legend) legendOf.set(group, legend);
  }
  // Modelos: los dibujos que se repiten y los que tienen leyenda.
  const templates = groups.filter((group) => group.length >= 2 || legendOf.has(group)).sort((a, b) => b[0].pieces.length - a[0].pieces.length);
  // Un símbolo pegado a otra cosa (una hoja de puerta, un mueble, otro
  // símbolo) sale como un dibujo distinto. Se buscan dentro de él las piezas
  // de cada modelo y, si casan, se cuentan en ese modelo.
  const loose = [...groups.filter((group) => !templates.includes(group)).flat(), ...oversized];
  for (const cluster of loose) {
    let rest = cluster.pieces;
    for (const template of templates) {
      const model = template[0];
      const sizes = model.pieces.map(sizeKey);
      for (let attempt = 0; attempt < 6 && rest.length >= model.pieces.length; attempt++) {
        const candidates = rest.filter((piece) => sizes.some((size) => Math.abs(size - sizeKey(piece)) <= SHAPE_TOLERANCE_MM + 0.02 * size));
        let match: Piece[] | null = null;
        for (const part of connectedParts(candidates)) {
          match = subsetWithShape(part, model.pieces.length, model.shape);
          if (match) break;
        }
        if (!match) break;
        template.push({ pieces: match, box: boxOfPieces(match), shape: model.shape, layer: cluster.layer });
        rest = rest.filter((piece) => !match.includes(piece));
      }
    }
  }
  const symbolGroups = templates.sort((a, b) => b.length - a.length);
  const inSymbol = new Set<Piece>();
  const blocks: DrawBlock[] = [];
  const items: DrawItem[] = [];
  const symbols: PdfConversion["symbols"] = [];
  const k = scale; // mm de papel → mm reales
  const real = (point: Point2): Point2 => ({ x: point.x * k, y: point.y * k });
  const registry = options.registry ?? [];
  symbolGroups.forEach((group) => {
    const shape = group[0].shape;
    let known = registry.find((entry) => sameShape(entry.shape as Shape, shape));
    if (!known) {
      known = { shape, name: `Símbolo PDF ${registry.length + 1}` };
      registry.push(known);
    }
    const name = known.name;
    const legend = legendOf.get(group) ?? null;
    blocks.push({ name, base: { x: 0, y: 0 }, items: [] });
    for (const cluster of group) {
      for (const piece of cluster.pieces) inSymbol.add(piece);
      const center = { x: (cluster.box.minX + cluster.box.maxX) / 2, y: (cluster.box.minY + cluster.box.maxY) / 2 };
      // Un símbolo con leyenda es de la instalación aunque su capa no lo diga.
      const layer = legend && classifyLayer(cluster.layer) !== "electrical" ? "PDF electricidad (leyenda)" : cluster.layer;
      items.push({
        type: "insert",
        layer,
        name,
        position: real(center),
        attributes: legend ? { LEYENDA: legend } : undefined,
      });
    }
    symbols.push({ name, count: group.length, legend, preview: previewOf(group[0]) });
  });

  // ----- Dibujo -----
  const counts = { lines: 0, arcs: 0, circles: 0, texts: 0 };
  const usedLayers = new Set<string>();
  for (const piece of pieces) {
    // El dibujo de los símbolos va en una capa de simbología (no es muro ni se cuenta dos veces).
    const layer = inSymbol.has(piece) ? "PDF simbologia" : layerOf(piece);
    usedLayers.add(layer);
    if (piece.kind === "line") {
      items.push({ type: "line", layer, a: real(piece.a), b: real(piece.b) });
      counts.lines++;
    } else if (piece.kind === "arc") {
      items.push({ type: "arc", layer, center: real(piece.center), radius: piece.radius * k, startDeg: piece.start, endDeg: piece.end });
      counts.arcs++;
    } else {
      items.push({ type: "circle", layer, center: real(piece.center), radius: piece.radius * k });
      counts.circles++;
    }
  }
  for (const text of texts) {
    const layer = text.layer ?? "PDF textos";
    usedLayers.add(layer);
    items.push({ type: "text", layer, position: real(text.position), text: text.text, height: text.height * k, rotationDeg: text.angleDeg });
    counts.texts++;
  }
  for (const item of items) if (item.type === "insert") usedLayers.add(item.layer);

  const drawing: Drawing = {
    insUnits: 4,
    layers: [...usedLayers].sort().map((name) => ({ name, visible: visible.get(name) ?? true })),
    blocks,
    items,
  };
  return { drawing, scale, scaleSource, scaleText, scaleDispute, hasLayers, wallWidthsMm: wallWidths, counts, symbols };
}
