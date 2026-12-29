// Lector de archivos DXF en texto (ASCII), el formato de intercambio de AutoCAD.
//
// Un DXF es una lista de parejas «código / valor», una por cada dos líneas:
//     0        ← código 0: empieza una entidad
//     LINE     ← su tipo
//     8        ← código 8: capa
//     MUROS
//     10       ← código 10: coordenada X del primer punto
//     0.0
//     ...
// Este archivo solo LEE: convierte el texto en entidades con sus datos, sin
// interpretar todavía qué es un muro o un enchufe (eso se hace en clasificar.ts).
//
// Entidades que se leen: LINE, LWPOLYLINE, POLYLINE (con sus VERTEX), ARC,
// CIRCLE, ELLIPSE, SPLINE, INSERT (con sus ATTRIB), TEXT, MTEXT, POINT, SOLID
// y TRACE. El resto (cotas, sombreados, imágenes...) se cuenta y se ignora.

import { decodeAs } from "@/lib/presupuesto/importar/texto";

export interface Point2 {
  x: number;
  y: number;
}

/** Datos comunes a todas las entidades. */
interface EntityBase {
  layer: string;
  /**
   * `true` si la entidad está dibujada «del revés» (vector de extrusión hacia
   * abajo). Pasa al hacer simetría de bloques y arcos en AutoCAD: las
   * coordenadas X van cambiadas de signo.
   */
  mirrored: boolean;
}

export interface DxfLine extends EntityBase {
  type: "LINE";
  start: Point2;
  end: Point2;
}

export interface DxfVertex extends Point2 {
  /** Curvatura del tramo que sale de este vértice (0 = recto). */
  bulge: number;
}

export interface DxfPolyline extends EntityBase {
  type: "POLYLINE";
  vertices: DxfVertex[];
  closed: boolean;
}

export interface DxfArc extends EntityBase {
  type: "ARC";
  center: Point2;
  radius: number;
  /** Ángulos en grados, en sentido antihorario. */
  startAngle: number;
  endAngle: number;
}

export interface DxfCircle extends EntityBase {
  type: "CIRCLE";
  center: Point2;
  radius: number;
}

export interface DxfEllipse extends EntityBase {
  type: "ELLIPSE";
  center: Point2;
  /** Extremo del eje mayor, relativo al centro. */
  majorAxis: Point2;
  /** Eje menor / eje mayor. Negativo si el eje menor queda a la derecha del mayor (elipse dibujada del revés). */
  ratio: number;
  /** Parámetros de inicio y fin, en radianes (0 y 2π = elipse completa). */
  startParam: number;
  endParam: number;
}

export interface DxfInsert extends EntityBase {
  type: "INSERT";
  /** Nombre del bloque insertado. */
  name: string;
  position: Point2;
  scaleX: number;
  scaleY: number;
  /** Giro en grados. */
  rotation: number;
  /** Repeticiones en matriz (MINSERT). Lo normal es 1 × 1. */
  columns: number;
  rows: number;
  columnSpacing: number;
  rowSpacing: number;
  /** Atributos del bloque: etiqueta → valor. */
  attributes: Record<string, string>;
}

export interface DxfText extends EntityBase {
  type: "TEXT";
  /** Punto de referencia del texto. */
  position: Point2;
  text: string;
  height: number;
  /**
   * Dónde cae `position` dentro del texto: en horizontal −1 = izquierda,
   * 0 = centro, 1 = derecha; en vertical −1 = abajo, 0 = centro, 1 = arriba.
   */
  anchor: { h: -1 | 0 | 1; v: -1 | 0 | 1 };
  /** Giro del texto, en grados (sentido antihorario). */
  rotation: number;
}

export interface DxfPoint extends EntityBase {
  type: "POINT";
  position: Point2;
}

export type DxfEntity =
  | DxfLine
  | DxfPolyline
  | DxfArc
  | DxfCircle
  | DxfEllipse
  | DxfInsert
  | DxfText
  | DxfPoint;

export interface DxfBlock {
  name: string;
  /** Punto base: el que coincide con el punto de inserción. */
  base: Point2;
  entities: DxfEntity[];
  /** Piezas del bloque que no se leen y podrían ser muros. */
  unread: UnreadPiece[];
}

/** Pieza que no se sabe leer y con la que algunos programas dibujan muros. */
export interface UnreadPiece {
  type: string;
  layer: string;
}

export interface DxfLayer {
  name: string;
  /** `false` si la capa está apagada o inutilizada en el dibujo. */
  visible: boolean;
}

export interface DxfDocument {
  /** Unidades del dibujo según la cabecera ($INSUNITS). `null` si no lo dice. */
  insUnits: number | null;
  /** Versión del formato ($ACADVER), por ejemplo "AC1027". */
  version: string | null;
  layers: Map<string, DxfLayer>;
  blocks: Map<string, DxfBlock>;
  /** Entidades del espacio modelo (el dibujo en sí). */
  entities: DxfEntity[];
  /** Tipos de entidad que no se leen, con cuántas había de cada uno. */
  skipped: Record<string, number>;
  /** Piezas del dibujo (sin contar las de los bloques) que no se leen y podrían ser muros. */
  unread: UnreadPiece[];
  /** `true` si el archivo se corta antes de acabar el dibujo: falta lo que venía detrás. */
  truncated: boolean;
}

export type DxfErrorCode = "empty" | "dwg" | "binary" | "not-dxf" | "no-entities" | "truncated";

/** Error con un mensaje pensado para enseñárselo tal cual al usuario. */
export class DxfError extends Error {
  readonly code: DxfErrorCode;

  constructor(code: DxfErrorCode, message: string) {
    super(message);
    this.name = "DxfError";
    this.code = code;
  }
}

const MESSAGES: Record<DxfErrorCode, string> = {
  empty: "El archivo está vacío.",
  dwg: "Este archivo es un DWG. Ábrelo en tu programa de CAD y usa «Guardar como» → DXF.",
  binary: "Este DXF está guardado en formato binario. Guárdalo de nuevo como DXF de texto (ASCII).",
  "not-dxf": "El archivo no parece un DXF. Comprueba que lo has exportado como DXF desde tu programa de CAD.",
  "no-entities": "El DXF no tiene ningún dibujo en el espacio modelo.",
  truncated: "El archivo está cortado: se acaba antes de llegar al dibujo. Vuelve a descargarlo o a exportarlo y súbelo de nuevo.",
};

function fail(code: DxfErrorCode): never {
  throw new DxfError(code, MESSAGES[code]);
}

// ---------------------------------------------------------------------------
// De bytes a texto
// ---------------------------------------------------------------------------

/**
 * Convierte el contenido del archivo en texto. Los DXF modernos van en UTF-8;
 * los anteriores a 2007 usan la página de códigos de Windows, donde una «Ó»
 * ocupa un solo byte. Se prueba UTF-8 y, si no cuadra, la que diga la cabecera
 * (los más viejos usan la de MS-DOS) o, si no dice ninguna de esas, Windows-1252.
 */
export function decodeDxfBytes(bytes: Uint8Array): string {
  if (bytes.length === 0) fail("empty");
  // Un DWG empieza por "AC10xx"; un DXF binario, por un texto fijo.
  const head = String.fromCharCode(...bytes.subarray(0, 22));
  if (/^AC1\d\d\d/.test(head)) fail("dwg");
  if (head.startsWith("AutoCAD Binary DXF")) fail("binary");
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    const text = new TextDecoder("windows-1252").decode(bytes);
    const page = /\$DWGCODEPAGE\s+3\s+(?:dos|cp|ibm)[_-]?(850|437)\b/i.exec(text)?.[1];
    return page ? decodeAs(bytes, page === "850" ? "cp850" : "cp437") : text;
  }
}

// ---------------------------------------------------------------------------
// Parejas código / valor
// ---------------------------------------------------------------------------

interface Pair {
  code: number;
  value: string;
}

function readPairs(text: string): Pair[] {
  if (text.trim() === "") fail("empty");
  if (/^AC1\d\d\d/.test(text)) fail("dwg");
  if (text.startsWith("AutoCAD Binary DXF")) fail("binary");

  const lines = text.split(/\r\n|\r|\n/);
  const pairs: Pair[] = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const rawCode = lines[i].trim();
    // Líneas en blanco sueltas al final del archivo.
    if (rawCode === "" && lines.slice(i).every((line) => line.trim() === "")) break;
    if (!/^-?\d+$/.test(rawCode)) fail("not-dxf");
    pairs.push({ code: Number(rawCode), value: lines[i + 1].trim() });
  }
  if (pairs.length === 0 || pairs[0].code !== 0) fail("not-dxf");
  return pairs;
}

function toNumber(value: string): number {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

// ---------------------------------------------------------------------------
// Texto de TEXT y MTEXT
// ---------------------------------------------------------------------------

/** Sustituye los códigos especiales de los textos: %%d (°), \U+00F3 (ó)... */
function decodeTextCodes(raw: string): string {
  return raw
    .replace(/\\U\+([0-9A-Fa-f]{4})/g, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)))
    .replace(/%%[dD]/g, "°")
    .replace(/%%[pP]/g, "±")
    .replace(/%%[cC]/g, "Ø")
    .replace(/%%[uUoOkK]/g, "");
}

/** Quita el formato de un MTEXT ({\fArial;...}, \P, \pxqc;, \A1;...) y deja solo el texto. */
function stripMtextFormat(raw: string): string {
  return raw
    .replace(/\\p[^;\\]*;/g, "") // párrafo centrado, sangrías... (con «p» minúscula)
    .replace(/\\[Pp]/g, " ") // salto de línea
    .replace(/\\~/g, " ") // espacio duro
    .replace(/\\[ACFHQTWfacfhqtw][^;\\]*;/g, "") // \fArial|b0; \H2.5; \C1; ...
    .replace(/\\S([^;^/#]*)[\^/#]([^;]*);/g, "$1/$2") // fracciones apiladas
    .replace(/\\[LlOoKk]/g, "") // subrayados y tachados
    .replace(/\\([\\{}])/g, "$1") // caracteres escapados
    .replace(/[{}]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

// ---------------------------------------------------------------------------
// Entidades
// ---------------------------------------------------------------------------

/** Lector que avanza por la lista de parejas. */
class Cursor {
  position = 0;

  constructor(private readonly pairs: Pair[]) {}

  get done(): boolean {
    return this.position >= this.pairs.length;
  }

  peek(): Pair {
    return this.pairs[this.position];
  }

  next(): Pair {
    return this.pairs[this.position++];
  }

  /** Lee las parejas de la entidad actual: hasta el siguiente código 0. */
  body(): Pair[] {
    const start = this.position;
    while (!this.done && this.peek().code !== 0) this.position++;
    return this.pairs.slice(start, this.position);
  }
}

function field(body: Pair[], code: number): string | undefined {
  for (const pair of body) if (pair.code === code) return pair.value;
  return undefined;
}

function num(body: Pair[], code: number, fallback = 0): number {
  const value = field(body, code);
  return value === undefined ? fallback : toNumber(value);
}

function base(body: Pair[]): EntityBase {
  return { layer: field(body, 8) ?? "0", mirrored: num(body, 230, 1) < 0 };
}

/** Entidades que no forman parte del dibujo visible en planta. */
function isHidden(body: Pair[]): boolean {
  // 67 = 1: espacio papel (presentaciones). 60 = 1: entidad invisible.
  return num(body, 67) === 1 || num(body, 60) === 1;
}

const VERTEX_SPLINE_FRAME = 16;
const POLYLINE_CLOSED = 1;
const POLYLINE_MESH = 16 | 64;

/** Líneas múltiples, muros de programas de arquitectura (sueltos o como objeto sin traducir) y sólidos. */
const MAYBE_WALL = /^(MLINE|AEC\w*|ACAD_PROXY_ENTITY|3DSOLID)$/;

/** Lo que se va dejando sin leer: cuántas piezas de cada tipo y cuáles podrían ser muros. */
interface Skipped {
  counts: Record<string, number>;
  unread: UnreadPiece[];
}

/**
 * Lee una entidad a partir de su tipo y sus parejas. Devuelve `null` si es un
 * tipo que no se usa o si está oculta.
 */
function readEntity(type: string, body: Pair[], cursor: Cursor, skipped: Skipped): DxfEntity | null {
  const hidden = isHidden(body);

  switch (type) {
    case "LINE":
      if (hidden) return null;
      return {
        type: "LINE",
        ...base(body),
        // Una LINE siempre va en coordenadas del dibujo, nunca reflejada.
        mirrored: false,
        start: { x: num(body, 10), y: num(body, 20) },
        end: { x: num(body, 11), y: num(body, 21) },
      };

    case "LWPOLYLINE": {
      if (hidden) return null;
      const vertices: DxfVertex[] = [];
      for (const pair of body) {
        if (pair.code === 10) vertices.push({ x: toNumber(pair.value), y: 0, bulge: 0 });
        else if (pair.code === 20 && vertices.length > 0) vertices[vertices.length - 1].y = toNumber(pair.value);
        else if (pair.code === 42 && vertices.length > 0) vertices[vertices.length - 1].bulge = toNumber(pair.value);
      }
      if (vertices.length < 2) return null;
      return { type: "POLYLINE", ...base(body), vertices, closed: (num(body, 70) & POLYLINE_CLOSED) !== 0 };
    }

    case "POLYLINE": {
      // Polilínea antigua: los vértices vienen detrás, como entidades VERTEX, hasta SEQEND.
      const flags = num(body, 70);
      const vertices: DxfVertex[] = [];
      while (!cursor.done) {
        const head = cursor.peek();
        if (head.code !== 0 || (head.value !== "VERTEX" && head.value !== "SEQEND")) break;
        cursor.next();
        const vertexBody = cursor.body();
        if (head.value === "SEQEND") break;
        if ((num(vertexBody, 70) & VERTEX_SPLINE_FRAME) !== 0) continue;
        vertices.push({ x: num(vertexBody, 10), y: num(vertexBody, 20), bulge: num(vertexBody, 42) });
      }
      if (hidden || (flags & POLYLINE_MESH) !== 0 || vertices.length < 2) return null;
      return { type: "POLYLINE", ...base(body), vertices, closed: (flags & POLYLINE_CLOSED) !== 0 };
    }

    case "ARC":
      if (hidden) return null;
      return {
        type: "ARC",
        ...base(body),
        center: { x: num(body, 10), y: num(body, 20) },
        radius: num(body, 40),
        startAngle: num(body, 50),
        endAngle: num(body, 51),
      };

    case "CIRCLE":
      if (hidden) return null;
      return { type: "CIRCLE", ...base(body), center: { x: num(body, 10), y: num(body, 20) }, radius: num(body, 40) };

    case "ELLIPSE":
      if (hidden) return null;
      return {
        type: "ELLIPSE",
        ...base(body),
        // Una ELLIPSE va en coordenadas del dibujo. Dibujada del revés solo cambia
        // hacia dónde queda el eje menor: el arco se recorre en sentido horario.
        mirrored: false,
        center: { x: num(body, 10), y: num(body, 20) },
        majorAxis: { x: num(body, 11), y: num(body, 21) },
        ratio: num(body, 40, 1) * (base(body).mirrored ? -1 : 1),
        startParam: num(body, 41, 0),
        endParam: num(body, 42, Math.PI * 2),
      };

    case "SPLINE": {
      if (hidden) return null;
      // Aproximación suficiente para un plano: la polilínea que une los puntos
      // de ajuste (o, si no hay, los puntos de control).
      const control: Point2[] = [];
      const fit: Point2[] = [];
      for (const pair of body) {
        if (pair.code === 10) control.push({ x: toNumber(pair.value), y: 0 });
        else if (pair.code === 20 && control.length > 0) control[control.length - 1].y = toNumber(pair.value);
        else if (pair.code === 11) fit.push({ x: toNumber(pair.value), y: 0 });
        else if (pair.code === 21 && fit.length > 0) fit[fit.length - 1].y = toNumber(pair.value);
      }
      const points = fit.length >= 2 ? fit : control;
      if (points.length < 2) return null;
      return {
        type: "POLYLINE",
        ...base(body),
        // Una SPLINE va en coordenadas del dibujo.
        mirrored: false,
        vertices: points.map((point) => ({ ...point, bulge: 0 })),
        closed: (num(body, 70) & 1) !== 0,
      };
    }

    case "SOLID":
    case "TRACE": {
      if (hidden) return null;
      // Relleno de 3 o 4 esquinas. Las dos últimas van cruzadas en el archivo.
      const corners: Point2[] = [
        { x: num(body, 10), y: num(body, 20) },
        { x: num(body, 11), y: num(body, 21) },
      ];
      const third = { x: num(body, 12), y: num(body, 22) };
      const fourth = { x: num(body, 13, third.x), y: num(body, 23, third.y) };
      if (fourth.x !== third.x || fourth.y !== third.y) corners.push(fourth);
      corners.push(third);
      return { type: "POLYLINE", ...base(body), vertices: corners.map((point) => ({ ...point, bulge: 0 })), closed: true };
    }

    case "INSERT": {
      const attributes: Record<string, string> = {};
      if (num(body, 66) === 1) {
        // Atributos del bloque: entidades ATTRIB hasta SEQEND.
        while (!cursor.done) {
          const head = cursor.peek();
          if (head.code !== 0 || (head.value !== "ATTRIB" && head.value !== "SEQEND")) break;
          cursor.next();
          const attributeBody = cursor.body();
          if (head.value === "SEQEND") break;
          const tag = field(attributeBody, 2);
          if (tag) attributes[tag] = decodeTextCodes(field(attributeBody, 1) ?? "");
        }
      }
      const name = field(body, 2);
      if (hidden || !name) return null;
      return {
        type: "INSERT",
        ...base(body),
        name,
        position: { x: num(body, 10), y: num(body, 20) },
        scaleX: num(body, 41, 1) || 1,
        scaleY: num(body, 42, 1) || 1,
        rotation: num(body, 50),
        columns: Math.max(1, Math.round(num(body, 70, 1))),
        rows: Math.max(1, Math.round(num(body, 71, 1))),
        columnSpacing: num(body, 44),
        rowSpacing: num(body, 45),
        attributes,
      };
    }

    case "TEXT": {
      if (hidden) return null;
      const text = decodeTextCodes(field(body, 1) ?? "").trim();
      if (text === "") return null;
      // Con justificación distinta de la de por defecto, el punto bueno es el segundo (11, 21).
      const horizontal = num(body, 72);
      const vertical = num(body, 73);
      const aligned = (horizontal !== 0 || vertical !== 0) && field(body, 11) !== undefined;
      return {
        type: "TEXT",
        ...base(body),
        position: aligned ? { x: num(body, 11), y: num(body, 21) } : { x: num(body, 10), y: num(body, 20) },
        text,
        height: num(body, 40, 1),
        anchor: {
          h: !aligned || horizontal === 0 ? -1 : horizontal === 2 ? 1 : 0,
          v: !aligned || vertical <= 1 ? -1 : vertical === 2 ? 0 : 1,
        },
        rotation: num(body, 50),
      };
    }

    case "MTEXT": {
      if (hidden) return null;
      // El texto largo viene troceado: varios códigos 3 y, al final, un código 1.
      let raw = "";
      for (const pair of body) if (pair.code === 3 || pair.code === 1) raw += pair.value;
      const text = stripMtextFormat(decodeTextCodes(raw));
      if (text === "") return null;
      // 71 = punto de anclaje, del 1 (arriba a la izquierda) al 9 (abajo a la derecha).
      const attachment = Math.min(9, Math.max(1, Math.round(num(body, 71, 1))));
      return {
        type: "TEXT",
        ...base(body),
        // Un MTEXT va en coordenadas del dibujo.
        mirrored: false,
        position: { x: num(body, 10), y: num(body, 20) },
        text,
        height: num(body, 40, 1),
        anchor: {
          h: (((attachment - 1) % 3) - 1) as -1 | 0 | 1,
          v: (1 - Math.floor((attachment - 1) / 3)) as -1 | 0 | 1,
        },
        // El giro viene como vector de dirección (11, 21) o como ángulo (50). La
        // referencia de DXF dice que el ángulo va en radianes, pero los archivos
        // reales lo llevan en grados.
        rotation: field(body, 11) !== undefined ? (Math.atan2(num(body, 21), num(body, 11, 1)) * 180) / Math.PI : num(body, 50),
      };
    }

    case "POINT":
      if (hidden) return null;
      return { type: "POINT", ...base(body), mirrored: false, position: { x: num(body, 10), y: num(body, 20) } };

    default:
      if (hidden) return null;
      skipped.counts[type] = (skipped.counts[type] ?? 0) + 1;
      if (MAYBE_WALL.test(type)) skipped.unread.push({ type, layer: base(body).layer });
      return null;
  }
}

/** Lee entidades seguidas hasta encontrar uno de los tipos de `stopAt`. */
function readEntities(cursor: Cursor, stopAt: ReadonlySet<string>, skipped: Skipped): DxfEntity[] {
  const entities: DxfEntity[] = [];
  while (!cursor.done) {
    const head = cursor.peek();
    if (head.code !== 0) {
      cursor.next();
      continue;
    }
    if (stopAt.has(head.value)) break;
    cursor.next();
    const body = cursor.body();
    const entity = readEntity(head.value, body, cursor, skipped);
    // En un archivo cortado, a la última pieza le faltan datos: no se usa.
    if (entity && !cursor.done) entities.push(entity);
  }
  return entities;
}

// ---------------------------------------------------------------------------
// Secciones del archivo
// ---------------------------------------------------------------------------

const END_OF_SECTION = new Set(["ENDSEC", "EOF"]);
const END_OF_BLOCK = new Set(["ENDBLK", "ENDSEC", "EOF"]);

/** Capas apagadas (color negativo) o inutilizadas (bit 1 de las marcas). */
function readLayer(body: Pair[]): DxfLayer | null {
  const name = field(body, 2);
  if (!name) return null;
  const frozen = (num(body, 70) & 1) !== 0;
  const off = num(body, 62, 7) < 0;
  return { name, visible: !frozen && !off };
}

/**
 * Lee un DXF de texto y devuelve su contenido. Lanza `DxfError` si el archivo
 * no es un DXF de texto o no tiene dibujo.
 */
export function parseDxf(text: string): DxfDocument {
  // Algunos programas guardan una marca invisible (BOM) al principio.
  const pairs = readPairs(text.replace(/^﻿/, ""));
  const cursor = new Cursor(pairs);
  const document: DxfDocument = {
    insUnits: null,
    version: null,
    layers: new Map(),
    blocks: new Map(),
    entities: [],
    skipped: {},
    unread: [],
    truncated: false,
  };
  let sawSection = false;
  let sawEntities = false;

  while (!cursor.done) {
    const pair = cursor.next();
    if (pair.code !== 0 || pair.value !== "SECTION") continue;
    const name = cursor.done ? "" : cursor.next().value;
    sawSection = true;

    if (name === "HEADER") {
      while (!cursor.done && !(cursor.peek().code === 0 && END_OF_SECTION.has(cursor.peek().value))) {
        const variable = cursor.next();
        if (variable.code !== 9 || cursor.done) continue;
        if (variable.value === "$INSUNITS") document.insUnits = toNumber(cursor.peek().value);
        else if (variable.value === "$ACADVER") document.version = cursor.peek().value;
      }
    } else if (name === "TABLES") {
      while (!cursor.done && !(cursor.peek().code === 0 && END_OF_SECTION.has(cursor.peek().value))) {
        const head = cursor.next();
        if (head.code !== 0 || head.value !== "LAYER") continue;
        const layer = readLayer(cursor.body());
        if (layer) document.layers.set(layer.name, layer);
      }
    } else if (name === "BLOCKS") {
      while (!cursor.done && !(cursor.peek().code === 0 && END_OF_SECTION.has(cursor.peek().value))) {
        const head = cursor.next();
        if (head.code !== 0 || head.value !== "BLOCK") continue;
        const body = cursor.body();
        const blockName = field(body, 2) ?? "";
        const unread: UnreadPiece[] = [];
        const entities = readEntities(cursor, END_OF_BLOCK, { counts: document.skipped, unread });
        if (blockName !== "") {
          document.blocks.set(blockName, {
            name: blockName,
            base: { x: num(body, 10), y: num(body, 20) },
            entities,
            unread,
          });
        }
      }
    } else if (name === "ENTITIES") {
      document.entities = readEntities(cursor, END_OF_SECTION, { counts: document.skipped, unread: document.unread });
      sawEntities = true;
      // Lo que va detrás del dibujo (objetos, vista en miniatura) no se usa: da igual si falta.
      document.truncated = cursor.done;
    }
  }
  if (!sawEntities) document.truncated = pairs[pairs.length - 1].value !== "EOF";

  if (!sawSection) fail("not-dxf");
  if (document.entities.length === 0) fail(document.truncated ? "truncated" : "no-entities");
  return document;
}
