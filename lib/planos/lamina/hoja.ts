// Láminas de un plano: la planta a escala con su leyenda y su cajetín, en A4 o
// A3. Dos hojas posibles: distribución con cotas y superficies, e instalación
// con los mecanismos y, si se ha medido, el trazado de cada circuito.
//
// La hoja se arma con el mismo modelo de página que la memoria: la vista
// previa y el PDF salen del mismo sitio.

import { A4, text, type Box, type DocFile, type DocPage, type PageItem, type Rgb } from "@/lib/documentos/pagina";
import { fitText, sanitizeText, textWidth, truncateText } from "@/lib/documentos/texto";
import { formatCompact, formatNumber } from "@/lib/formato";
import { fitLogo, type BrandLogo } from "@/lib/marca/marca";
import { blockSvg, findLibraryBlock, LIBRARY_BLOCKS, type LibraryBlock } from "../bloques";
import { circuitColor } from "../colores-circuito";
import type { PlanSketch, SketchRoom } from "./boceto";
import type { Dimension } from "./cotas";
import { OUTSIDE_GAP, paintSketch, POINTS_PER_MM, rgbOf, symbolItems } from "./pintar";

const INK: Rgb = [0.055, 0.067, 0.063];
const QUIET: Rgb = [0.4, 0.43, 0.41];
const HAIR: Rgb = [0.78, 0.8, 0.78];
const PAPER: Rgb = [0.955, 0.96, 0.94];

export const PAPERS = {
  A4: { width: A4.width, height: A4.height },
  A3: { width: A4.height, height: A4.width * 2 },
} as const;
export type Paper = keyof typeof PAPERS;

/** Escalas que se ofrecen, las que hay en un escalímetro o se usan en obra. */
export const SCALES = [20, 25, 50, 75, 100, 125, 150, 200, 250, 300, 400, 500, 1000] as const;

export type SheetKind = "distribucion" | "instalacion";

export const SHEET_NAMES: Record<SheetKind, string> = {
  distribucion: "Distribución y cotas",
  instalacion: "Instalación eléctrica",
};

/** Lo que se escribe en el cajetín. */
export interface SheetInfo {
  /** Obra o emplazamiento, promotor y autor. */
  site: string;
  holder: string;
  author: string;
  /** Fecha AAAA-MM-DD. */
  date: string;
  logo?: BrandLogo | null;
}

export interface SheetSpec {
  paper: Paper;
  /** Denominador de la escala (50 = 1:50) o la mayor en la que quepa. */
  scale: number | "auto";
  kinds: ReadonlyArray<SheetKind>;
  info: SheetInfo;
  /** Si las láminas son anexo de otro documento: su título, un renglón al pie y una nota para la leyenda. */
  annex?: { title: string; footnote: string; note: string };
  /** Lo que se escribe debajo del nombre de cada estancia (su superficie, si no se dice). */
  roomText?: (room: SketchRoom, sketch: PlanSketch) => string;
}

/** Una planta con sus cotas, si las tiene. */
export interface SheetSource {
  sketch: PlanSketch;
  /** Cotas a esa escala, en puntos de hoja por metro real. Van en la distribución y en los anexos. */
  dimensions?: (ptPerMeter: number) => Dimension[];
}

// ---------------------------------------------------------------------------
// Reparto de la hoja
// ---------------------------------------------------------------------------

const MARGIN = 28;

/** Alto del cajetín: en una hoja estrecha las casillas van en dos filas. */
const NARROW_SHEET = 700;
const titleBlockHeight = (width: number): number => (width < NARROW_SHEET ? 78 : 54);

/** Aire entre el marco y lo que lleva dentro. */
export const PAD = 12;
/** Sitio debajo de la planta para la escala gráfica y encima para el título. */
const SCALE_BAR = 24;
const HEADER = 15;

interface Layout {
  width: number;
  height: number;
  plan: Box;
  legend: Box;
  /** Columnas de la leyenda. */
  columns: number;
}

/** Todo lo que queda dentro del marco, por encima del cajetín. */
/** Lo que queda dentro del marco de una hoja, quitado el cajetín. */
export const insideFrame = (width: number, height: number): Box => ({ x: MARGIN, y: MARGIN, w: width - 2 * MARGIN, h: height - 2 * MARGIN - titleBlockHeight(width) });

function layoutOf(paper: Paper, landscape: boolean): Layout {
  const size = PAPERS[paper];
  const [width, height] = landscape ? [size.height, size.width] : [size.width, size.height];
  const inner = insideFrame(width, height);
  if (landscape) {
    const side = paper === "A3" ? 214 : 176;
    return { width, height, plan: { ...inner, w: inner.w - side }, legend: { x: inner.x + inner.w - side, y: inner.y, w: side, h: inner.h }, columns: 1 };
  }
  const band = paper === "A3" ? 172 : 152;
  return { width, height, plan: { ...inner, h: inner.h - band }, legend: { x: inner.x, y: inner.y + inner.h - band, w: inner.w, h: band }, columns: paper === "A3" ? 4 : 3 };
}

/** Sitio de la planta dentro de su recuadro, ya sin el título, las cotas de fuera ni la escala gráfica. */
const roomFor = (plan: Box, dimensioned: boolean): Box => {
  const outside = dimensioned ? OUTSIDE_GAP + 9 : 0;
  const top = PAD + Math.max(HEADER, outside);
  return { x: plan.x + PAD + outside, y: plan.y + top, w: plan.w - 2 * PAD - outside, h: plan.h - top - PAD - SCALE_BAR };
};

export const pointsPerMillimeter = (scale: number): number => POINTS_PER_MM / scale;

const fits = (sketch: PlanSketch, room: Pick<Box, "w" | "h">, scale: number): boolean => sketch.width * pointsPerMillimeter(scale) <= room.w && sketch.height * pointsPerMillimeter(scale) <= room.h;

/** La mayor escala normal en la que cabe, o una a medida si es más grande que todas. */
export function largestScale(sketch: PlanSketch, room: Pick<Box, "w" | "h">): number {
  const known = SCALES.find((scale) => fits(sketch, room, scale));
  return known ?? Math.ceil(Math.max((sketch.width * POINTS_PER_MM) / room.w, (sketch.height * POINTS_PER_MM) / room.h) / 100) * 100;
}

export interface SheetFit {
  landscape: boolean;
  scale: number;
  /** `false` si con la escala elegida la planta se sale de la hoja. */
  fits: boolean;
}

/** Cómo se pone la hoja: apaisada o vertical, lo que deje la planta más grande. */
export function fitSheet(sketch: PlanSketch, paper: Paper, scale: number | "auto", dimensioned = true): SheetFit {
  const rooms = [true, false].map((landscape) => ({ landscape, room: roomFor(layoutOf(paper, landscape).plan, dimensioned) }));
  if (scale === "auto") {
    const [wide, tall] = rooms.map(({ room }) => largestScale(sketch, room));
    return tall < wide ? { landscape: false, scale: tall, fits: true } : { landscape: true, scale: wide, fits: true };
  }
  const found = rooms.find(({ room }) => fits(sketch, room, scale));
  return found ? { landscape: found.landscape, scale, fits: true } : { landscape: sketch.width >= sketch.height, scale, fits: false };
}

// ---------------------------------------------------------------------------
// Leyenda
// ---------------------------------------------------------------------------

export interface LegendRow {
  block: LibraryBlock;
  /** Circuitos a los que van los que hay de este símbolo. */
  codes: string[];
  count: number;
}

const byCode = (a: string, b: string): number => a.localeCompare(b, "es", { numeric: true });

/** Qué símbolos hay, a qué circuitos van y cuántos son, en el orden de la biblioteca. */
export function legendOf(sketch: PlanSketch): LegendRow[] {
  const codeOf = new Map(sketch.circuits.map((circuit) => [circuit.id, circuit.code]));
  const rows = new Map<string, LegendRow>();
  for (const point of sketch.points) {
    const block = findLibraryBlock(point.block);
    if (!block) continue;
    const code = "point" in block.meaning && block.meaning.point === "panel" ? "" : (codeOf.get(point.circuit) ?? point.circuit);
    const row = rows.get(block.name) ?? { block, codes: [], count: 0 };
    row.count += 1;
    if (code && !row.codes.includes(code)) row.codes.push(code);
    rows.set(block.name, row);
  }
  const order = new Map(LIBRARY_BLOCKS.map((block, index) => [block.name, index]));
  return [...rows.values()].map((row) => ({ ...row, codes: row.codes.sort(byCode) })).sort((a, b) => order.get(a.block.name)! - order.get(b.block.name)!);
}

/** Un renglón de la leyenda: lo que mide de alto y cómo se dibuja en su sitio. */
export interface LegendLine {
  height: number;
  /** Título de apartado: no se queda solo al final de una columna. */
  heading?: boolean;
  draw: (x: number, y: number, width: number, squeeze: number) => PageItem[];
}

export const heading = (title: string): LegendLine => ({
  height: 17,
  heading: true,
  draw: (x, y, width) => [text(x, y + 9, title.toUpperCase(), 6.4, { font: "bold", color: QUIET }), { kind: "line", x1: x, y1: y + 12.5, x2: x + width, y2: y + 12.5, width: 0.5, color: INK }],
});

export const gap = (height: number): LegendLine => ({ height, draw: () => [] });

const colorOfCode = (code: string): Rgb => rgbOf(circuitColor(code));

/** Los que se escriben uno a uno; con más, se dice cuántos son. */
const MAX_CODES = 4;

function symbolLine({ block, codes, count }: LegendRow): LegendLine {
  return {
    height: 15.5,
    draw: (x, y, width, squeeze) => {
      const { box } = blockSvg(block);
      const size = Math.min(46, 13 / Math.max(box.height, 0.01), 20 / Math.max(box.width, 0.01)) * Math.min(1, squeeze + 0.1);
      const middle = y + (15.5 * squeeze) / 2;
      // Centrado en su casilla: la caja del bloque está en metros y con la Y hacia abajo.
      const at = { x: x + 11 - (box.x + box.width / 2) * size, y: middle - (box.y + box.height / 2) * size };
      const base = middle + 2.5;
      const counted = String(count);
      const items: PageItem[] = [...symbolItems(block, at, -90, size, codes.length === 1 ? colorOfCode(codes[0]) : INK), text(x + width, base, counted, 7.2, { font: "bold", align: "right" })];
      // Los circuitos, cada uno en su color, de derecha a izquierda.
      let right = x + width - 17;
      for (const code of codes.length > MAX_CODES ? [`${codes.length} circuitos`] : codes.toReversed()) {
        items.push(text(right, base, code, 6.6, { font: "bold", color: codes.length > MAX_CODES ? QUIET : colorOfCode(code), align: "right" }));
        right -= textWidth(code, 6.6, "bold") + 4;
      }
      const room = right - 1 - (x + 26);
      const fitted = fitText(sanitizeText(block.title), { width: room, height: 15.5 * squeeze + 0.4 }, { size: 7.2, minSize: 5.2, multiline: true, lineHeight: 1.05 });
      fitted.lines.slice(0, 2).forEach((line, index, all) => items.push(text(x + 26, base + (index - (all.length - 1) / 2) * fitted.size * 1.05, line, fitted.size)));
      return items;
    },
  };
}

/** Lo que baja el segundo renglón del nombre de un circuito. */
const NAME_LEADING = 7.4;

function circuitLine(circuit: PlanSketch["circuits"][number], columnWidth: number): LegendLine {
  const color = rgbOf(circuitColor(circuit.code));
  const id = sanitizeText(circuit.id);
  const idWidth = Math.max(15, textWidth(id, 7.2, "bold") + 5);
  const meters = circuit.conduitM > 0 ? `${formatNumber(circuit.conduitM, 0)} m` : "";
  const room = columnWidth - 22 - idWidth - (meters ? textWidth(meters, 7, "bold") + 5 : 0);
  // En un renglón si se lee; si no, en dos, antes que recortarlo.
  const single = fitText(circuit.name, { width: room, height: 9 }, { size: 7.2, minSize: 5.7 });
  const name = single.truncated ? fitText(sanitizeText(circuit.name), { width: room, height: 2 * NAME_LEADING }, { size: 6.7, minSize: 5.7, multiline: true, lineHeight: 1.1 }) : single;
  return {
    height: 20.5 + (name.lines.length - 1) * NAME_LEADING,
    draw: (x, y, width, squeeze) => {
      const first = y + 8 * squeeze + 0.6;
      const leading = Math.max(6.4, NAME_LEADING * squeeze);
      const last = first + (name.lines.length - 1) * leading;
      const detail = `${circuit.breakerA} A · ${formatCompact(circuit.sectionMm2)} mm² · tubo Ø ${circuit.conduitMm}${circuit.points > 0 ? ` · ${circuit.points} ${circuit.points === 1 ? "punto" : "puntos"}` : ""}`;
      return [
        { kind: "line", x1: x, y1: first - 2.4, x2: x + 17, y2: first - 2.4, width: 1.6, color },
        text(x + 22, first, id, 7.2, { font: "bold", color }),
        ...name.lines.map((line, index) => text(x + 22 + idWidth, first + index * leading, line, name.size)),
        ...(meters ? [text(x + width, first, meters, 7, { font: "bold", align: "right" })] : []),
        text(x + 22, last + 8.2 * squeeze, truncateText(detail, width - 22, 6.2), 6.2, { color: QUIET }),
      ];
    },
  };
}

function areaLine(name: string, areaM2: number, bold = false): LegendLine {
  return {
    height: 13,
    draw: (x, y, width, squeeze) => {
      const base = y + 9 * squeeze;
      const amount = `${formatNumber(areaM2, 2)} m²`;
      const font = bold ? "bold" : "regular";
      const items: PageItem[] = [
        text(x, base, truncateText(sanitizeText(name), width - textWidth(amount, 7.2, font) - 6, 7.2, font), 7.2, { font }),
        text(x + width, base, amount, 7.2, { font, align: "right" }),
      ];
      return bold ? items : [...items, { kind: "line", x1: x, y1: base + 3, x2: x + width, y2: base + 3, width: 0.3, color: HAIR }];
    },
  };
}

export function noteLines(lines: ReadonlyArray<string>, width: number): LegendLine[] {
  return lines.flatMap((line) =>
    fitText(line, { width, height: 200 }, { size: 6.2, minSize: 6.2, multiline: true }).lines.map((part) => ({ height: 7.8, draw: (x: number, y: number) => [text(x, y + 6, part, 6.2, { color: QUIET })] })),
  );
}

/** Superficies: lo de dentro suma en la útil y lo de fuera va aparte. */
function areaLines(sketch: PlanSketch): LegendLine[] {
  const sum = (open: boolean): number => sketch.rooms.filter((room) => room.open === open).reduce((total, room) => total + room.areaM2, 0);
  const listed = (open: boolean): LegendLine[] => sketch.rooms.filter((room) => room.open === open).map((room) => areaLine(room.name, room.areaM2));
  const outside = listed(true);
  return [
    heading("Superficies útiles"),
    ...listed(false),
    gap(2),
    areaLine("Total útil", sum(false), true),
    ...(outside.length > 0 ? [gap(8), heading("Exteriores"), ...outside, ...(outside.length > 1 ? [gap(2), areaLine("Total exterior", sum(true), true)] : [])] : []),
  ];
}

/** Leyenda de la instalación: los mecanismos que hay y, si se ha medido, sus circuitos. */
export function installLines(sketch: PlanSketch, width: number): LegendLine[] {
  const rows = legendOf(sketch);
  const measured = sketch.circuits.length > 0;
  return [
    ...(rows.length > 0 ? [heading("Mecanismos"), ...rows.map(symbolLine), gap(8)] : []),
    ...(measured
      ? [
          heading("Circuitos y trazado"),
          ...sketch.circuits.map((circuit) => circuitLine(circuit, width)),
          gap(4),
          ...noteLines([`Metros de tubo con su margen, por el ${sketch.routeLevel === "floor" ? "suelo" : "techo"} y con las bajadas. Los que van juntos se dibujan en paralelo.`], width),
        ]
      : rows.some((row) => row.codes.length > 0)
        ? noteLines(["C1, C2…: circuito de la ITC-BT-25 al que va cada mecanismo."], width)
        : []),
  ];
}

/** Lo menos que se puede apretar la leyenda antes de pasar lo que sobra a otra hoja. */
const MIN_SQUEEZE = 0.74;

/** Reparte los renglones en columnas, apretándolos si hace falta. Devuelve los que no han cabido. */
export function setLines(lines: ReadonlyArray<LegendLine>, box: Box, columns: number): { items: PageItem[]; rest: LegendLine[] } {
  const width = (box.w - PAD * (columns + 1)) / columns;
  const flow = (squeeze: number): { items: PageItem[]; rest: LegendLine[] } => {
    const items: PageItem[] = [];
    let [column, y] = [0, box.y + PAD];
    for (let index = 0; index < lines.length; index++) {
      const line = lines[index];
      const height = line.height * (line.heading ? 1 : squeeze);
      const needed = height + (line.heading && lines[index + 1] ? lines[index + 1].height * squeeze : 0);
      if (y + needed > box.y + box.h - PAD * 0.6 && y > box.y + PAD) {
        column += 1;
        y = box.y + PAD;
        if (column >= columns) return { items, rest: lines.slice(index) };
      }
      items.push(...line.draw(box.x + PAD + column * (width + PAD), y, width, squeeze));
      y += height;
    }
    return { items, rest: [] };
  };
  let result = flow(1);
  for (let squeeze = 0.95; result.rest.length > 0 && squeeze >= MIN_SQUEEZE; squeeze -= 0.07) result = flow(squeeze);
  return result;
}

const legendWidth = ({ legend, columns }: Layout): number => (legend.w - PAD * (columns + 1)) / columns;

// ---------------------------------------------------------------------------
// Cajetín y escala gráfica
// ---------------------------------------------------------------------------

/** Fecha AAAA-MM-DD escrita como 14/12/2026. */
function dateText(iso: string): string {
  const [year, month, day] = iso.split("-");
  return year && month && day ? `${day}/${month}/${year}` : "";
}

export interface TitleBlock {
  info: SheetInfo;
  title: string;
  scale: string;
  sheet: string;
  /** De qué documento es anexo: va al pie, y quien encarga la obra es entonces el titular. */
  footnote?: string;
}

interface TitleCell {
  label: string;
  value: string;
  weight: number;
  logo?: BrandLogo | null;
}

/** Cajetín de una hoja: lo mismo y en el mismo orden que en el esquema unifilar. */
export function titleBlockItems(width: number, height: number, { info, title, scale, sheet, footnote }: TitleBlock): PageItem[] {
  const block = titleBlockHeight(width);
  const top = height - MARGIN - block;
  const holder: TitleCell = { label: footnote ? "Titular" : "Promotor", value: info.holder, weight: 2 };
  const site: TitleCell = { label: "Emplazamiento", value: info.site, weight: 2.9 };
  const author: TitleCell = { label: "Empresa instaladora", value: info.author, weight: 2.3, logo: info.logo };
  const plan: TitleCell = { label: "Plano", value: title, weight: 1.9 };
  const small: TitleCell[] = [
    { label: "Escala", value: scale, weight: 0.85 },
    { label: "Fecha", value: dateText(info.date), weight: 1.05 },
    { label: "Hoja", value: sheet, weight: 0.75 },
  ];
  const rows = width < NARROW_SHEET ? [[holder, site, author], [{ ...plan, weight: 3.6 }, ...small]] : [[holder, site, author, plan, ...small]];
  // El último renglón deja sitio debajo para la marca.
  const foot = 11;
  const rowHeight = (block - foot) / rows.length;

  const items: PageItem[] = [{ kind: "line", x1: MARGIN, y1: top, x2: width - MARGIN, y2: top, width: 1, color: INK }];
  rows.forEach((cells, rowIndex) => {
    const y = top + rowIndex * rowHeight;
    const bottom = rowIndex === rows.length - 1 ? height - MARGIN : y + rowHeight;
    if (rowIndex > 0) items.push({ kind: "line", x1: MARGIN, y1: y, x2: width - MARGIN, y2: y, width: 0.6, color: INK });
    const total = cells.reduce((sum, cell) => sum + cell.weight, 0);
    let x = MARGIN;
    cells.forEach((cell, index) => {
      const cellWidth = ((width - 2 * MARGIN) * cell.weight) / total;
      if (index > 0) items.push({ kind: "line", x1: x, y1: y, x2: x, y2: bottom, width: 0.6, color: INK });
      const logo = cell.logo ? fitLogo(cell.logo, Math.min(46, cellWidth * 0.4), bottom - y - 12) : null;
      if (logo && cell.logo) items.push({ kind: "image", x: x + cellWidth - 5 - logo.width, y: y + (bottom - y - logo.height) / 2, w: logo.width, h: logo.height, src: cell.logo.src });
      items.push(text(x + 5, y + 10, truncateText(cell.label.toUpperCase(), cellWidth - 8, 6), 6, { color: QUIET }));
      const fitted = fitText(cell.value.trim() || "—", { width: cellWidth - 9 - (logo ? logo.width + 6 : 0), height: rowHeight - 13 }, { size: 9, minSize: 5.6, multiline: true, font: "bold", lineHeight: 1.15 });
      // Con tres renglones se empieza un poco más arriba, para que el último no toque el pie.
      const first = fitted.lines.length > 2 ? 12.5 + fitted.size : 21.5;
      fitted.lines.forEach((line, lineIndex) => items.push(text(x + 5, y + first + lineIndex * fitted.size * 1.15, line, fitted.size, { font: "bold" })));
      x += cellWidth;
    });
  });
  // Al pie de la última fila, de qué documento es anexo y la marca: juntas si caben en la primera casilla.
  const last = rows[rows.length - 1];
  const firstWidth = ((width - 2 * MARGIN) * last[0].weight) / last.reduce((sum, cell) => sum + cell.weight, 0);
  const base = height - MARGIN - 4.5;
  const whole = footnote ? `${footnote} · hecho con InstalaCalc` : "Hecho con InstalaCalc · instalacalc.es";
  if (footnote && textWidth(whole, 6) > firstWidth - 8) {
    items.push(text(MARGIN + 5, base, footnote, 6, { color: QUIET }), text(MARGIN + firstWidth + 5, base, "Hecho con InstalaCalc", 6, { color: QUIET, unbranded: "" }));
  } else {
    items.push(text(MARGIN + 5, base, whole, 6, { color: QUIET, unbranded: footnote ?? "" }));
  }
  return items;
}

/** Regla dibujada: aunque se imprima ajustada a otra hoja, dice lo que mide un metro. */
export function scaleBar(x: number, y: number, k: number): PageItem[] {
  const steps = [0.5, 1, 2, 5, 10, 20];
  const unit = steps.find((step) => step * 1000 * k >= 24) ?? 50;
  const width = unit * 1000 * k;
  const items: PageItem[] = [];
  for (let part = 0; part < 4; part++) {
    items.push({ kind: "rect", x: x + part * width, y, w: width, h: 3, fill: part % 2 === 0 ? INK : [1, 1, 1], stroke: INK, width: 0.4 });
  }
  for (let part = 0; part <= 4; part++) items.push(text(x + part * width, y + 10.5, part === 4 ? `${formatCompact(part * unit)} m` : formatCompact(part * unit), 6, { align: "center", color: QUIET }));
  return items;
}

// ---------------------------------------------------------------------------
// Láminas
// ---------------------------------------------------------------------------

/** Puntos de hoja por metro del dibujo de los símbolos a una escala: algo más grandes que a escala, sin pasarse. */
export const symbolSizeAt = (scale: number): number => Math.min(48, Math.max(27, pointsPerMillimeter(scale) * 1000 * 1.05));

function frameItems({ width, height, plan, legend }: Layout): PageItem[] {
  const beside = legend.y === plan.y;
  return [
    { kind: "rect", x: legend.x, y: legend.y, w: legend.w, h: legend.h, fill: PAPER },
    { kind: "rect", x: MARGIN, y: MARGIN, w: width - 2 * MARGIN, h: height - 2 * MARGIN, stroke: INK, width: 1 },
    beside
      ? { kind: "line", x1: legend.x, y1: legend.y, x2: legend.x, y2: legend.y + legend.h, width: 0.6, color: INK }
      : { kind: "line", x1: legend.x, y1: legend.y, x2: legend.x + legend.w, y2: legend.y, width: 0.6, color: INK },
  ];
}

const sheetTitle = (kind: SheetKind, sketch: PlanSketch): string => {
  const telecom = kind === "instalacion" && sketch.points.some((point) => point.block.startsWith("IC_TEL_"));
  const name = telecom ? "Instalación eléctrica y de telecomunicaciones" : SHEET_NAMES[kind];
  return sketch.floor ? `${name}. ${sketch.floor}` : name;
};

/** Reparto con la leyenda de debajo más alta, si le hace falta y a la planta le sobra sitio. */
function grownLegend(layout: Layout, lines: LegendLine[], spare: number): Layout {
  if (layout.legend.y === layout.plan.y || spare <= 0) return layout;
  for (let extra = 0; extra <= spare; extra += 12) {
    const legend = { ...layout.legend, y: layout.legend.y - extra, h: layout.legend.h + extra };
    if (setLines(lines, legend, layout.columns).rest.length === 0) return { ...layout, plan: { ...layout.plan, h: layout.plan.h - extra }, legend };
  }
  return layout;
}

/** `true` si esa hoja lleva las cotas de fuera, que necesitan su sitio. */
const isDimensioned = (source: SheetSource, kind: SheetKind, spec: SheetSpec): boolean => source.dimensions !== undefined && (kind === "distribucion" || spec.annex !== undefined);

/** Tamaño de los rótulos de las estancias a una escala. */
export const labelSizeAt = (scale: number): number => (scale <= 60 ? 7.6 : scale <= 110 ? 6.8 : 5.8);

/** Hoja con una planta. Devuelve también los renglones de la leyenda que no han cabido. */
function planSheet(source: SheetSource, kind: SheetKind, spec: SheetSpec, base: Layout, scale: number, title: string): { items: PageItem[]; rest: LegendLine[] } {
  const { sketch } = source;
  const k = pointsPerMillimeter(scale);
  const dimensions = isDimensioned(source, kind, spec) ? source.dimensions?.(k * 1000) : undefined;
  const note = spec.annex?.note.trim() ? [gap(6), heading("Observaciones"), ...noteLines([spec.annex.note], legendWidth(base))] : [];
  const lines = [...(kind === "distribucion" ? areaLines(sketch) : installLines(sketch, legendWidth(base))), ...note];
  const layout = grownLegend(base, lines, roomFor(base.plan, dimensions !== undefined).h - sketch.height * k);
  const room = roomFor(layout.plan, dimensions !== undefined);
  const frame = { x: room.x + (room.w - sketch.width * k) / 2, y: room.y + (room.h - sketch.height * k) / 2, k };
  const legend = setLines(lines, layout.legend, layout.columns);
  const bar = { x: layout.plan.x + PAD, y: layout.plan.y + layout.plan.h - PAD - 10 };
  return {
    items: [
      ...frameItems(layout),
      ...paintSketch(sketch, frame, { look: kind, symbols: kind === "instalacion", symbolSize: symbolSizeAt(scale), dimensions, textSize: labelSizeAt(scale), roomText: spec.roomText && ((item) => spec.roomText!(item, sketch)) }),
      ...legend.items,
      ...scaleBar(bar.x, bar.y, k),
      text(layout.plan.x + layout.plan.w - PAD, bar.y + 10.5, kind === "distribucion" ? "Medidas interiores en metros" : "Símbolos sin escala. Situación orientativa, a replantear en obra", 6, { align: "right", color: QUIET }),
      text(layout.plan.x + PAD, layout.plan.y + PAD + 3, title, 8.5, { font: "bold" }),
    ],
    rest: legend.rest,
  };
}

/** Láminas de una o varias plantas, en el orden en que se piden. Las de una misma planta van a la misma escala y con la hoja igual puesta. */
export function buildPlanSheets(sources: ReadonlyArray<SheetSource>, spec: SheetSpec): DocFile {
  const drafts: Array<{ label: string; title: string; scale: string; width: number; height: number; items: PageItem[] }> = [];
  for (const kind of spec.kinds) {
    for (const source of sources) {
      const { landscape, scale } = fitSheet(source.sketch, spec.paper, spec.scale, spec.kinds.some((item) => isDimensioned(source, item, spec)));
      const layout = layoutOf(spec.paper, landscape);
      const title = spec.annex ? [spec.annex.title, source.sketch.floor].filter(Boolean).join(". ") : sheetTitle(kind, source.sketch);
      const { items, rest } = planSheet(source, kind, spec, layout, scale, title);
      const size = { width: layout.width, height: layout.height };
      drafts.push({ label: title, title, scale: `1:${scale}`, ...size, items });
      // Lo que no cabe en la leyenda sigue en otra hoja, a todo lo ancho.
      const whole = insideFrame(layout.width, layout.height);
      for (let pending = rest; pending.length > 0; ) {
        const next = setLines(pending[0].heading ? pending : [heading("Leyenda (sigue)"), ...pending], whole, landscape ? 4 : 3);
        if (next.rest.length >= pending.length) break;
        drafts.push({ label: `${title}, leyenda`, title: `${title}. Leyenda`, scale: "—", ...size, items: [{ kind: "rect", x: MARGIN, y: MARGIN, w: whole.w, h: layout.height - 2 * MARGIN, stroke: INK, width: 1 }, ...next.items] });
        pending = next.rest;
      }
    }
  }
  const pages: DocPage[] = drafts.map(({ label, title, scale, width, height, items }, index) => ({
    label: `${label}, hoja ${index + 1} de ${drafts.length}`,
    width,
    height,
    items: [...items, ...titleBlockItems(width, height, { info: spec.info, title, scale: scale === "—" ? scale : `${scale} (${spec.paper})`, sheet: `${index + 1} de ${drafts.length}`, footnote: spec.annex?.footnote })],
  }));
  return { title: spec.annex?.title ?? "Plano de la instalación", fileName: "plano", pages };
}
