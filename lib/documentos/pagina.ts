// Modelo de página de los documentos: una lista de textos, líneas y figuras
// con sus coordenadas. De este mismo modelo salen la vista previa (SVG) y el
// PDF, así que lo que se ve es lo que se descarga.
//
// Coordenadas en puntos (1/72 de pulgada), con el origen arriba a la
// izquierda y la «y» hacia abajo. En los textos, «y» es la línea base.

import { fitText, sanitizeText, textWidth, wrapText, type FontStyle } from "./texto";

/** Color como rojo, verde y azul entre 0 y 1. */
export type Rgb = readonly [number, number, number];

export const BLACK: Rgb = [0, 0, 0];
/** Azul oscuro con el que se escriben los datos sobre el impreso, para distinguirlos de lo impreso. */
export const INK: Rgb = [0.05, 0.1, 0.42];
export const GREY: Rgb = [0.42, 0.45, 0.5];
export const LIGHT: Rgb = [0.82, 0.84, 0.87];
export const PALE: Rgb = [0.95, 0.96, 0.97];
export const WHITE: Rgb = [1, 1, 1];

export interface TextItem {
  kind: "text";
  x: number;
  y: number;
  text: string;
  size: number;
  font?: FontStyle;
  color?: Rgb;
  align?: "left" | "center" | "right";
  /** Texto en vertical, leyendo de abajo arriba (girado 90°). */
  vertical?: boolean;
  /** Texto que va en su lugar en los documentos sin la marca de InstalaCalc (planes de pago). */
  unbranded?: string;
  /**
   * Caja de la casilla del impreso en la que va este renglón. Si está, el PDF
   * lo pone como campo de texto editable que se ve igual que el texto dibujado.
   */
  box?: Box;
}

/** Rectángulo en puntos, desde la esquina superior izquierda. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface LineItem {
  kind: "line";
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  width?: number;
  color?: Rgb;
  /** Trazos y huecos de una línea discontinua, en puntos. */
  dash?: readonly number[];
  /** Primer trazo de la cruz de una casilla: el PDF la pone como casilla marcable con esta caja. */
  check?: Box;
  /** Segundo trazo de esa cruz (va dentro de la casilla marcable). */
  checkPart?: boolean;
}

export interface RectItem {
  kind: "rect";
  x: number;
  y: number;
  w: number;
  h: number;
  stroke?: Rgb;
  fill?: Rgb;
  width?: number;
}

export interface CircleItem {
  kind: "circle";
  cx: number;
  cy: number;
  r: number;
  stroke?: Rgb;
  fill?: Rgb;
  width?: number;
}

export interface PolylineItem {
  kind: "polyline";
  /** x1, y1, x2, y2... */
  points: readonly number[];
  closed?: boolean;
  stroke?: Rgb;
  fill?: Rgb;
  width?: number;
}

/** Imagen (el logo del usuario). Se dibuja entera dentro de su caja, sin deformarla. */
export interface ImageItem {
  kind: "image";
  x: number;
  y: number;
  w: number;
  h: number;
  /** PNG o JPEG en «data:image/...;base64,...». */
  src: string;
}

export type PageItem = TextItem | LineItem | RectItem | CircleItem | PolylineItem | ImageItem;

/** Página de un impreso oficial que se usa como fondo. */
export interface PageTemplate {
  /** Dirección del PDF del impreso (ya sin formulario interactivo). */
  pdf: string;
  /** Página dentro de ese PDF, desde 0. */
  pageIndex: number;
  /** Imagen de esa página para la vista previa. */
  image: string;
}

export interface DocPage {
  /** Nombre de la página para quien usa lector de pantalla: "Memoria, página 2 de 6". */
  label: string;
  width: number;
  height: number;
  template?: PageTemplate;
  items: PageItem[];
}

export interface DocFile {
  title: string;
  /** Nombre del archivo al descargar, sin extensión. */
  fileName: string;
  pages: DocPage[];
}

/** A4 en puntos. */
export const A4 = { width: 595.28, height: 841.89 } as const;

// ---------------------------------------------------------------------------
// Casillas de un impreso
// ---------------------------------------------------------------------------

/** Geometría de una casilla de un impreso oficial (ver scripts/documentos/campos-impreso.py). */
export interface FormField {
  /** Página, desde 1. */
  page: number;
  x: number;
  y: number;
  w: number;
  h: number;
  kind: "text" | "check" | "signature";
  /** Tamaño de letra de la casilla en el impreso. */
  size?: number;
  multiline?: boolean;
}

/** Aviso de un dato que no ha cabido entero en su casilla. */
export interface OverflowNote {
  field: string;
  text: string;
}

export interface FieldTextOptions {
  align?: "left" | "center" | "right";
  color?: Rgb;
  /** Tamaño de letra máximo; por defecto el de la casilla. */
  size?: number;
  font?: FontStyle;
  /** «top»: el primer renglón pegado arriba (1 pt), para las casillas que siguen en el renglón de su rótulo. */
  valign?: "top" | "middle";
}

/**
 * Escribe un texto dentro de una casilla: centrado en vertical, con la letra
 * de la casilla y reduciéndola si no cabe. Devuelve los elementos a dibujar y
 * si hubo que recortar el texto.
 */
export function fieldText(field: FormField, value: string, options: FieldTextOptions = {}): { items: TextItem[]; truncated: boolean } {
  const text = value.trim();
  if (!text) return { items: [], truncated: false };
  const padding = Math.min(2, field.w * 0.08);
  const size = Math.min(options.size ?? field.size ?? 8, field.multiline ? 9 : field.h * 0.95);
  const font = options.font ?? "regular";
  const color = options.color ?? INK;
  const align = options.align ?? "left";
  const lineHeight = 1.12;
  const width = field.w - 2 * padding;
  let fitted = fitText(text, { width, height: field.h - 1 }, { size, minSize: 4.5, multiline: field.multiline, font, lineHeight });
  // Casilla de una línea en la que la letra quedaría diminuta: si en dos líneas se lee mejor, se parte.
  // Solo por un espacio: partir una palabra o una cifra («2×10+T1» y «0») se puede leer mal
  if (!field.multiline && fitted.size < 6.5) {
    const twoLines = fitText(text, { width, height: field.h }, { size: Math.min(size, 7), minSize: 5, multiline: true, font, lineHeight });
    const wholeWords = twoLines.lines.join(" ").replace(/\s+/g, " ") === text.replace(/\s+/g, " ");
    if (!twoLines.truncated && twoLines.lines.length === 2 && wholeWords && twoLines.size > fitted.size + 0.4) fitted = twoLines;
  }

  const block = fitted.lines.length * fitted.size * lineHeight;
  // Primera línea base: bloque centrado en vertical (o pegado arriba si es una caja grande)
  const top = options.valign === "top" ? field.y + 1 : field.multiline && field.h > 40 ? field.y + 3 : field.y + (field.h - block) / 2;
  const single = fitted.lines.length === 1;
  const items: TextItem[] = fitted.lines.map((line, index) => {
    const baseline = top + index * fitted.size * lineHeight + fitted.size * 0.82;
    const x = align === "left" ? field.x + padding : align === "right" ? field.x + field.w - padding : field.x + field.w / 2;
    // Caja del campo editable: pdf-lib deja 1 pt de margen a los lados y centra
    // el renglón en vertical (la línea base queda a 0,359 · tamaño bajo el
    // centro, la mitad de la altura de las mayúsculas de Helvetica). Se coloca
    // para que el texto quede donde se dibuja.
    const boxHeight = single ? Math.max(field.h, fitted.size * lineHeight) : fitted.size * lineHeight;
    const centre = baseline - FIELD_BASELINE_BELOW_CENTRE * fitted.size;
    const box: Box = { x: field.x + padding - 1, y: centre - boxHeight / 2, w: field.w - 2 * padding + 2, h: boxHeight };
    return { kind: "text", x, y: baseline, text: line, size: fitted.size, font, color, align, box };
  });
  return { items, truncated: fitted.truncated };
}

/** Marca una casilla de verificación con una cruz. */
export function fieldCross(field: FormField, color: Rgb = INK): LineItem[] {
  const inset = Math.min(field.w, field.h) * CROSS_INSET;
  const x1 = field.x + inset;
  const y1 = field.y + inset;
  const x2 = field.x + field.w - inset;
  const y2 = field.y + field.h - inset;
  const check: Box = { x: field.x, y: field.y, w: field.w, h: field.h };
  return [
    { kind: "line", x1, y1, x2, y2, width: CROSS_WIDTH, color, check },
    { kind: "line", x1, y1: y2, x2, y2: y1, width: CROSS_WIDTH, color, checkPart: true },
  ];
}

/** Margen de la cruz dentro de su casilla, como fracción del lado menor. */
export const CROSS_INSET = 0.18;
/** Grosor de los trazos de la cruz, en puntos. */
export const CROSS_WIDTH = 1.1;
/** Distancia de la línea base al centro de su caja en un campo de pdf-lib, por punto de letra. */
const FIELD_BASELINE_BELOW_CENTRE = 0.359;

// ---------------------------------------------------------------------------
// Hojas propias (anexos y certificado): texto que fluye de arriba abajo
// ---------------------------------------------------------------------------

/** Atajo para crear un texto ya saneado. */
export function text(x: number, y: number, value: string, size: number, options: Partial<Omit<TextItem, "kind" | "x" | "y" | "text" | "size">> = {}): TextItem {
  return { kind: "text", x, y, text: sanitizeText(value), size, ...options };
}

export interface TableColumn {
  header: string;
  /** Ancho relativo de la columna. */
  weight: number;
  align?: "left" | "center" | "right";
}

export interface TableOptions {
  x: number;
  width: number;
  size?: number;
  headerSize?: number;
  /** Relleno de las filas señaladas (por ejemplo, las que no cumplen). */
  rowFill?: (rowIndex: number) => Rgb | undefined;
  rowColor?: (rowIndex: number, columnIndex: number) => Rgb | undefined;
}

/** Altura de una fila de tabla con el texto ya cortado en líneas. */
function rowLayout(cells: ReadonlyArray<string>, widths: ReadonlyArray<number>, size: number, font: FontStyle): { lines: string[][]; height: number } {
  const lines = cells.map((cell, index) => {
    const wrapped = fitText(cell, { width: widths[index] - 6, height: 1000 }, { size, minSize: size, multiline: true, font }).lines;
    return wrapped.length > 0 ? wrapped : [""];
  });
  const maxLines = Math.max(...lines.map((cell) => cell.length));
  return { lines, height: maxLines * size * 1.2 + 5 };
}

/**
 * Hoja con márgenes que se va llenando de arriba abajo y abre página nueva
 * cuando no queda sitio. La usan los anexos y el borrador del certificado.
 */
export class Flow {
  readonly pages: DocPage[] = [];
  private current: DocPage;
  /** Último título puesto. Su raya es lo último de la hoja mientras no tenga nada debajo. */
  private lastHeading: { title: string; size: number; rule: LineItem } | null = null;
  y: number;

  constructor(
    private readonly options: {
      width: number;
      height: number;
      margin: number;
      label: string;
      /** Dibuja la cabecera y el pie de cada página y devuelve la «y» donde empieza el contenido. */
      decorate: (page: DocPage, pageNumber: number) => number;
      /** Espacio reservado al pie, en puntos. */
      footer: number;
    },
  ) {
    this.current = this.newPage();
    this.y = this.options.decorate(this.current, 1);
  }

  private newPage(): DocPage {
    const page: DocPage = { label: this.options.label, width: this.options.width, height: this.options.height, items: [] };
    this.pages.push(page);
    return page;
  }

  get left(): number {
    return this.options.margin;
  }

  get contentWidth(): number {
    return this.options.width - 2 * this.options.margin;
  }

  get bottom(): number {
    return this.options.height - this.options.footer;
  }

  get page(): DocPage {
    return this.current;
  }

  add(...items: PageItem[]): void {
    this.current.items.push(...items);
  }

  /** Abre página nueva. Un título que se quedaría solo al pie se va con lo que le sigue. */
  breakPage(): void {
    const alone = this.lastHeading && this.current.items.at(-1) === this.lastHeading.rule ? this.lastHeading : null;
    if (alone) this.current.items.splice(-2);
    this.lastHeading = null;
    this.current = this.newPage();
    this.y = this.options.decorate(this.current, this.pages.length);
    if (alone) this.drawHeading(alone.title, alone.size);
  }

  /** Abre página nueva si no caben `height` puntos más. */
  ensure(height: number): void {
    if (this.y + height > this.bottom) this.breakPage();
  }

  space(height: number): void {
    this.y += height;
  }

  /** Título de apartado con una línea debajo. */
  heading(title: string, size = 10.5): void {
    this.ensure(size + 26);
    this.drawHeading(title, size);
  }

  private drawHeading(title: string, size: number): void {
    this.y += 8;
    this.add(text(this.left, this.y + size, title, size, { font: "bold" }));
    this.y += size + 4;
    const rule: LineItem = { kind: "line", x1: this.left, y1: this.y, x2: this.left + this.contentWidth, y2: this.y, width: 0.8, color: BLACK };
    this.add(rule);
    this.y += 6;
    this.lastHeading = { title, size, rule };
  }

  /**
   * Párrafo que se corta solo al ancho de la hoja. Con `keepWith`, el párrafo y
   * los puntos que se digan debajo van en la misma hoja (la firma no se queda sola).
   */
  paragraph(value: string, size = 8.5, options: { font?: FontStyle; color?: Rgb; indent?: number; gap?: number; keepWith?: number } = {}): void {
    const indent = options.indent ?? 0;
    const lines = fitText(value, { width: this.contentWidth - indent, height: 10000 }, { size, minSize: size, multiline: true, font: options.font }).lines;
    if (options.keepWith) this.ensure(lines.length * size * 1.3 + (options.gap ?? 3) + options.keepWith);
    for (const line of lines) {
      this.ensure(size * 1.3);
      this.add({ kind: "text", x: this.left + indent, y: this.y + size, text: line, size, font: options.font, color: options.color });
      this.y += size * 1.3;
    }
    this.y += options.gap ?? 3;
  }

  /**
   * Rejilla de «etiqueta: valor» en varias columnas, como los recuadros de un
   * impreso. `span` = cuántas columnas ocupa cada dato.
   */
  fields(entries: ReadonlyArray<{ label: string; value: string; span?: number }>, columns = 4): void {
    const gap = 6;
    const columnWidth = (this.contentWidth - gap * (columns - 1)) / columns;
    const labelSize = 6.5;
    const valueSize = 9;
    interface Cell {
      x: number;
      width: number;
      label: string[];
      value: string[];
      empty: boolean;
    }
    let column = 0;
    let row: Cell[] = [];
    // Las etiquetas largas se parten en varias líneas y todos los valores de
    // la fila empiezan a la misma altura
    const flush = () => {
      if (row.length === 0) return;
      const labelLines = Math.max(...row.map((cell) => cell.label.length));
      const valueLines = Math.max(...row.map((cell) => cell.value.length));
      const labelHeight = labelLines * labelSize * 1.15;
      const height = labelHeight + 3 + valueLines * valueSize * 1.2 + 4;
      this.ensure(height + 3);
      for (const cell of row) {
        cell.label.forEach((line, index) => {
          this.add({ kind: "text", x: cell.x, y: this.y + labelSize + 1 + index * labelSize * 1.15, text: line, size: labelSize, color: GREY });
        });
        cell.value.forEach((line, index) => {
          this.add({ kind: "text", x: cell.x, y: this.y + labelHeight + 3.5 + valueSize + index * valueSize * 1.2, text: line, size: valueSize, color: cell.empty ? GREY : BLACK });
        });
        this.add({ kind: "line", x1: cell.x, y1: this.y + height - 1.5, x2: cell.x + cell.width, y2: this.y + height - 1.5, width: 0.4, color: LIGHT });
      }
      this.y += height + 3;
      row = [];
      column = 0;
    };
    for (const entry of entries) {
      const span = Math.min(entry.span ?? 1, columns);
      if (column + span > columns) flush();
      const x = this.left + column * (columnWidth + gap);
      const width = columnWidth * span + gap * (span - 1);
      row.push({
        x,
        width,
        label: wrapText(entry.label.toUpperCase(), width, labelSize),
        value: wrapText(entry.value || "—", width, valueSize),
        empty: !entry.value,
      });
      column += span;
    }
    flush();
  }

  /** Tabla con cabecera que se repite al cambiar de página. */
  table(columns: ReadonlyArray<TableColumn>, rows: ReadonlyArray<ReadonlyArray<string>>, options: Partial<TableOptions> = {}): void {
    const x = options.x ?? this.left;
    const width = options.width ?? this.contentWidth;
    const size = options.size ?? 7.5;
    const headerSize = options.headerSize ?? 6.5;
    const total = columns.reduce((sum, column) => sum + column.weight, 0);
    const widths = columns.map((column) => (column.weight / total) * width);
    const starts: number[] = [];
    widths.reduce((offset, columnWidth) => {
      starts.push(offset);
      return offset + columnWidth;
    }, x);

    const drawRow = (cells: ReadonlyArray<string>, font: FontStyle, fontSize: number, fill: Rgb | undefined, colors: (index: number) => Rgb | undefined) => {
      const layout = rowLayout(cells, widths, fontSize, font);
      if (fill) this.add({ kind: "rect", x, y: this.y, w: width, h: layout.height, fill });
      layout.lines.forEach((cellLines, index) => {
        const align = columns[index].align ?? "left";
        cellLines.forEach((line, lineIndex) => {
          const baseline = this.y + 3 + fontSize + lineIndex * fontSize * 1.2 - 0.5;
          const textX = align === "left" ? starts[index] + 3 : align === "right" ? starts[index] + widths[index] - 3 : starts[index] + widths[index] / 2;
          this.add({ kind: "text", x: textX, y: baseline, text: line, size: fontSize, font, align, color: colors(index) });
        });
      });
      this.y += layout.height;
      this.add({ kind: "line", x1: x, y1: this.y, x2: x + width, y2: this.y, width: 0.4, color: LIGHT });
    };

    const header = () => {
      this.add({ kind: "line", x1: x, y1: this.y, x2: x + width, y2: this.y, width: 0.8, color: BLACK });
      drawRow(columns.map((column) => column.header), "bold", headerSize, PALE, () => undefined);
      this.add({ kind: "line", x1: x, y1: this.y, x2: x + width, y2: this.y, width: 0.8, color: BLACK });
    };

    const headerHeight = rowLayout(columns.map((column) => column.header), widths, headerSize, "bold").height;
    this.ensure(headerHeight + 24);
    header();
    rows.forEach((row, rowIndex) => {
      const height = rowLayout(row, widths, size, "regular").height;
      if (this.y + height > this.bottom) {
        this.breakPage();
        header();
      }
      drawRow(row, "regular", size, options.rowFill?.(rowIndex), (columnIndex) => options.rowColor?.(rowIndex, columnIndex));
    });
    this.y += 6;
  }
}

/** Ancho de un texto ya saneado (reexportado para quien solo usa este archivo). */
export function measure(value: string, size: number, font: FontStyle = "regular"): number {
  return textWidth(sanitizeText(value), size, font);
}
