// Cómo se ven las cotas sobre el modelo: la línea con sus dos puntas, los
// catetos si va inclinada y su medida en una etiqueta.
//
// Primero se calcula qué hay que dibujar y dónde (`layoutMeasures`), y luego se
// pinta: en la página, con SVG y texto; en la imagen que se guarda, en un
// lienzo. Las dos salen iguales porque parten de lo mismo.

import { formatNumber } from "@/lib/formato";
import { isSlanted, measureOf, type Measure, type MeasurePoint, type Vec3 } from "./medir";

interface Pixel {
  x: number;
  y: number;
}

export interface MeasureView {
  width: number;
  height: number;
  /** Punto de una planta en píxeles, o `null` si queda detrás de la cámara. */
  point: (point: Vec3, floorIndex: number) => Pixel | null;
  /** Tramo en píxeles, ya recortado por delante de la cámara, o `null` si no se ve. */
  segment: (a: Vec3, b: Vec3, floorA: number, floorB: number) => [Pixel, Pixel] | null;
}

export interface MeasureState {
  measures: readonly Measure[];
  /** Primer punto de la cota que se está poniendo. */
  pending: MeasurePoint | null;
  /** Dónde se pegaría el cursor ahora. */
  preview: MeasurePoint | null;
}

export interface MeasureLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** Cateto (a trazos) o la cota. */
  leg: boolean;
}

export interface MeasureMark {
  x: number;
  y: number;
  /** Punta puesta o la que se pondría. */
  ghost: boolean;
  /** Esquina o mecanismo (cuadrado) o un sitio cualquiera (redondo). */
  exact: boolean;
}

export interface MeasureLabel {
  text: string;
  x: number;
  y: number;
  leg: boolean;
  width: number;
  height: number;
}

export interface MeasureDrawing {
  lines: MeasureLine[];
  marks: MeasureMark[];
  labels: MeasureLabel[];
}

/** Lo que ocupa una etiqueta: la letra es de ancho fijo, así que se sabe sin medirla. */
const LABEL = { charPx: 8.15, padPx: 16, heightPx: 24 } as const;
const LEG_LABEL = { charPx: 7, padPx: 10, heightPx: 19 } as const;
/** Un tramo más corto que su etiqueta la lleva al lado, a esta distancia. */
const BESIDE_PX = 20;
const EDGE_PX = 6;

export const metersText = (value: number): string => `${formatNumber(value, 2)} m`;

/** Parte de un tramo que cae dentro de la vista (0–1 a lo largo), o `null` si pasa por fuera. */
function visibleSpan(a: Pixel, b: Pixel, width: number, height: number): [number, number] | null {
  let from = 0;
  let to = 1;
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  for (const [p, q] of [
    [-dx, a.x],
    [dx, width - a.x],
    [-dy, a.y],
    [dy, height - a.y],
  ]) {
    if (Math.abs(p) < 1e-9) {
      if (q < 0) return null;
      continue;
    }
    const t = q / p;
    if (p < 0) from = Math.max(from, t);
    else to = Math.min(to, t);
  }
  return from < to ? [from, to] : null;
}

const overlaps = (a: MeasureLabel, b: MeasureLabel): boolean => Math.abs(a.x - b.x) * 2 < a.width + b.width + 4 && Math.abs(a.y - b.y) * 2 < a.height + b.height + 4;

/** Qué se dibuja y dónde. Los catetos, solo en la última cota (o en la que se está poniendo). */
export function layoutMeasures(view: MeasureView, state: MeasureState): MeasureDrawing {
  const drawing: MeasureDrawing = { lines: [], marks: [], labels: [] };
  const live = state.pending && state.preview ? { a: state.pending, b: state.preview } : null;
  const all = live ? [...state.measures, live] : [...state.measures];

  const label = (text: string, a: Pixel, b: Pixel, leg: boolean): boolean => {
    const span = visibleSpan(a, b, view.width, view.height);
    if (!span) return false;
    const [p, q] = span.map((t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }));
    const metrics = leg ? LEG_LABEL : LABEL;
    const box: MeasureLabel = { text, x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, leg, width: Math.round(text.length * metrics.charPx + metrics.padPx), height: metrics.heightPx };
    const length = Math.hypot(q.x - p.x, q.y - p.y);
    const [ux, uy] = length > 1e-6 ? [(q.x - p.x) / length, (q.y - p.y) / length] : [1, 0];
    // Lo que tapa la etiqueta de su propia línea.
    const covered = Math.min(box.width / Math.max(1e-6, Math.abs(ux)), box.height / Math.max(1e-6, Math.abs(uy)));
    if (length < covered + 16) {
      if (leg) return false;
      // Al lado: hacia arriba o hacia la derecha.
      const [nx, ny] = uy === 0 || Math.abs(ux) > Math.abs(uy) ? [0, -1] : [1, 0];
      box.x += nx * (box.width / 2 + BESIDE_PX - 8);
      box.y += ny * BESIDE_PX;
    }
    box.x = Math.min(view.width - box.width / 2 - EDGE_PX, Math.max(box.width / 2 + EDGE_PX, box.x));
    box.y = Math.min(view.height - box.height / 2 - EDGE_PX, Math.max(box.height / 2 + EDGE_PX, box.y));
    if (leg && drawing.labels.some((other) => overlaps(other, box))) return false;
    drawing.labels.push(box);
    return true;
  };

  all.forEach((measure, index) => {
    const { a, b } = measure;
    const line = view.segment(a, b, a.floorIndex, b.floorIndex);
    const { straight, horizontal, vertical } = measureOf(measure);
    if (line) {
      drawing.lines.push({ x1: line[0].x, y1: line[0].y, x2: line[1].x, y2: line[1].y, leg: false });
      label(metersText(straight), line[0], line[1], false);
    }
    if (index === all.length - 1 && isSlanted(measure)) {
      // Los dos catetos: en horizontal a la altura del punto más bajo y en vertical hasta el más alto.
      const [low, high] = a.y <= b.y ? [a, b] : [b, a];
      const elbow = { x: high.x, y: low.y, z: high.z };
      for (const [from, to, floorTo, value] of [
        [low, elbow, low.floorIndex, horizontal],
        [elbow, high, high.floorIndex, vertical],
      ] as const) {
        const leg = view.segment(from, to, low.floorIndex, floorTo);
        if (!leg) continue;
        drawing.lines.push({ x1: leg[0].x, y1: leg[0].y, x2: leg[1].x, y2: leg[1].y, leg: true });
        label(metersText(value), leg[0], leg[1], true);
      }
    }
  });

  const exact = (point: MeasurePoint) => point.kind === "corner" || point.kind === "mechanism" || point.kind === "aligned";
  const mark = (point: MeasurePoint, ghost: boolean) => {
    const at = view.point(point, point.floorIndex);
    if (at) drawing.marks.push({ ...at, ghost, exact: exact(point) });
  };
  for (const { a, b } of state.measures) {
    mark(a, false);
    mark(b, false);
  }
  if (state.pending) mark(state.pending, false);
  if (state.preview) mark(state.preview, true);
  return drawing;
}

const SVG_NS = "http://www.w3.org/2000/svg";

/** Cotas en la página: líneas y puntas en SVG y etiquetas de texto. No se pueden tocar. */
export class MeasureLayer {
  readonly element: HTMLDivElement;
  private svg: SVGSVGElement;
  private halos: SVGPathElement[] = [];
  private strokes: SVGPathElement[] = [];
  private marks: SVGRectElement[] = [];
  private labels: HTMLDivElement[] = [];

  constructor() {
    this.element = document.createElement("div");
    this.element.className = "pointer-events-none absolute inset-0 z-[1] overflow-hidden";
    this.element.setAttribute("aria-hidden", "true");
    this.svg = document.createElementNS(SVG_NS, "svg");
    this.svg.setAttribute("class", "absolute inset-0 h-full w-full");
    this.element.appendChild(this.svg);
  }

  private grow<T extends Element>(list: T[], count: number, make: () => T) {
    while (list.length < count) list.push(make());
    list.forEach((item, i) => {
      const hidden = i >= count ? "none" : "";
      const { style } = item as unknown as HTMLElement;
      if (style.display !== hidden) style.display = hidden;
    });
  }

  draw({ lines, marks, labels }: MeasureDrawing) {
    const stroke = (className: string) => () => {
      const path = document.createElementNS(SVG_NS, "path");
      path.setAttribute("class", className);
      path.setAttribute("stroke-linecap", "round");
      // Los bordes debajo de todas las líneas.
      if (className.includes("ink")) this.svg.prepend(path);
      else this.svg.insertBefore(path, this.marks[0] ?? null);
      return path;
    };
    this.grow(this.halos, lines.length, stroke("measure-ink"));
    this.grow(this.strokes, lines.length, stroke("measure-line"));
    lines.forEach((line, i) => {
      const d = `M${line.x1.toFixed(1)} ${line.y1.toFixed(1)}L${line.x2.toFixed(1)} ${line.y2.toFixed(1)}`;
      for (const [path, wide] of [
        [this.halos[i], true],
        [this.strokes[i], false],
      ] as const) {
        path.setAttribute("d", d);
        path.setAttribute("stroke", wide ? MEASURE_COLORS.ink : line.leg ? MEASURE_COLORS.leg : MEASURE_COLORS.accent);
        path.setAttribute("stroke-width", String(wide ? (line.leg ? LINE_PX.legHalo : LINE_PX.halo) : line.leg ? LINE_PX.leg : LINE_PX.main));
        path.setAttribute("stroke-dasharray", line.leg && !wide ? LINE_PX.dash.join(" ") : "none");
        path.setAttribute("stroke-opacity", wide && line.leg ? "0.55" : "1");
      }
    });
    this.grow(this.marks, marks.length, () => {
      const rect = document.createElementNS(SVG_NS, "rect");
      rect.setAttribute("stroke", MEASURE_COLORS.ink);
      this.svg.appendChild(rect);
      return rect;
    });
    marks.forEach((mark, i) => {
      const rect = this.marks[i];
      const half = mark.ghost ? MARK_PX.ghost : MARK_PX.set;
      rect.setAttribute("x", (mark.x - half).toFixed(1));
      rect.setAttribute("y", (mark.y - half).toFixed(1));
      rect.setAttribute("width", String(half * 2));
      rect.setAttribute("height", String(half * 2));
      rect.setAttribute("rx", String(mark.exact ? 1.5 : half));
      rect.setAttribute("fill", mark.ghost ? "none" : MEASURE_COLORS.accent);
      rect.setAttribute("stroke-width", mark.ghost ? "2.5" : "2");
    });
    this.grow(this.labels, labels.length, () => {
      const element = document.createElement("div");
      element.className = "absolute top-0 left-0 grid place-items-center font-mono whitespace-nowrap";
      this.element.appendChild(element);
      return element;
    });
    labels.forEach((label, i) => {
      const element = this.labels[i];
      if (element.textContent !== label.text) element.textContent = label.text;
      element.style.cssText = `width:${label.width}px;height:${label.height}px;transform:translate(${Math.round(label.x - label.width / 2)}px,${Math.round(label.y - label.height / 2)}px);border-radius:6px;font-size:${label.leg ? 11.5 : 13.5}px;font-weight:${label.leg ? 500 : 700};background:${label.leg ? MEASURE_COLORS.legLabel : MEASURE_COLORS.accent};color:${label.leg ? MEASURE_COLORS.legText : MEASURE_COLORS.ink};box-shadow:0 0 0 1.5px ${MEASURE_COLORS.ink}`;
    });
  }
}

/** Colores de las cotas (los mismos de día, de noche y en la imagen): flúor con canto de tinta. */
export const MEASURE_COLORS = { accent: "#d7f53b", ink: "#0e1110", leg: "#f4f5f0", legLabel: "#0e1110", legText: "#f4f5f0" } as const;
export const LINE_PX = { main: 2.5, halo: 6, leg: 1.75, legHalo: 4, dash: [5, 4] } as const;
export const MARK_PX = { set: 5, ghost: 7 } as const;

/** Las mismas cotas en un lienzo (para la imagen). El contexto ya viene a la escala de la imagen. */
export function paintMeasures(context: CanvasRenderingContext2D, drawing: MeasureDrawing, mono: string) {
  context.save();
  context.lineCap = "round";
  for (const wide of [true, false]) {
    for (const line of drawing.lines) {
      context.beginPath();
      context.moveTo(line.x1, line.y1);
      context.lineTo(line.x2, line.y2);
      context.globalAlpha = wide && line.leg ? 0.55 : 1;
      context.strokeStyle = wide ? MEASURE_COLORS.ink : line.leg ? MEASURE_COLORS.leg : MEASURE_COLORS.accent;
      context.lineWidth = wide ? (line.leg ? LINE_PX.legHalo : LINE_PX.halo) : line.leg ? LINE_PX.leg : LINE_PX.main;
      context.setLineDash(line.leg && !wide ? [...LINE_PX.dash] : []);
      context.stroke();
    }
  }
  context.globalAlpha = 1;
  context.setLineDash([]);
  for (const mark of drawing.marks) {
    if (mark.ghost) continue;
    const half = MARK_PX.set;
    context.beginPath();
    context.roundRect(mark.x - half, mark.y - half, half * 2, half * 2, mark.exact ? 1.5 : half);
    context.fillStyle = MEASURE_COLORS.accent;
    context.fill();
    context.strokeStyle = MEASURE_COLORS.ink;
    context.lineWidth = 2;
    context.stroke();
  }
  context.textAlign = "center";
  context.textBaseline = "middle";
  for (const label of drawing.labels) {
    context.beginPath();
    context.roundRect(label.x - label.width / 2, label.y - label.height / 2, label.width, label.height, 6);
    context.fillStyle = label.leg ? MEASURE_COLORS.legLabel : MEASURE_COLORS.accent;
    context.fill();
    context.strokeStyle = MEASURE_COLORS.ink;
    context.lineWidth = 1.5;
    context.stroke();
    context.fillStyle = label.leg ? MEASURE_COLORS.legText : MEASURE_COLORS.ink;
    context.font = `${label.leg ? 500 : 700} ${label.leg ? 11.5 : 13.5}px ${mono}`;
    context.fillText(label.text, label.x, label.y + 0.5);
  }
  context.restore();
}
