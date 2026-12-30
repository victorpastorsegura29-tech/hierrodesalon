// PDF del cuadro con pdf-lib: el esquema unifilar que sale de los cables, la
// tabla de circuitos, el material con la caja y lo que dice la comprobación.
// Funciona en el navegador y en Node.
//
// Norma que se cita (REBT, comprobada en boe.es el 21-12-2026): ITC-BT-17, apdos. 1.1 y 1.2 (altura y
// caja del cuadro) e ITC-BT-26, apdo. 5 (placa del instalador).

import { clip, endPath, PDFDocument, popGraphicsState, pushGraphicsState, rectangle, rgb, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib";
import { sanitizeText } from "@/lib/documentos/texto";
import type { PdfBranding } from "@/lib/marca/membrete";
import { drawFreeMark, drawLetterhead, setPdfCreator } from "@/lib/marca/pdf";
import { PANEL_ENCLOSURE } from "@/lib/normativa/rebt";
import { drawSymbol } from "@/lib/presupuesto/pdf";
import { DEVICES } from "./aparatos";
import type { Check } from "./comprobar";
import { enclosureLine, materialLines, recommendEnclosure } from "./material";
import type { Panel } from "./modelo";
import { buildFeedTree, type Wire } from "./red";
import { layoutSingleLine, symbolLabelOffset, symbolLabels, symbolShape, type SingleLineLayout } from "./unifilar";
import { tallyChecks } from "./veredicto";

const A4 = { width: 595.28, height: 841.89 };
const MARGIN = 48;
const WIDTH = A4.width - 2 * MARGIN;
const INK = rgb(0.055, 0.067, 0.063);
const GREY = rgb(0.4, 0.43, 0.41);
const LINE = rgb(0.83, 0.84, 0.82);
/** Escala del esquema en la hoja: a 0,8 los rótulos quedan en 8 puntos. */
const DRAWING_SCALE = 0.8;
/** Hasta aquí puede encoger el esquema para que todo quepa en una sola hoja. */
const DRAWING_FIT_SCALE = 0.62;
const DRAWING_MIN_SCALE = 0.45;

/** Trozo del esquema que va en una hoja, en unidades del dibujo; `open`, los aparatos que siguen de la hoja anterior. */
interface Piece {
  from: number;
  to: number;
  open: string[];
}

/** Parte el esquema entre bandas para que cada trozo quepa en su hoja. `null` si alguno no cabe. */
function splitDrawing(drawing: SingleLineLayout, first: number, rest: number): Piece[] | null {
  const cuts = [...drawing.breaks, { y: drawing.height, open: [] }];
  const pieces: Piece[] = [];
  let from = 0;
  let open: string[] = [];
  while (from < drawing.height) {
    const space = pieces.length === 0 ? first : rest;
    const cut = cuts.filter((item) => item.y > from && item.y - from <= space).pop();
    if (!cut) return null;
    pieces.push({ from, to: cut.y, open });
    from = cut.y;
    open = cut.open;
  }
  return pieces;
}

const decimal = (value: number) => String(value).replace(".", ",");

export interface CuadroPdfInput {
  /** Nombre del cuadro: «Vivienda de 85 m²», «Bar de la esquina»... */
  name: string;
  panel: Panel;
  wires: readonly Wire[];
  /** Lo que dice la comprobación, ya ordenado. */
  checks: readonly Check[];
  breakerModules: 1 | 2;
  date: Date;
  /** Logo y datos de la empresa guardados en la cuenta. */
  branding?: PdfBranding;
}

interface Composed {
  pdf: PDFDocument;
  /** Alto ocupado en la última hoja, en puntos. */
  spill: number;
  /** Alto que quedó libre al pie de las hojas anteriores al saltar. */
  wasted: number;
  /** El esquema tal como ha quedado, si está en la primera hoja. */
  drawing: { height: number; scale: number } | null;
}

export async function cuadroPdf(input: CuadroPdfInput): Promise<Uint8Array> {
  const first = await compose(input, DRAWING_SCALE);
  // Si se pasa a una segunda hoja por poco, el esquema encoge lo justo para
  // que el cuadro entero se entregue en una sola
  if (first.pdf.getPageCount() === 2 && first.drawing) {
    const { height, scale } = first.drawing;
    const tight = (height * scale - (first.spill - first.wasted) - 12) / height;
    for (const cap of tight > DRAWING_FIT_SCALE ? [tight, DRAWING_FIT_SCALE] : [DRAWING_FIT_SCALE]) {
      const next = await compose(input, cap);
      if (next.pdf.getPageCount() === 1) return next.pdf.save();
    }
  }
  return first.pdf.save();
}

async function compose({ name, panel, wires, checks, breakerModules, date, branding }: CuadroPdfInput, cap: number): Promise<Composed> {
  const { setup } = panel;
  const pdf = await PDFDocument.create();
  pdf.setTitle(sanitizeText(`Cuadro eléctrico · ${name}`));
  setPdfCreator(pdf, branding);
  pdf.setCreationDate(date);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const symbol = await pdf.embedFont(StandardFonts.Symbol);

  let page: PDFPage = pdf.addPage([A4.width, A4.height]);
  let y = A4.height - MARGIN;
  const bottom = MARGIN + 20;

  const text = (value: string, x: number, size: number, font: PDFFont = regular, color = INK, align: "left" | "right" | "center" = "left", at = y) => {
    const clean = sanitizeText(value);
    const width = font.widthOfTextAtSize(clean, size);
    page.drawText(clean, { x: align === "right" ? x - width : align === "center" ? x - width / 2 : x, y: at, size, font, color });
  };
  const wrap = (value: string, width: number, size: number, font: PDFFont = regular): string[] => {
    const lines: string[] = [];
    let current = "";
    for (const word of sanitizeText(value).split(" ")) {
      const next = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) > width && current) {
        lines.push(current);
        current = word;
      } else current = next;
    }
    if (current) lines.push(current);
    return lines;
  };
  let wasted = 0;
  const newPage = () => {
    wasted += Math.max(0, y - bottom);
    page = pdf.addPage([A4.width, A4.height]);
    y = A4.height - MARGIN;
  };
  const ensure = (space: number) => {
    if (y - space < bottom) newPage();
  };
  const rule = () => page.drawLine({ start: { x: MARGIN, y: y + 4 }, end: { x: A4.width - MARGIN, y: y + 4 }, thickness: 0.5, color: LINE });
  const heading = (title: string, space = 60) => {
    ensure(space);
    y -= 8;
    text(title.toUpperCase(), MARGIN, 8, bold, GREY);
    y -= 6;
    rule();
    y -= 12;
  };
  const paragraph = (value: string, size = 9, color = INK, indent = 0) => {
    for (const piece of wrap(value, WIDTH - indent, size)) {
      ensure(size + 4);
      text(piece, MARGIN + indent, size, regular, color);
      y -= size + 3;
    }
  };

  // ----- Cabecera -----
  y = await drawLetterhead(pdf, page, { regular, bold, symbol }, branding, { left: MARGIN, right: A4.width - MARGIN, top: y });
  text("HOJA DEL CUADRO ELÉCTRICO", MARGIN, 14, bold);
  y -= 15;
  text(date.toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" }), A4.width - MARGIN, 10, regular, GREY, "right");
  for (const piece of wrap(name, WIDTH - 130, 11, bold)) {
    text(piece, MARGIN, 11, bold);
    y -= 14;
  }
  if (sanitizeText(setup.title) !== sanitizeText(name)) {
    text(setup.title, MARGIN, 9.5, regular, GREY);
    y -= 13;
  }
  y -= 4;
  const rcds = panel.devices.filter((device) => device.kind === "id");
  const facts: Array<[string, string]> = [
    ["Interruptor general", `IGA 2P de ${setup.mainBreakerA} A`],
    ["Diferenciales", `${rcds.length} de ${setup.rcdRatingA} A, 30 mA${rcds.some((device) => device.rcdClass === "A") ? " (el de la recarga, clase A)" : ""}`],
    ["Circuitos", String(setup.circuits.length)],
  ];
  if (setup.kind === "dwelling") facts.push(["Electrificación", setup.high ? "Elevada" : "Básica"]);
  for (const [label, value] of facts) {
    text(label, MARGIN, 9, bold, GREY);
    text(value, MARGIN + 110, 9.5);
    y -= 13;
  }

  // ----- Esquema unifilar -----
  heading("Esquema unifilar", 200);
  const tree = buildFeedTree(panel, wires);
  const drawing = layoutSingleLine(panel, tree, WIDTH / cap);
  let drawn: Composed["drawing"] = null;
  if (!drawing) {
    paragraph("El cuadro aún no está cableado: el esquema sale al conectar la llegada al IGA.", 9.5, GREY);
  } else {
    const widest = Math.min(cap, WIDTH / drawing.width);
    const sheet = A4.height - MARGIN - bottom;
    /** Alto del rótulo «Viene de la hoja anterior». */
    const NOTE = 18;
    let scale = Math.min(widest, (y - bottom) / drawing.height);
    let pieces: Piece[] = [{ from: 0, to: drawing.height, open: [] }];
    // Si aquí no cabe a un tamaño que se lea, se reparte en varias hojas, empezando en esta
    if (scale < widest && scale < DRAWING_FIT_SCALE) {
      const split = splitDrawing(drawing, (y - bottom) / widest, (sheet - NOTE) / widest);
      if (split) {
        pieces = split;
        scale = widest;
      } else {
        if (sheet > y - bottom) newPage();
        scale = Math.max(Math.min(widest, sheet / drawing.height), Math.min(DRAWING_MIN_SCALE, WIDTH / drawing.width));
      }
    }
    if (pdf.getPageCount() === 1 && pieces.length === 1) drawn = { height: drawing.height, scale };
    // Centrado en la hoja: un cuadro pequeño no se queda arrinconado a la izquierda
    const left = MARGIN + Math.max(0, (WIDTH - drawing.width * scale) / 2);
    // El dibujo entero se coloca en cada hoja, más arriba cada vez, y solo se ve su trozo
    let topY = y;
    const px = (value: number) => left + value * scale;
    const py = (value: number) => topY - value * scale;
    const stroke = (d: string, dashed = false) => {
      if (!d) return;
      page.drawSvgPath(d, { x: left, y: topY, scale, borderColor: INK, borderWidth: 1.1, ...(dashed ? { borderDashArray: [2, 2] } : {}) });
    };
    const label = (value: string, x: number, atY: number, size: number, font: PDFFont = regular, align: "left" | "center" = "left", color = INK) => text(value, px(x), size * scale, font, color, align, py(atY));

    const nameOf = (id: string) => panel.devices.find((device) => device.id === id)?.name ?? "la llegada";
    for (const [index, piece] of pieces.entries()) {
      const shown = (at: { y: number } | undefined): at is { x: number; y: number } => at !== undefined && at.y >= piece.from && at.y < piece.to;
      if (index > 0) {
        newPage();
        text(`Esquema unifilar, sigue de la hoja anterior: por la izquierda baja la salida de ${piece.open.map(nameOf).join(" y la de ")}.`, MARGIN, 8, regular, GREY);
        y -= NOTE;
      }
      topY = y + piece.from * scale;
      const cutHere = pieces.length > 1;
      if (cutHere) page.pushOperators(pushGraphicsState(), rectangle(0, py(piece.to), A4.width, (piece.to - piece.from) * scale), clip(), endPath());
      for (const bus of drawing.buses) stroke(bus.d);
      for (const drop of drawing.drops) stroke(drop.d);
      if (cutHere) page.pushOperators(popGraphicsState());
      const source = drawing.pos.SRC;
      if (source && index === 0) label("Llegada · 230 V", source.x + 8, 14, 11, bold);
      for (const device of panel.devices) {
        const at = drawing.pos[device.id];
        if (!shown(at)) continue;
        // En el papel, las protecciones cerradas y los contactos de mando en reposo
        const shape = symbolShape(device.kind, at.x, at.y, DEVICES[device.kind].protective);
        stroke(shape.top);
        stroke(shape.bottom);
        stroke(shape.neutral);
        stroke(shape.dashed, true);
        if (shape.box) page.drawRectangle({ x: px(shape.box.x), y: py(shape.box.y + shape.box.height), width: shape.box.width * scale, height: shape.box.height * scale, borderColor: INK, borderWidth: 1.1 * scale });
        if (shape.ring) page.drawEllipse({ x: px(shape.ring.cx), y: py(shape.ring.cy), xScale: shape.ring.rx * scale, yScale: shape.ring.ry * scale, borderColor: INK, borderWidth: 1.1 * scale });
        if (shape.text) label(shape.text, at.x, at.y + 32, 9, regular, "center");
        symbolLabels(device).forEach((line, index) => label(line, at.x + symbolLabelOffset(device.kind), at.y + 26 + index * 12, 10.5, index === 0 ? bold : regular));
      }
      for (const leaf of panel.leaves) {
        const at = drawing.pos[leaf.id];
        if (!shown(at)) continue;
        page.drawCircle({ x: px(at.x), y: py(at.y + 8), size: 5.5 * scale, borderColor: INK, borderWidth: 1.1 * scale });
        label(leaf.name, at.x, at.y + 28, 10.5, bold, "center");
        if (leaf.circuit) label(`2×${decimal(leaf.circuit.sectionMm2)}+TT`, at.x, at.y + 40, 9, regular, "center", GREY);
      }
      y = py(piece.to);
    }
    y -= 6;
    if (tree.orphans.length) paragraph(`Sin conectar todavía: ${tree.orphans.map((device) => device.name).join(", ")}.`, 8.5, GREY);
  }

  // ----- Circuitos -----
  heading("Circuitos", 70);
  const columns = { code: MARGIN, use: MARGIN + 52, breaker: MARGIN + 300, cable: MARGIN + 350, conduit: MARGIN + 428, rcd: MARGIN + 468 };
  const tableHead = () => {
    text("Circuito", columns.code, 8, bold, GREY);
    text("Uso", columns.use, 8, bold, GREY);
    text("PIA", columns.breaker, 8, bold, GREY);
    text("Cable (mm²)", columns.cable, 8, bold, GREY);
    text("Tubo", columns.conduit, 8, bold, GREY);
    text("Dif.", columns.rcd, 8, bold, GREY);
    y -= 12;
  };
  tableHead();
  for (const circuit of setup.circuits) {
    const pieces = wrap(circuit.use, columns.breaker - columns.use - 8, 9);
    if (y - pieces.length * 12 < bottom) {
      newPage();
      tableHead();
    }
    text(circuit.name, columns.code, 9, bold);
    text(`${circuit.breakerA} A`, columns.breaker, 9);
    text(`2×${decimal(circuit.sectionMm2)}+TT`, columns.cable, 9);
    text(circuit.conduitMm ? `${circuit.conduitMm} mm` : "-", columns.conduit, 9);
    text(circuit.rcd === "VE" ? "ID VE" : `ID${circuit.rcd}`, columns.rcd, 9);
    for (const piece of pieces) {
      text(piece, columns.use, 9);
      y -= 12;
    }
  }

  // ----- Material -----
  const advice = recommendEnclosure(panel, breakerModules);
  const material = [...materialLines(panel), enclosureLine(advice)].map((line) => wrap(line, WIDTH - 10, 9));
  const modulesNote = `Los aparatos ocupan ${advice.used} módulos de carril (PIA de 1P+N contado como ${breakerModules === 1 ? "uno" : "dos"}); con una quinta parte de reserva hacen falta ${advice.needed}.`;
  // La lista no se parte entre dos hojas si cabe entera en una
  const materialHeight = 26 + material.reduce((sum, pieces) => sum + pieces.length * 12, 0) + 2 + wrap(modulesNote, WIDTH, 8.5).length * 11.5;
  heading("Material del cuadro", Math.max(70, Math.min(materialHeight, A4.height - MARGIN - bottom)));
  for (const pieces of material) {
    ensure(pieces.length * 12);
    text("·", MARGIN, 9, bold);
    for (const piece of pieces) {
      text(piece, MARGIN + 10, 9);
      y -= 12;
    }
  }
  y -= 2;
  paragraph(modulesNote, 8.5, GREY);

  // ----- Comprobación -----
  heading("Comprobación del simulador", 60);
  const tally = tallyChecks(checks, wires.length);
  const open = checks.filter((check) => check.level !== "ok" || check.pending);
  if (open.length === 0) {
    paragraph(`Sin fallos ni avisos en las ${tally.fine} comprobaciones de cableado, protecciones y colores.`, 9.5);
  } else {
    const count = (value: number, one: string, many: string) => `${value} ${value === 1 ? one : many}`;
    const parts = [count(tally.failures, "fallo", "fallos"), ...(tally.pending ? [`${tally.pending} por cablear`] : []), count(tally.warnings, "aviso", "avisos")];
    paragraph(`${parts.slice(0, -1).join(", ")} y ${parts[parts.length - 1]}; ${tally.fine} bien.`, 9.5);
    for (const check of open) {
      const kind = check.pending ? "Falta" : check.level === "err" ? "Fallo" : "Aviso";
      const pieces = wrap(`${kind} · ${check.title}: ${check.text}`, WIDTH - 10, 9);
      ensure(pieces.length * 12);
      for (const piece of pieces) {
        text(piece, MARGIN + 10, 9);
        y -= 12;
      }
    }
  }

  // ----- Notas -----
  y -= 6;
  ensure(60);
  const height =
    setup.kind === "dwelling"
      ? `En viviendas el cuadro se coloca con sus aparatos entre ${decimal(PANEL_ENCLOSURE.dwellingHeightM.min)} y ${PANEL_ENCLOSURE.dwellingHeightM.max} m del suelo`
      : `En locales comerciales el cuadro se coloca a ${PANEL_ENCLOSURE.commercialMinHeightM} m del suelo como mínimo`;
  paragraph(
    `${height} (ITC-BT-17, apdo. 1.1), con los aparatos en vertical. El esquema de esta hoja sale del cableado del cuadro; el esquema unifilar de la memoria técnica va aparte.`,
    8,
    GREY,
  );
  paragraph(
    "Preparado con el simulador de cuadros: comprueba el cableado, el reparto en diferenciales y los calibres de la tabla 1 de la ITC-BT-25, no el resto de la instalación. No sustituye a la memoria técnica ni a las verificaciones del instalador.",
    8,
    GREY,
  );

  // Plan gratuito: símbolo y marca de InstalaCalc al pie. Con marca propia, nada.
  if (!branding?.own) for (const sheet of pdf.getPages()) drawSymbol(sheet, A4.width - MARGIN - 14, MARGIN / 2 - 4, 14);
  drawFreeMark(pdf, { regular, bold, symbol }, branding, MARGIN);
  return { pdf, spill: A4.height - MARGIN - y, wasted, drawing: drawn };
}
