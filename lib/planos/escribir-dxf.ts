// Escritor de DXF de texto. Sirve para dos cosas: generar los planos de
// ejemplo que se pueden abrir desde la web y fabricar los planos de prueba de
// los tests. Escribe lo justo para que el archivo se abra en cualquier
// programa de CAD: cabecera, capas, bloques y entidades.

import type { Point2 } from "./dxf";

export type DrawItem =
  | { type: "line"; layer: string; a: Point2; b: Point2 }
  | {
      type: "polyline";
      layer: string;
      points: Array<Point2 & { bulge?: number }>;
      closed: boolean;
      /** `true` = polilínea antigua (POLYLINE + VERTEX) en lugar de LWPOLYLINE. */
      legacy?: boolean;
    }
  | { type: "arc"; layer: string; center: Point2; radius: number; startDeg: number; endDeg: number }
  | { type: "circle"; layer: string; center: Point2; radius: number }
  | {
      type: "insert";
      layer: string;
      name: string;
      position: Point2;
      rotationDeg?: number;
      scaleX?: number;
      scaleY?: number;
      attributes?: Record<string, string>;
    }
  | { type: "text"; layer: string; position: Point2; text: string; height: number; mtext?: boolean; centered?: boolean; rotationDeg?: number }
  | { type: "point"; layer: string; position: Point2 };

export interface DrawBlock {
  name: string;
  base: Point2;
  items: DrawItem[];
}

export interface Drawing {
  /** Valor de $INSUNITS (4 = mm, 5 = cm, 6 = m), o `null` para no declararlo. */
  insUnits: number | null;
  /** `color`: número de color de AutoCAD (1 a 255); sin él, blanco o negro según el fondo. */
  layers: Array<{ name: string; visible?: boolean; color?: number }>;
  blocks: DrawBlock[];
  items: DrawItem[];
}

function formatValue(value: number): string {
  // Hasta 6 decimales, sin ceros de relleno y sin notación científica.
  const rounded = Math.round(value * 1e6) / 1e6;
  return Object.is(rounded, -0) ? "0" : String(rounded);
}

class Writer {
  private readonly lines: string[] = [];

  pair(code: number, value: string | number) {
    this.lines.push(String(code), typeof value === "number" ? formatValue(value) : value);
  }

  join(lineEnding: string): string {
    return this.lines.join(lineEnding) + lineEnding;
  }
}

function writeItem(out: Writer, item: DrawItem) {
  switch (item.type) {
    case "line":
      out.pair(0, "LINE");
      out.pair(8, item.layer);
      out.pair(10, item.a.x);
      out.pair(20, item.a.y);
      out.pair(11, item.b.x);
      out.pair(21, item.b.y);
      break;

    case "polyline":
      if (item.legacy) {
        out.pair(0, "POLYLINE");
        out.pair(8, item.layer);
        out.pair(66, 1);
        out.pair(70, item.closed ? 1 : 0);
        for (const point of item.points) {
          out.pair(0, "VERTEX");
          out.pair(8, item.layer);
          out.pair(10, point.x);
          out.pair(20, point.y);
          if (point.bulge) out.pair(42, point.bulge);
        }
        out.pair(0, "SEQEND");
        out.pair(8, item.layer);
      } else {
        out.pair(0, "LWPOLYLINE");
        out.pair(8, item.layer);
        out.pair(90, item.points.length);
        out.pair(70, item.closed ? 1 : 0);
        for (const point of item.points) {
          out.pair(10, point.x);
          out.pair(20, point.y);
          if (point.bulge) out.pair(42, point.bulge);
        }
      }
      break;

    case "arc":
      out.pair(0, "ARC");
      out.pair(8, item.layer);
      out.pair(10, item.center.x);
      out.pair(20, item.center.y);
      out.pair(40, item.radius);
      out.pair(50, item.startDeg);
      out.pair(51, item.endDeg);
      break;

    case "circle":
      out.pair(0, "CIRCLE");
      out.pair(8, item.layer);
      out.pair(10, item.center.x);
      out.pair(20, item.center.y);
      out.pair(40, item.radius);
      break;

    case "insert": {
      const attributes = Object.entries(item.attributes ?? {});
      out.pair(0, "INSERT");
      out.pair(8, item.layer);
      if (attributes.length > 0) out.pair(66, 1);
      out.pair(2, item.name);
      out.pair(10, item.position.x);
      out.pair(20, item.position.y);
      if (item.scaleX !== undefined) out.pair(41, item.scaleX);
      if (item.scaleY !== undefined) out.pair(42, item.scaleY);
      if (item.rotationDeg) out.pair(50, item.rotationDeg);
      for (const [tag, value] of attributes) {
        out.pair(0, "ATTRIB");
        out.pair(8, item.layer);
        out.pair(10, item.position.x);
        out.pair(20, item.position.y);
        out.pair(40, 0.1);
        out.pair(1, value);
        out.pair(2, tag);
        out.pair(70, 1);
      }
      if (attributes.length > 0) {
        out.pair(0, "SEQEND");
        out.pair(8, item.layer);
      }
      break;
    }

    case "text":
      if (item.mtext) {
        out.pair(0, "MTEXT");
        out.pair(8, item.layer);
        out.pair(10, item.position.x);
        out.pair(20, item.position.y);
        out.pair(40, item.height);
        out.pair(71, item.centered ? 5 : 1);
        out.pair(1, item.text);
        if (item.rotationDeg) {
          // En un MTEXT el giro se guarda como vector de dirección.
          out.pair(11, Math.cos((item.rotationDeg * Math.PI) / 180));
          out.pair(21, Math.sin((item.rotationDeg * Math.PI) / 180));
          out.pair(31, 0);
        }
      } else {
        out.pair(0, "TEXT");
        out.pair(8, item.layer);
        out.pair(10, item.position.x);
        out.pair(20, item.position.y);
        out.pair(40, item.height);
        out.pair(1, item.text);
        if (item.rotationDeg) out.pair(50, item.rotationDeg);
        if (item.centered) {
          // Justificación centrada: el punto bueno es el segundo.
          out.pair(72, 1);
          out.pair(11, item.position.x);
          out.pair(21, item.position.y);
          out.pair(73, 2);
        }
      }
      break;

    case "point":
      out.pair(0, "POINT");
      out.pair(8, item.layer);
      out.pair(10, item.position.x);
      out.pair(20, item.position.y);
      break;
  }
}

/**
 * Escribe el dibujo como DXF de texto.
 *
 * `r12`: formato R12 (AC1009), el más antiguo y el que abren sin quejas todos
 * los programas de CAD aunque no lleve identificadores de objeto. Es el que
 * se usa para los archivos que la persona va a abrir en su CAD (la biblioteca
 * de bloques). Las polilíneas salen como POLYLINE y no se guardan las unidades
 * ($INSUNITS no existe en R12): los bloques se insertan a escala 1.
 */
export function writeDxf(drawing: Drawing, lineEnding: "\n" | "\r\n" = "\r\n", options: { r12?: boolean } = {}): string {
  const out = new Writer();
  const r12 = options.r12 === true;
  if (r12) {
    // Un R12 se lee con la página de códigos que diga $DWGCODEPAGE, no en
    // UTF-8. Se declara Windows-1252 (la de los programas en español) y lo que
    // no quepa en ella sale como \U+XXXX. Hay que guardarlo con `dxfBytes`.
    const ascii = (text: string) => text.replace(/[^\x20-\x7e\xa0-\xff]/g, (char) => `\\U+${char.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}`);
    const legacy = (item: DrawItem): DrawItem =>
      item.type === "polyline" ? { ...item, legacy: true } : item.type === "text" ? { ...item, text: ascii(item.text) } : item;
    drawing = { ...drawing, blocks: drawing.blocks.map((block) => ({ ...block, items: block.items.map(legacy) })), items: drawing.items.map(legacy) };
  }

  out.pair(0, "SECTION");
  out.pair(2, "HEADER");
  out.pair(9, "$ACADVER");
  out.pair(1, r12 ? "AC1009" : "AC1015");
  if (r12) {
    out.pair(9, "$DWGCODEPAGE");
    out.pair(3, "ANSI_1252");
    out.pair(9, "$HANDLING");
    out.pair(70, 0);
  }
  if (drawing.insUnits !== null && !r12) {
    out.pair(9, "$INSUNITS");
    out.pair(70, drawing.insUnits);
  }
  out.pair(0, "ENDSEC");

  out.pair(0, "SECTION");
  out.pair(2, "TABLES");
  if (r12) {
    // El tipo de línea que usan las capas tiene que existir.
    out.pair(0, "TABLE");
    out.pair(2, "LTYPE");
    out.pair(70, 1);
    out.pair(0, "LTYPE");
    out.pair(2, "CONTINUOUS");
    out.pair(70, 0);
    out.pair(3, "Solid line");
    out.pair(72, 65);
    out.pair(73, 0);
    out.pair(40, 0);
    out.pair(0, "ENDTAB");
  }
  out.pair(0, "TABLE");
  out.pair(2, "LAYER");
  out.pair(70, drawing.layers.length);
  for (const layer of drawing.layers) {
    out.pair(0, "LAYER");
    out.pair(2, layer.name);
    out.pair(70, 0);
    // Color negativo = capa apagada.
    out.pair(62, (layer.color ?? 7) * (layer.visible === false ? -1 : 1));
    out.pair(6, "CONTINUOUS");
  }
  out.pair(0, "ENDTAB");
  out.pair(0, "ENDSEC");

  out.pair(0, "SECTION");
  out.pair(2, "BLOCKS");
  for (const block of drawing.blocks) {
    out.pair(0, "BLOCK");
    out.pair(8, "0");
    out.pair(2, block.name);
    out.pair(70, 0);
    out.pair(10, block.base.x);
    out.pair(20, block.base.y);
    out.pair(30, 0);
    out.pair(3, block.name);
    for (const item of block.items) writeItem(out, item);
    out.pair(0, "ENDBLK");
    out.pair(8, "0");
  }
  out.pair(0, "ENDSEC");

  out.pair(0, "SECTION");
  out.pair(2, "ENTITIES");
  for (const item of drawing.items) writeItem(out, item);
  out.pair(0, "ENDSEC");
  out.pair(0, "EOF");

  return out.join(lineEnding);
}

/**
 * Bytes de un DXF R12 en Windows-1252 (la página de códigos que declara).
 * `writeDxf` con `r12` ya deja solo caracteres de esa página entre U+0000 y U+00FF.
 */
export function dxfBytes(source: string): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(source.length);
  for (let index = 0; index < source.length; index++) {
    const code = source.charCodeAt(index);
    if (code > 0xff) throw new Error("Carácter fuera de Windows-1252 en un DXF R12");
    bytes[index] = code;
  }
  return bytes;
}
