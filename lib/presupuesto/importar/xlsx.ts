// Leer las hojas de un Excel (.xlsx) sin librerías: un .xlsx es un ZIP con
// archivos XML dentro. Solo hace falta el texto y los números de las celdas
// (no formatos, fórmulas ni gráficos). Para descomprimir se usa el
// DecompressionStream del navegador.

/** Celda: texto o número (los números de Excel llegan ya como número, con su punto decimal). */
export type Cell = string | number;

export interface Sheet {
  name: string;
  rows: Cell[][];
}

export class SpreadsheetError extends Error {}

/** ¿Es un Excel antiguo (.xls)? Esos no se leen: hay que guardarlos como .xlsx o .csv. */
export function isLegacyExcel(bytes: Uint8Array): boolean {
  return bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0;
}

export function isZip(bytes: Uint8Array): boolean {
  return bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}

// ---------------------------------------------------------------------------
// ZIP
// ---------------------------------------------------------------------------

interface ZipEntry {
  name: string;
  method: number;
  compressedSize: number;
  localOffset: number;
}

function zipEntries(bytes: Uint8Array): Map<string, ZipEntry> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // El directorio central lo señala el registro final, que está en los últimos 64 KB
  let end = -1;
  for (let index = bytes.length - 22; index >= Math.max(0, bytes.length - 65_557); index -= 1) {
    if (view.getUint32(index, true) === 0x06054b50) {
      end = index;
      break;
    }
  }
  if (end < 0) throw new SpreadsheetError("El archivo no es un Excel válido (está incompleto o dañado).");
  const count = view.getUint16(end + 10, true);
  let offset = view.getUint32(end + 16, true);
  if (offset === 0xffffffff) throw new SpreadsheetError("El archivo es demasiado grande para leerlo aquí.");
  const entries = new Map<string, ZipEntry>();
  const decoder = new TextDecoder();
  for (let index = 0; index < count; index += 1) {
    if (offset + 46 > bytes.length || view.getUint32(offset, true) !== 0x02014b50) throw new SpreadsheetError("El archivo no es un Excel válido (está dañado).");
    const method = view.getUint16(offset + 10, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);
    const name = decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLength));
    entries.set(name.replace(/^\/+/, ""), { name, method, compressedSize, localOffset });
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Hay programas que escriben las etiquetas con prefijo (`<x:worksheet>`, `<x:row>`): se quita el de la primera para leerlas igual. */
function withoutPrefix(xml: string): string {
  const prefix = /<([A-Za-z_][\w.-]*):(?:workbook|worksheet|sst|Relationships)\b/.exec(xml)?.[1];
  return prefix ? xml.replaceAll(`<${prefix}:`, "<").replaceAll(`</${prefix}:`, "</") : xml;
}

async function readEntry(bytes: Uint8Array, entry: ZipEntry): Promise<string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const at = entry.localOffset;
  if (view.getUint32(at, true) !== 0x04034b50) throw new SpreadsheetError("El archivo no es un Excel válido (está dañado).");
  const start = at + 30 + view.getUint16(at + 26, true) + view.getUint16(at + 28, true);
  const raw = bytes.subarray(start, start + entry.compressedSize);
  if (entry.method === 0) return new TextDecoder().decode(raw);
  if (entry.method !== 8) throw new SpreadsheetError("El Excel usa una compresión que no se puede leer aquí. Guárdalo otra vez como .xlsx o como .csv.");
  return new TextDecoder().decode(await inflate(raw));
}

// ---------------------------------------------------------------------------
// XML
// ---------------------------------------------------------------------------

/** Texto de un nodo XML: entidades y los _xHHHH_ con los que Excel guarda caracteres de control. */
export function xmlText(value: string): string {
  return value
    .replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_, entity: string) => {
      if (entity[0] === "#") {
        const code = entity[1] === "x" ? Number.parseInt(entity.slice(2), 16) : Number.parseInt(entity.slice(1), 10);
        return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
      }
      return { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }[entity] ?? "";
    })
    .replace(/_x([0-9a-fA-F]{4})_/g, (_, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return code === 0x0d || code === 0x0a || code === 0x09 ? " " : String.fromCharCode(code);
    });
}

const attribute = (tag: string, name: string): string | null => {
  const match = new RegExp(`\\s${name}="([^"]*)"`).exec(tag);
  return match ? xmlText(match[1]) : null;
};

/** Texto de un <si> o un <is>: todos sus <t>, sin la guía fonética (<rPh>). */
function richText(xml: string): string {
  const clean = xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, "");
  let text = "";
  for (const match of clean.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>|<t(?:\s[^>]*)?\/>/g)) text += xmlText(match[1] ?? "");
  return text;
}

function sharedStrings(xml: string): string[] {
  return [...xml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>|<si\b[^>]*\/>/g)].map((match) => richText(match[1] ?? ""));
}

/** Número de columna (desde 0) de una referencia como «AB12». */
function columnIndex(reference: string): number {
  let index = 0;
  for (const char of reference) {
    const code = char.charCodeAt(0);
    if (code < 65 || code > 90) break;
    index = index * 26 + (code - 64);
  }
  return index - 1;
}

const MAX_ROWS = 100_000;
const MAX_COLUMNS = 60;

function sheetRows(xml: string, strings: string[]): Cell[][] {
  const rows: Cell[][] = [];
  const data = /<sheetData\b[^>]*>([\s\S]*)<\/sheetData>/.exec(xml)?.[1] ?? "";
  for (const rowMatch of data.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    if (rows.length >= MAX_ROWS) break;
    const rowNumber = Number(attribute(rowMatch[1], "r"));
    const target = Number.isInteger(rowNumber) && rowNumber > 0 ? rowNumber - 1 : rows.length;
    const row: Cell[] = [];
    let next = 0;
    for (const cellMatch of (rowMatch[2] ?? "").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const head = cellMatch[1];
      const body = cellMatch[2] ?? "";
      const reference = attribute(head, "r");
      const column = reference ? columnIndex(reference) : next;
      next = column + 1;
      if (column < 0 || column >= MAX_COLUMNS) continue;
      const type = attribute(head, "t") ?? "n";
      const raw = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
      let value: Cell = "";
      if (type === "s") value = raw !== undefined ? (strings[Number(raw)] ?? "") : "";
      else if (type === "inlineStr") value = richText(/<is>([\s\S]*?)<\/is>/.exec(body)?.[1] ?? "");
      else if (type === "str" || type === "e" || type === "d") value = raw !== undefined ? xmlText(raw) : "";
      else if (type === "b") value = raw === "1" ? "VERDADERO" : "FALSO";
      else if (raw !== undefined) {
        const number = Number(raw);
        value = Number.isFinite(number) ? number : xmlText(raw);
      }
      row[column] = typeof value === "string" ? value.trim() : value;
    }
    for (let index = 0; index < row.length; index += 1) if (row[index] === undefined) row[index] = "";
    // Las filas vacías se quitan, pero se respeta el orden
    if (row.some((cell) => cell !== "")) rows[target] = row;
  }
  return rows.filter((row) => row !== undefined);
}

/** Hojas de un .xlsx con sus celdas. */
export async function readXlsx(bytes: Uint8Array): Promise<Sheet[]> {
  if (isLegacyExcel(bytes)) throw new SpreadsheetError("Es un Excel antiguo (.xls). Ábrelo en Excel y guárdalo como .xlsx o como CSV.");
  if (!isZip(bytes)) throw new SpreadsheetError("El archivo no es un Excel (.xlsx).");
  const entries = zipEntries(bytes);
  const read = async (name: string) => {
    const entry = entries.get(name);
    return entry ? withoutPrefix(await readEntry(bytes, entry)) : null;
  };
  const workbook = await read("xl/workbook.xml");
  if (workbook === null) {
    if (entries.has("content.xml")) throw new SpreadsheetError("Es una hoja de LibreOffice (.ods). Guárdala como .xlsx o como CSV.");
    throw new SpreadsheetError("El archivo no es un Excel (.xlsx).");
  }
  const relations = (await read("xl/_rels/workbook.xml.rels")) ?? "";
  const targets = new Map<string, string>();
  for (const match of relations.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = attribute(match[0], "Id");
    const target = attribute(match[0], "Target");
    if (id && target) targets.set(id, target.startsWith("/") ? target.slice(1) : `xl/${target}`.replace(/\/\.\//g, "/"));
  }
  const strings = sharedStrings((await read("xl/sharedStrings.xml")) ?? "");
  const sheets: Sheet[] = [];
  for (const match of workbook.matchAll(/<sheet\b[^>]*>/g)) {
    const name = attribute(match[0], "name") ?? `Hoja ${sheets.length + 1}`;
    const id = attribute(match[0], "r:id") ?? /\sr:id="([^"]*)"|\s\w+:id="([^"]*)"/.exec(match[0])?.slice(1).find(Boolean) ?? null;
    const path = (id && targets.get(id)) ?? `xl/worksheets/sheet${sheets.length + 1}.xml`;
    const xml = await read(path);
    if (xml === null) continue;
    sheets.push({ name, rows: sheetRows(xml, strings) });
  }
  if (sheets.length === 0) throw new SpreadsheetError("El Excel no tiene hojas con datos.");
  return sheets;
}
