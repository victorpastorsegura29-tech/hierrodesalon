// Croquis del trazado de la memoria (REBT, art. 19, e ITC-BT-04): la planta con
// sus mecanismos y el recorrido de cada circuito. Va dentro del recuadro del
// impreso oficial, si lo tiene, y en hoja aparte con su cajetín.
//
// El dibujo sale del plano hecho o medido en /planos y viaja con el expediente.
// Sin él no se inventa nada: el recuadro se queda para dibujarlo a mano.

import { formatNumber } from "@/lib/formato";
import { findLibraryBlock } from "@/lib/planos/bloques";
import type { PlanSketch, SketchRoom, Spot } from "@/lib/planos/lamina/boceto";
import { spotsOf } from "@/lib/planos/lamina/boceto";
import { buildPlanSheets, insideFrame, installLines, labelSizeAt, largestScale, noteLines, PAD, pointsPerMillimeter, scaleBar, setLines, symbolSizeAt, titleBlockItems, type LegendLine, type SheetInfo } from "@/lib/planos/lamina/hoja";
import { overallDimensions, roomSize } from "@/lib/planos/lamina/medidas";
import { areaText, OUTSIDE_GAP, paintSketch } from "@/lib/planos/lamina/pintar";
import { insidePolygon } from "@/lib/planos/dibujo/geometria";
import { A4, GREY, LIGHT, text, type Box, type DocFile, type FormField, type PageItem, type Rgb } from "../pagina";
import { fitText, sanitizeText, textWidth, truncateText, wrapText } from "../texto";
import type { Dossier } from "../tipos";
import { MEMORY_ANNEX, siteLine, type SheetOptions } from "./hojas";

const DARK: Rgb = [0.055, 0.067, 0.063];

/** Bloque del cuadro general en la biblioteca. */
const BOARD_BLOCK = "IC_ELEC_CUADRO_GENERAL";
/** Cómo empiezan los de telecomunicaciones. */
const TELECOM_BLOCKS = "IC_TEL_";

// ---------------------------------------------------------------------------
// Datos
// ---------------------------------------------------------------------------

const codeOf = (circuit: Dossier["circuits"][number]): string => circuit.code.trim();

/**
 * Los bocetos del expediente con los datos de la memoria: si se ha cambiado la
 * sección o el automático de un circuito, el croquis dice lo mismo que el
 * esquema unifilar. Las tomas de telecomunicaciones no son de esta memoria.
 */
export function dossierSketches(dossier: Dossier): PlanSketch[] {
  const own = new Map(dossier.circuits.map((circuit) => [codeOf(circuit), circuit]));
  return dossier.sketches.map((sketch) => ({
    ...sketch,
    points: sketch.points.filter((point) => !point.block.startsWith(TELECOM_BLOCKS)),
    circuits: sketch.circuits.map((circuit) => {
      const found = own.get(circuit.id);
      if (!found) return circuit;
      return {
        ...circuit,
        name: found.name.trim() || circuit.name,
        breakerA: found.protectionA ?? circuit.breakerA,
        sectionMm2: found.sectionMm2 ?? circuit.sectionMm2,
        conduitMm: found.conduitMm ?? circuit.conduitMm,
      };
    }),
  }));
}

/** Circuitos que están en la memoria y no en el croquis, y al revés: se avisa, porque los dos papeles van juntos. */
export function sketchDifferences(dossier: Dossier): { missing: string[]; extra: string[] } {
  if (dossier.sketches.length === 0) return { missing: [], extra: [] };
  const drawn = new Set(dossier.sketches.flatMap((sketch) => sketch.circuits.map((circuit) => circuit.id)));
  const own = new Set(dossier.circuits.map(codeOf).filter(Boolean));
  return { missing: [...own].filter((code) => !drawn.has(code)), extra: [...drawn].filter((code) => !own.has(code)) };
}

/** Debajo del nombre de cada estancia, lo que mide de pared a pared; si no es rectangular, su superficie. */
function measuredText(sketch: PlanSketch, room: SketchRoom): string {
  const size = roomSize(sketch, room);
  return size ? `${formatNumber(size[0] / 1000, 2)} × ${formatNumber(size[1] / 1000, 2)} m` : areaText(room.areaM2);
}

/** Todas las plantas en una, solo para la leyenda: cada circuito, una vez. */
function mergedForLegend(sketches: ReadonlyArray<PlanSketch>): PlanSketch {
  const circuits = new Map(sketches.flatMap((sketch) => sketch.circuits).map((circuit) => [circuit.id, circuit]));
  return { ...sketches[0], points: sketches.flatMap((sketch) => sketch.points), circuits: [...circuits.values()] };
}

// ---------------------------------------------------------------------------
// En el recuadro de un impreso
// ---------------------------------------------------------------------------

/** Aire alrededor de cada planta: los símbolos y los tubos asoman un poco de los muros. */
const AIR = 9;
/** Sitio de la escala gráfica, debajo de las plantas. */
const SCALE_BAR = 20;
/** Sitio del nombre de cada planta, si hay varias. */
const FLOOR_NAME = 11;
/** Más pequeño que esto, los símbolos se amontonan: hace falta además la hoja aparte. */
const SMALLEST_SCALE = 150;

interface Arrangement {
  scale: number;
  cells: Box[];
}

const outsideOf = (sketch: PlanSketch): number => (overallDimensions(sketch).length > 0 ? OUTSIDE_GAP + 4 : 0);

/** Sitio que le queda a una planta en su casilla, ya sin su nombre, sus cotas de fuera ni el aire. */
function insideCell(cell: Box, sketch: PlanSketch): Box {
  const out = outsideOf(sketch);
  const name = sketch.floor ? FLOOR_NAME : 0;
  return { x: cell.x + AIR + out, y: cell.y + AIR + out + name, w: cell.w - 2 * AIR - out, h: cell.h - 2 * AIR - out - name };
}

/** Reparte las plantas en filas y columnas, todas a la misma escala: la mayor posible. */
function arrange(sketches: ReadonlyArray<PlanSketch>, area: Box): Arrangement {
  let best: Arrangement | null = null;
  for (let columns = 1; columns <= sketches.length; columns++) {
    const rows = Math.ceil(sketches.length / columns);
    const [w, h] = [area.w / columns, area.h / rows];
    const cells = sketches.map((_, index) => ({ x: area.x + (index % columns) * w, y: area.y + Math.floor(index / columns) * h, w, h }));
    const scale = Math.max(
      ...sketches.map((sketch, index) => {
        const room = insideCell(cells[index], sketch);
        return room.w > 0 && room.h > 0 ? largestScale(sketch, room) : Infinity;
      }),
    );
    if (!best || scale < best.scale) best = { scale, cells };
  }
  return best!;
}

interface LegendPlace {
  area: Box;
  legend: Box;
  columns: number;
  /** `false` si no caben todos los renglones. */
  whole: boolean;
}

/** Ancho cómodo de una columna de la leyenda, y lo más alta que puede ser debajo de las plantas. */
const LEGEND_COLUMN = 156;
const LEGEND_SHARE = 0.46;

/** Sitios posibles de la leyenda: debajo de las plantas o a su derecha. */
function legendPlaces(box: Box, linesFor: (width: number) => LegendLine[]): LegendPlace[] {
  const columns = Math.max(2, Math.min(4, Math.floor(box.w / LEGEND_COLUMN)));
  const width = (box.w - PAD * (columns + 1)) / columns;
  const lines = linesFor(width);
  const natural = lines.reduce((sum, line) => sum + line.height, 0) / columns + PAD * 2;
  const most = box.h * LEGEND_SHARE;
  let height = Math.min(most, natural * 0.86);
  const wholeAt = (h: number): boolean => setLines(lines, { x: 0, y: 0, w: box.w, h }, columns).rest.length === 0;
  while (height < most && !wholeAt(height)) height = Math.min(most, height + 5);
  const below: LegendPlace = {
    area: { ...box, h: box.h - height },
    legend: { x: box.x, y: box.y + box.h - height, w: box.w, h: height },
    columns,
    whole: wholeAt(height),
  };
  const side = LEGEND_COLUMN + 2 * PAD;
  if (box.w < side * 2.4) return [below];
  const beside: LegendPlace = {
    area: { ...box, w: box.w - side },
    legend: { x: box.x + box.w - side, y: box.y, w: side, h: box.h },
    columns: 1,
    whole: setLines(linesFor(LEGEND_COLUMN), { x: 0, y: 0, w: side, h: box.h }, 1).rest.length === 0,
  };
  return beside.whole ? [below, beside] : [below];
}

/**
 * Dibuja el croquis dentro de un recuadro: las plantas a escala con su regla y,
 * debajo o al lado, la leyenda. `whole` dice si ha cabido todo y se lee bien.
 */
function drawInBox(sketches: ReadonlyArray<PlanSketch>, box: Box): { items: PageItem[]; whole: boolean } {
  const merged = mergedForLegend(sketches);
  const linesFor = (width: number): LegendLine[] => [...installLines(merged, width), ...noteLines(["Símbolos sin escala. Medidas en metros."], width)];
  const options = legendPlaces(box, linesFor).map((place) => ({ place, plans: arrange(sketches, { ...place.area, h: place.area.h - SCALE_BAR }) }));
  const { place, plans } = options.reduce((best, option) => (option.plans.scale < best.plans.scale ? option : best));
  const { area, legend, columns } = place;
  const k = pointsPerMillimeter(plans.scale);
  const items: PageItem[] = [];
  sketches.forEach((sketch, index) => {
    const cell = plans.cells[index];
    const room = insideCell(cell, sketch);
    if (sketch.floor) items.push(text(cell.x + AIR, cell.y + AIR + 1, sketch.floor, 7.5, { font: "bold" }));
    const frame = { x: room.x + (room.w - sketch.width * k) / 2, y: room.y + (room.h - sketch.height * k) / 2, k };
    items.push(
      ...paintSketch(sketch, frame, {
        look: "instalacion",
        symbols: true,
        symbolSize: symbolSizeAt(plans.scale),
        dimensions: overallDimensions(sketch),
        textSize: labelSizeAt(plans.scale),
        roomText: (item) => measuredText(sketch, item),
      }),
    );
  });

  // ----- Escala y leyenda -----
  const bar = { x: area.x + AIR, y: area.y + area.h - SCALE_BAR + 4 };
  const beside = legend.y === box.y && legend.x > box.x;
  items.push(
    ...scaleBar(bar.x, bar.y, k),
    text(area.x + area.w - AIR, bar.y + 8, `Escala 1:${plans.scale} en A4`, 7, { font: "bold", align: "right" }),
    beside
      ? { kind: "line", x1: legend.x, y1: legend.y, x2: legend.x, y2: legend.y + legend.h, width: 0.5, color: LIGHT }
      : { kind: "line", x1: legend.x, y1: legend.y, x2: legend.x + legend.w, y2: legend.y, width: 0.5, color: LIGHT },
  );
  const lines = linesFor((legend.w - PAD * (columns + 1)) / columns);
  let { items: legendItems, rest } = setLines(lines, legend, columns);
  if (rest.length > 0) {
    // Se dice dónde sigue, en un renglón que se le quita a la leyenda.
    const cut = setLines(lines, { ...legend, h: legend.h - 9 }, columns);
    legendItems = [...cut.items, text(legend.x + legend.w - PAD, legend.y + legend.h - 3, "La leyenda completa va en la hoja adjunta.", 6.2, { align: "right", color: GREY })];
    rest = cut.rest;
  }
  items.push(...legendItems);
  return { items, whole: rest.length === 0 && plans.scale <= SMALLEST_SCALE };
}

/** Letra de la nota: sola en el recuadro o encima del dibujo. */
const NOTE_ALONE = 9;
const NOTE_ABOVE = 8;

/** Cómo queda el croquis dentro de un impreso. */
export interface FormSketch {
  /** El dibujo, o nada si el expediente no lo trae. */
  items: PageItem[];
  /** Hay dibujo, pero no ha cabido todo o se ve muy pequeño: el completo va en hoja aparte. */
  partial: boolean;
  /** Hay dibujo y está entero en el impreso: no hace falta otra hoja. */
  whole: boolean;
  /** Dónde va la nota del trazado, que sigue siendo texto que se puede retocar, y con qué letra. */
  note: FormField;
  noteSize: number;
}

/**
 * Croquis de un expediente en la casilla de un impreso: la nota arriba, en las
 * líneas que necesite, y el dibujo debajo. Sin dibujo, la casilla entera se
 * queda para la nota, como siempre.
 */
export function sketchInField(dossier: Dossier, field: FormField, note: string): FormSketch {
  const sketches = dossierSketches(dossier);
  if (sketches.length === 0) return { items: [], partial: false, whole: false, note: field, noteSize: NOTE_ALONE };
  const lines = note.trim() ? fitText(note.trim(), { width: field.w - 4, height: 400 }, { size: NOTE_ABOVE, minSize: NOTE_ABOVE, multiline: true }).lines.length : 0;
  const strip = lines > 0 ? Math.min(6, lines) * NOTE_ABOVE * 1.12 + 5 : 0;
  const { items, whole } = drawInBox(sketches, { x: field.x + 2, y: field.y + strip + 1, w: field.w - 4, h: field.h - strip - 3 });
  return { items, whole, partial: !whole, note: { ...field, h: Math.max(strip, 1), multiline: true }, noteSize: NOTE_ABOVE };
}


// ---------------------------------------------------------------------------
// Solo los cuadros
// ---------------------------------------------------------------------------

/** Nombre de la estancia en la que cae un punto. */
function roomAt(sketch: PlanSketch, spot: Spot, facing: number): string {
  const angle = (facing * Math.PI) / 180;
  // Va pegado a la pared: se mira un poco hacia dentro.
  const inside = { x: spot.x + Math.cos(angle) * 80, y: spot.y + Math.sin(angle) * 80 };
  return sketch.rooms.find((room) => insidePolygon(spotsOf(room.outline), inside))?.name ?? "";
}

/**
 * Planta pequeña con solo los cuadros, para los impresos que piden nada más
 * dónde están (Comunitat Valenciana, apartado H). Devuelve el dibujo y la
 * franja que queda a su izquierda para la nota. `null` si no hay dibujo.
 */
export function boardsInField(dossier: Dossier, field: FormField): { items: PageItem[]; note: FormField } | null {
  const floors = dossierSketches(dossier).filter((sketch) => sketch.points.some((point) => point.block === BOARD_BLOCK));
  const block = findLibraryBlock(BOARD_BLOCK);
  if (floors.length === 0 || !block) return null;
  const noteWidth = field.w * 0.4;
  const area: Box = { x: field.x + noteWidth, y: field.y + 1, w: field.w - noteWidth - 2, h: field.h - 2 };
  /** A la izquierda de cada planta, el rótulo de su cuadro. */
  const callout = 86;
  const cellWidth = area.w / floors.length;
  const scale = Math.max(...floors.map((sketch) => largestScale(sketch, { w: cellWidth - callout - 10, h: area.h - 10 })));
  const k = pointsPerMillimeter(scale);
  const items: PageItem[] = [];
  floors.forEach((sketch, index) => {
    const cell = { x: area.x + index * cellWidth, y: area.y, w: cellWidth, h: area.h };
    const frame = { x: cell.x + callout + Math.min(34, (cell.w - callout - 5 - sketch.width * k) / 2), y: cell.y + (cell.h - sketch.height * k) / 2, k };
    const boards = sketch.points.filter((point) => point.block === BOARD_BLOCK);
    items.push(...paintSketch({ ...sketch, points: boards, circuits: [] }, frame, { look: "instalacion", symbols: true, symbolSize: 34, textSize: 5, roomText: null }));
    boards.forEach((board, order) => {
      const at = { x: frame.x + board.x * k, y: frame.y + board.y * k };
      const place = roomAt(sketch, board, board.facing);
      const lines = [sanitizeText(boards.length > 1 ? `Cuadro ${order + 1}` : "Cuadro general"), ...(place ? [sanitizeText(place)] : []), ...(sketch.floor ? [sanitizeText(sketch.floor)] : [])];
      const width = Math.min(callout - 12, Math.max(...lines.map((line, row) => textWidth(line, 7, row === 0 ? "bold" : "regular"))));
      const x = cell.x + 4;
      const y = Math.min(cell.y + cell.h - 4 - (lines.length - 1) * 8, Math.max(cell.y + 20, at.y + 2.4));
      lines.forEach((line, row) => {
        const fitted = fitText(line, { width: callout - 12, height: 8 }, { size: 7, minSize: 5, font: row === 0 ? "bold" : "regular" });
        items.push(text(x, y + row * 8, fitted.lines[0], fitted.size, { font: row === 0 ? "bold" : "regular", color: row === 0 ? DARK : GREY }));
      });
      items.push({ kind: "line", x1: x + width + 3, y1: y - 2.4, x2: at.x, y2: at.y, width: 0.6, color: DARK }, { kind: "circle", cx: at.x, cy: at.y, r: 1.6, fill: DARK });
    });
    items.push(text(cell.x + 4, cell.y + 8, `Escala 1:${scale}`, 6, { color: GREY }));
  });
  return { items, note: { ...field, w: noteWidth - 4 } };
}

// ---------------------------------------------------------------------------
// Hoja aparte
// ---------------------------------------------------------------------------

export const SKETCH_TITLE = "Croquis del trazado";

/** Lo que dice el cajetín del croquis de la obra y de quién la hace. */
function sheetInfo(dossier: Dossier, options: SheetOptions): SheetInfo {
  const { installer, designer, holder, signature } = dossier;
  return { site: siteLine(dossier), holder: holder.name, author: installer.company.trim() || (designer.signs ? designer.name : installer.installerName), date: signature.date, logo: options.logo ?? null };
}

/** Hojas del croquis, una por planta, a escala y con cajetín. `null` si el expediente no trae dibujo. */
export function buildSketchSheets(dossier: Dossier, options: SheetOptions = {}): DocFile | null {
  const sketches = dossierSketches(dossier);
  if (sketches.length === 0) return null;
  const file = buildPlanSheets(
    sketches.map((sketch) => ({ sketch, dimensions: () => overallDimensions(sketch) })),
    {
      paper: "A4",
      scale: "auto",
      kinds: ["instalacion"],
      info: sheetInfo(dossier, options),
      annex: { title: SKETCH_TITLE, footnote: options.annexTo ?? MEMORY_ANNEX, note: dossier.layoutNote },
      roomText: (room, sketch) => measuredText(sketch, room),
    },
  );
  return { ...file, fileName: "croquis-del-trazado" };
}

/** Lado de la cuadrícula de la hoja en blanco: 5 mm. */
const GRID = (5 * 72) / 25.4;

/** Renglones que caben de las notas del trazado encima de la cuadrícula: unos 2.000 caracteres. */
const NOTE_LINES = 10;

/** Hoja cuadriculada con su cajetín para hacer el croquis a mano, cuando el expediente no trae dibujo. */
export function buildBlankSketch(dossier: Dossier, options: SheetOptions = {}): DocFile {
  const [width, height] = [A4.height, A4.width];
  const frame = insideFrame(width, height);
  const items: PageItem[] = [];
  const guide = "Croquis a mano, sin escala: la planta, el cuadro, los puntos de luz, las tomas y el recorrido de cada circuito.";
  const note = dossier.layoutNote.trim() ? wrapText(sanitizeText(dossier.layoutNote), frame.w - 2 * PAD, 8) : [];
  const lines = [guide, ...note.slice(0, NOTE_LINES)];
  if (note.length > NOTE_LINES) lines[NOTE_LINES] = truncateText(`${lines[NOTE_LINES]} …`, frame.w - 2 * PAD, 8);
  lines.forEach((line, index) => items.push(text(frame.x + PAD, frame.y + 15 + index * 10.5, line, 8, { color: index === 0 ? GREY : DARK })));
  // La cuadrícula, centrada en lo que queda debajo de las notas
  const top = frame.y + 15 + lines.length * 10.5;
  const columns = Math.floor((frame.w - 2 * PAD) / GRID);
  const rows = Math.floor((frame.y + frame.h - PAD - top) / GRID);
  const left = frame.x + (frame.w - columns * GRID) / 2;
  for (let column = 0; column <= columns; column++) items.push({ kind: "line", x1: left + column * GRID, y1: top, x2: left + column * GRID, y2: top + rows * GRID, width: 0.3, color: LIGHT });
  for (let row = 0; row <= rows; row++) items.push({ kind: "line", x1: left, y1: top + row * GRID, x2: left + columns * GRID, y2: top + row * GRID, width: 0.3, color: LIGHT });
  items.push(
    { kind: "rect", x: frame.x, y: frame.y, w: frame.w, h: height - 2 * frame.y, stroke: DARK, width: 1 },
    ...titleBlockItems(width, height, { info: sheetInfo(dossier, options), title: SKETCH_TITLE, scale: "—", sheet: "1 de 1", footnote: options.annexTo ?? MEMORY_ANNEX }),
  );
  return { title: SKETCH_TITLE, fileName: "croquis-del-trazado", pages: [{ label: `${SKETCH_TITLE}, para hacerlo a mano`, width, height, items }] };
}
