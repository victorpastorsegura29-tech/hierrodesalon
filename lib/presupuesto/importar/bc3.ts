// Leer una base de precios o tarifa en formato FIEBDC-3 (.bc3), el estándar
// de intercambio de presupuestos de obra en España. Solo hacen falta los
// conceptos (~C: código, unidad, resumen, precio y tipo), sus textos (~T) y,
// para saber a qué capítulo pertenece cada uno, las descomposiciones (~D) de
// los capítulos. El resto de registros (mediciones, pliegos, BIM...) se
// ignora.
//
// Formato: cada registro empieza por «~» y acaba donde empieza el siguiente
// (puede ocupar varias líneas); los campos van separados por «|» y los
// subcampos por «\». Los códigos de capítulo acaban en «#» (y el raíz, en «##»).

import { decodeBytes, type Charset } from "./texto";

export interface Bc3Concept {
  code: string;
  unit: string;
  summary: string;
  /** Primer precio del concepto (si trae varios, el primero). */
  price: number | null;
  /** Tipo FIEBDC: 0 sin clasificar, 1 mano de obra, 2 maquinaria, 3 materiales... */
  type: string;
  /** Texto largo (~T), si lo hay. */
  text: string;
  /** Resumen del capítulo en el que está, si se sabe. */
  chapter: string;
  /** Tiene descomposición (es una partida de obra con sus precios dentro). */
  composite: boolean;
}

export interface Bc3File {
  /** Título del archivo (cabecera del ~V) o del capítulo raíz. */
  title: string;
  /** Programa que lo hizo. */
  program: string;
  charset: Charset;
  concepts: Bc3Concept[];
}

const CHARSETS: Record<string, Charset> = { "850": "cp850", "437": "cp437", ANSI: "windows-1252", "1252": "windows-1252", "UTF-8": "utf-8", UTF8: "utf-8" };

/** Juego de caracteres que declara el registro ~V (campo 5), leyendo el principio del archivo como latin-1 (es ASCII). */
function declaredCharset(bytes: Uint8Array): Charset | null {
  const head = new TextDecoder("windows-1252").decode(bytes.subarray(0, 4096));
  const record = /~V\|([^~]*)/.exec(head)?.[1];
  if (!record) return null;
  const field = (record.split("|")[4] ?? "").trim().toUpperCase();
  return CHARSETS[field] ?? null;
}

/** Número de un campo BC3 (punto decimal; se admite coma si no hay punto). */
function bc3Number(value: string): number | null {
  const text = value.trim();
  if (text === "") return null;
  const normalized = text.includes(".") ? text.replace(/,/g, "") : text.replace(",", ".");
  if (!/^-?\d*\.?\d+(e[-+]?\d+)?$/i.test(normalized)) return null;
  const number = Number(normalized);
  return Number.isFinite(number) ? number : null;
}

const normalizeCode = (code: string) => code.trim().replace(/#+$/, "").toUpperCase();
const cleanLine = (value: string) => value.replace(/[\r\n]+/g, " ").replace(/\s+/g, " ").trim();

export function parseBc3(bytes: Uint8Array): Bc3File {
  const declared = declaredCharset(bytes);
  // Sin juego declarado, la norma dice 850; en la práctica casi todos son ANSI: se decide por el texto
  const { text, charset } = decodeBytes(bytes, declared);
  const concepts = new Map<string, Bc3Concept & { chapterCode: boolean }>();
  const texts = new Map<string, string>();
  const children = new Map<string, string[]>();
  let title = "";
  let rootTitle = "";
  let program = "";

  for (const raw of text.split("~")) {
    if (raw.length < 2 || raw[1] !== "|") continue;
    const kind = raw[0].toUpperCase();
    const fields = raw.slice(2).split("|");
    if (kind === "V") {
      program = cleanLine(fields[2] ?? "");
      title = cleanLine((fields[3] ?? "").split("\\")[0] ?? "");
    } else if (kind === "C") {
      const codes = (fields[0] ?? "").split("\\").map((code) => code.trim()).filter(Boolean);
      if (codes.length === 0) continue;
      const original = codes[0];
      const code = normalizeCode(original);
      if (code === "") continue;
      const price = (fields[3] ?? "").split("\\").map(bc3Number).find((value) => value !== null) ?? null;
      concepts.set(code, {
        code: original.replace(/#+$/, ""),
        unit: cleanLine(fields[1] ?? ""),
        summary: cleanLine(fields[2] ?? ""),
        price,
        type: cleanLine(fields[5] ?? ""),
        text: "",
        chapter: "",
        composite: false,
        chapterCode: original.endsWith("#"),
      });
      if (original.endsWith("##") && rootTitle === "") rootTitle = cleanLine(fields[2] ?? "");
    } else if (kind === "T") {
      const code = normalizeCode(fields[0] ?? "");
      if (code !== "") texts.set(code, cleanLine(fields[1] ?? ""));
    } else if (kind === "D") {
      const parent = normalizeCode(fields[0] ?? "");
      if (parent === "") continue;
      // Campo 2: grupos de hijo \ factor \ rendimiento; campo 3 (versiones nuevas): grupos de cuatro, con los porcentajes
      const three = (fields[1] ?? "").split("\\");
      const four = (fields[2] ?? "").split("\\");
      const list = children.get(parent) ?? [];
      for (let index = 0; index < three.length; index += 3) if (three[index]?.trim()) list.push(normalizeCode(three[index]));
      for (let index = 0; index < four.length; index += 4) if (four[index]?.trim()) list.push(normalizeCode(four[index]));
      children.set(parent, list);
    }
  }

  // Capítulo de cada concepto: el resumen del capítulo más cercano que lo contiene
  for (const [parent, list] of children) {
    const owner = concepts.get(parent);
    if (!owner) continue;
    if (!owner.chapterCode) {
      owner.composite = list.length > 0;
      continue;
    }
    for (const child of list) {
      const concept = concepts.get(child);
      if (concept && concept.chapter === "" && !concept.chapterCode) concept.chapter = owner.summary;
    }
  }

  const result: Bc3Concept[] = [];
  for (const [code, concept] of concepts) {
    if (concept.chapterCode) continue;
    const longText = texts.get(code) ?? "";
    result.push({ code: concept.code, unit: concept.unit, summary: concept.summary, price: concept.price, type: concept.type, text: longText, chapter: concept.chapter, composite: concept.composite });
  }
  return { title: title || rootTitle, program, charset, concepts: result };
}

/** ¿Parece un BC3? (Empieza, tras espacios o BOM, por un registro ~V o ~K o ~C.) */
export function looksLikeBc3(bytes: Uint8Array): boolean {
  const head = new TextDecoder("windows-1252").decode(bytes.subarray(0, 512)).replace(/^[\uFEFF\u00EF\u00BB\u00BF\s]+/, "");
  return /^~[VKC]\|/i.test(head);
}
