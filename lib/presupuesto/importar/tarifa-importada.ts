// Tarifa importada (de un almacén o un fabricante): la lista de artículos con
// su precio de tarifa, el descuento del instalador y de qué archivo salió.
// Aquí se pasan a esa forma las filas de un Excel o CSV (adivinando qué
// columna es cada cosa, que el instalador puede corregir) y los conceptos de
// un BC3. El precio de compra de cada artículo es el de tarifa menos el
// descuento; el de venta, el de compra más el margen del catálogo.

import { guessFamily, saleFromCost, searchText, unitFromText, unitLot, type CatalogFamily } from "../catalogo";
import type { BudgetUnit } from "../presupuesto";
import type { Bc3File } from "./bc3";
import type { Cell } from "./xlsx";

export type ImportFormat = "bc3" | "xlsx" | "csv";

export interface ImportedItem {
  /** Referencia del fabricante o del almacén. */
  code: string;
  description: string;
  unit: BudgetUnit;
  /** Precio de tarifa por unidad (ya dividido si la tarifa lo da por 100 o por 1.000), sin IVA ni descuento. */
  listPrice: number;
  /** Familia, marca o capítulo que trae la tarifa (ayuda a buscar). */
  group: string;
  /** Descuento de esta línea, si la tarifa lo trae; si no, vale el de la tarifa. */
  discountPercent: number | null;
  family: CatalogFamily;
}

export interface TariffMeta {
  id: string;
  /** Nombre que le da el instalador (por defecto, el del archivo). */
  name: string;
  fileName: string;
  format: ImportFormat;
  importedAt: string;
  /** Descuento sobre el precio de tarifa, en %. */
  discountPercent: number;
  count: number;
}

export interface ImportedTariff extends TariffMeta {
  items: ImportedItem[];
}

export const MAX_TARIFF_ITEMS = 60_000;
export const MAX_TARIFFS = 10;

const cents4 = (value: number) => Math.round(value * 10_000) / 10_000;

/** Precio de compra de un artículo de tarifa con el descuento (el suyo o el de la tarifa). */
export function netCost(item: Pick<ImportedItem, "listPrice" | "discountPercent">, tariffDiscount: number): number {
  const discount = item.discountPercent ?? tariffDiscount;
  return cents4(item.listPrice * (1 - Math.min(100, Math.max(0, discount)) / 100));
}

/** Precio de venta de un artículo de tarifa con el descuento y el margen. */
export function importedSale(item: Pick<ImportedItem, "listPrice" | "discountPercent">, tariffDiscount: number, marginPercent: number): number {
  return saleFromCost(netCost(item, tariffDiscount), marginPercent);
}

export function newTariffId(): string {
  return `tarifa-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

/** Nombre de la tarifa a partir del archivo: sin extensión y sin guiones bajos. */
export function tariffNameFromFile(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, "").replace(/[_]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 60) || "Tarifa";
}

// ---------------------------------------------------------------------------
// Números
// ---------------------------------------------------------------------------

export type DecimalStyle = "comma" | "dot";

/**
 * Cómo se escriben los decimales en una columna de texto. En español «1.234»
 * son mil doscientos treinta y cuatro y «12,50» lleva coma decimal; un CSV de
 * otro programa puede traer «12.50». Se mira toda la columna: con alguna coma
 * decimal, es coma; con algún punto que solo puede ser decimal (0.45, 12.5,
 * 3.1416), es punto; si no, coma (el punto sería de miles).
 */
export function decimalStyle(values: ReadonlyArray<Cell>): DecimalStyle {
  let dot = false;
  for (const value of values) {
    if (typeof value !== "string") continue;
    const text = value.replace(/[^\d.,-]/g, "");
    const lastComma = text.lastIndexOf(",");
    const lastDot = text.lastIndexOf(".");
    if (lastComma > lastDot) {
      if (lastDot >= 0 || /,\d{1,2}$/.test(text) || /,\d{4,}$/.test(text)) return "comma";
    } else if (lastDot > lastComma) {
      const single = (text.match(/\./g) ?? []).length === 1;
      if (lastComma >= 0 || /^-?0\./.test(text) || !/\.\d{3}$/.test(text) || (single && /^-?\d{4,}\./.test(text))) dot = true;
    }
  }
  return dot ? "dot" : "comma";
}

/** Importe de una celda: número tal cual; texto con «€», espacios y separadores de miles. null si no es un número. */
export function parseMoney(value: Cell, style: DecimalStyle = "comma"): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  let text = value.replace(/[€\s\u00a0]|eur(os)?/gi, "");
  if (text === "" || !/\d/.test(text)) return null;
  if (style === "comma") text = text.replace(/\./g, "").replace(",", ".");
  else text = text.replace(/,/g, "");
  if (!/^-?\d*\.?\d+$/.test(text)) return null;
  const number = Number(text);
  return Number.isFinite(number) ? number : null;
}

/** «Precio por»: 1, 100 (C, cien) o 1.000 (M, mil). */
export function parsePer(value: Cell): number | null {
  if (typeof value === "number") return value > 0 && value <= 100_000 ? value : null;
  // «m» en minúscula es metro; «M», mil
  if (/^m\.?$/.test(value.trim())) return 1;
  const text = searchText(value).replace(/[\s.]/g, "");
  if (text === "") return null;
  if (/^(c|cien|100u?|100uds?|100m)$/.test(text)) return 100;
  if (/^(m|mil|1000u?|1000uds?|1000m|km)$/.test(text)) return 1000;
  if (/^(u|ud|uds|unidad|1)$/.test(text)) return 1;
  const number = Number(text.replace(",", "."));
  return Number.isFinite(number) && number > 0 && number <= 100_000 ? number : null;
}

// ---------------------------------------------------------------------------
// Columnas de un Excel o CSV
// ---------------------------------------------------------------------------

export type ColumnRole = "code" | "description" | "price" | "unit" | "group" | "per" | "discount";

export const COLUMN_ROLES: Array<{ role: ColumnRole; label: string; required: boolean }> = [
  { role: "description", label: "Descripción", required: true },
  { role: "price", label: "Precio de tarifa", required: true },
  { role: "code", label: "Referencia", required: false },
  { role: "unit", label: "Unidad", required: false },
  { role: "group", label: "Familia o marca", required: false },
  { role: "per", label: "Precio por (1, 100, 1.000)", required: false },
  { role: "discount", label: "Descuento de cada línea (%)", required: false },
];

export interface ColumnMapping {
  /** Fila con los títulos de las columnas (desde 0); null si no hay. */
  headerRow: number | null;
  columns: Partial<Record<ColumnRole, number>>;
}

/** Palabras de los títulos de columna, de más a menos claras para cada papel. */
const HEADER_WORDS: Record<ColumnRole, RegExp[]> = {
  code: [/^(ref|ref\.|referencia|referencias|ref\. fabricante|referencia fabricante|ref fabricante)$/, /^(cod|cod\.|codigo|codigo articulo|cod\. articulo|articulo|art|art\.|sku)$/, /(referencia|codigo)/, /^(ean|ean13|codigo de barras)$/],
  description: [/^(descripcion|descripcion articulo|denominacion|designacion|nombre|concepto|producto|articulo descripcion)$/, /(descripcion|denominacion|designacion)/, /(nombre|detalle|texto)/],
  price: [/^(pvp|p\.v\.p\.?|pvp tarifa|precio tarifa|tarifa|precio de tarifa|pvr|precio)$/, /(pvp|p\.v\.p|tarifa)/, /(precio|importe|coste|euros|€)/],
  unit: [/^(ud|ud\.|uds|unidad|unid|unidad de medida|u\.m\.?|um|medida)$/],
  group: [/^(familia|subfamilia|grupo|categoria|seccion|marca|fabricante|serie|gama)$/, /(familia|grupo|categoria|marca)/],
  per: [/^(precio por|por cada|cantidad precio|unidad de precio|unidades precio|up|u\.p\.?|x cada|por)$/, /(precio por|unidad de precio|cantidad de precio)/],
  discount: [/^(dto|dto\.|desc|desc\.|descuento|% dto|dto %|% descuento)$/, /(descuento|dto)/],
};

const headerScore = (cell: Cell, role: ColumnRole): number => {
  if (typeof cell !== "string") return 0;
  const text = searchText(cell);
  if (text === "" || text.length > 40) return 0;
  const patterns = HEADER_WORDS[role];
  const index = patterns.findIndex((pattern) => pattern.test(text));
  return index < 0 ? 0 : patterns.length - index;
};

/**
 * Qué columna es cada cosa. Busca entre las primeras filas la que tiene más
 * títulos reconocibles; sin títulos, lo adivina por el contenido (la columna
 * de texto más largo es la descripción y la de números, el precio).
 */
export function guessMapping(rows: ReadonlyArray<ReadonlyArray<Cell>>): ColumnMapping {
  let best: ColumnMapping | null = null;
  let bestScore = 0;
  for (let rowIndex = 0; rowIndex < Math.min(rows.length, 30); rowIndex += 1) {
    const row = rows[rowIndex];
    const columns: Partial<Record<ColumnRole, number>> = {};
    let score = 0;
    const taken = new Set<number>();
    // Primero los papeles más claros, para que «Precio por» no se quede con la columna del precio
    for (const role of ["description", "per", "discount", "unit", "code", "group", "price"] as ColumnRole[]) {
      let column = -1;
      let value = 0;
      row.forEach((cell, index) => {
        if (taken.has(index)) return;
        const points = headerScore(cell, role);
        if (points > value) {
          value = points;
          column = index;
        }
      });
      if (column >= 0) {
        columns[role] = column;
        taken.add(column);
        score += value;
      }
    }
    if (columns.description !== undefined && columns.price !== undefined && score > bestScore) {
      bestScore = score;
      best = { headerRow: rowIndex, columns };
    }
  }
  return best ?? guessByContent(rows);
}

function guessByContent(rows: ReadonlyArray<ReadonlyArray<Cell>>): ColumnMapping {
  const sample = rows.slice(0, 50);
  const width = Math.max(0, ...sample.map((row) => row.length));
  let description = -1;
  let longest = 0;
  let price = -1;
  let numeric = 0;
  for (let column = 0; column < width; column += 1) {
    const cells = sample.map((row) => row[column] ?? "").filter((cell) => cell !== "");
    const texts = cells.filter((cell): cell is string => typeof cell === "string" && parseMoney(cell) === null);
    const average = texts.length > 0 ? texts.reduce((sum, cell) => sum + cell.length, 0) / texts.length : 0;
    if (texts.length >= cells.length / 2 && average > longest) {
      longest = average;
      description = column;
    }
    const numbers = cells.filter((cell) => parseMoney(cell, decimalStyle(cells)) !== null).length;
    if (numbers > numeric && numbers >= cells.length * 0.7) {
      numeric = numbers;
      price = column;
    }
  }
  const columns: Partial<Record<ColumnRole, number>> = {};
  if (description >= 0) columns.description = description;
  if (price >= 0 && price !== description) columns.price = price;
  return { headerRow: null, columns };
}

export interface ConvertResult {
  items: ImportedItem[];
  /** Filas que no se han podido leer (sin descripción o sin precio). */
  skipped: number;
  /** Había más artículos de los que se guardan. */
  truncated: boolean;
  /** Líneas con algo escrito en su descuento que no se entiende: usan el de la tarifa. */
  unreadDiscounts: number;
}

/**
 * Descuento de una línea, en %. «40+10» son dos seguidos: el segundo se aplica
 * a lo que queda, así que hacen un 46 %. Un 0,45 a secas es un 45 %. `null` si
 * no se entiende.
 */
export function parseDiscount(raw: Cell, style: DecimalStyle): number | null {
  if (typeof raw === "number") return raw < 0 ? null : raw > 0 && raw < 1 ? raw * 100 : Math.min(100, raw);
  const steps = raw.split("+").map((step) => parseMoney(step.replace("%", ""), style));
  if (steps.some((step) => step === null || step < 0 || step > 100)) return null;
  const values = steps as number[];
  if (values.length === 1) return values[0] > 0 && values[0] < 1 && !raw.includes("%") ? values[0] * 100 : values[0];
  const left = values.reduce((rest, step) => rest * (1 - step / 100), 1);
  return Math.round((1 - left) * 1e6) / 1e4;
}

/**
 * Unidad de un artículo de tarifa. Si la tarifa no la trae, los cables, tubos
 * y canales van por metros (así se miden en el plano) y lo demás por unidades.
 */
function itemUnit(unitText: string, description: string, family: CatalogFamily): BudgetUnit {
  if (unitText.trim() !== "") return unitLot(unitText)?.unit ?? unitFromText(unitText);
  if (family === "cable" || family === "conduit") return "m";
  return /\b(cable|manguera|tubo|canal|canaleta|bandeja|hilo)\b/.test(searchText(description)) ? "m" : "ud";
}

const text = (cell: Cell | undefined) => (cell === undefined ? "" : typeof cell === "number" ? String(cell) : cell.replace(/\s+/g, " ").trim());

/**
 * Artículos de las filas de un Excel o CSV con las columnas elegidas. `per`
 * es la cantidad a la que se refiere el precio si no hay columna para eso
 * (los cables suelen ir por 100 m o por 1.000 m).
 */
export function rowsToItems(rows: ReadonlyArray<ReadonlyArray<Cell>>, mapping: ColumnMapping, per = 1): ConvertResult {
  const { columns } = mapping;
  if (columns.description === undefined || columns.price === undefined) return { items: [], skipped: rows.length, truncated: false, unreadDiscounts: 0 };
  const data = rows.slice(mapping.headerRow === null ? 0 : mapping.headerRow + 1);
  const priceStyle = decimalStyle(data.map((row) => row[columns.price!] ?? ""));
  const discountStyle = columns.discount !== undefined ? decimalStyle(data.map((row) => row[columns.discount!] ?? "")) : "comma";
  const items: ImportedItem[] = [];
  let skipped = 0;
  let truncated = false;
  let unreadDiscounts = 0;
  for (const row of data) {
    const description = text(row[columns.description]).slice(0, 160);
    const listed = parseMoney(row[columns.price] ?? "", priceStyle);
    if (description === "" || listed === null || listed < 0) {
      skipped += 1;
      continue;
    }
    if (items.length >= MAX_TARIFF_ITEMS) {
      truncated = true;
      break;
    }
    const rowPer = columns.per !== undefined ? parsePer(row[columns.per] ?? "") : null;
    const unit = text(columns.unit !== undefined ? row[columns.unit] : "");
    // Manda la columna «Precio por»; si no, el lote de la unidad («100M») y, si no, lo elegido para toda la tarifa
    const divisor = rowPer ?? unitLot(unit)?.per ?? per;
    let discount: number | null = null;
    if (columns.discount !== undefined) {
      const raw = row[columns.discount] ?? "";
      discount = parseDiscount(raw, discountStyle);
      if (discount === null && text(raw) !== "") unreadDiscounts += 1;
    }
    const group = text(columns.group !== undefined ? row[columns.group] : "").slice(0, 60);
    const family = guessFamily(description, group);
    items.push({
      code: text(columns.code !== undefined ? row[columns.code] : "").slice(0, 40),
      description,
      unit: itemUnit(unit, description, family),
      listPrice: cents4(listed / (divisor > 0 ? divisor : 1)),
      group,
      discountPercent: discount,
      family,
    });
  }
  return { items, skipped, truncated, unreadDiscounts };
}

/** Familia de un concepto BC3: la mano de obra por su tipo; lo demás, por su texto. */
function bc3Family(type: string, description: string, chapter: string): CatalogFamily {
  if (type === "1") return "labour";
  return guessFamily(description, chapter);
}

/** Artículos de un BC3: todos los conceptos con precio que no son capítulos. */
export function bc3ToItems(file: Bc3File): ConvertResult & { composite: number } {
  const items: ImportedItem[] = [];
  let skipped = 0;
  let composite = 0;
  let truncated = false;
  for (const concept of file.concepts) {
    const description = (concept.summary || concept.text).slice(0, 160);
    if (description === "" || concept.price === null || concept.price < 0) {
      skipped += 1;
      continue;
    }
    if (items.length >= MAX_TARIFF_ITEMS) {
      truncated = true;
      break;
    }
    if (concept.composite) composite += 1;
    const family = bc3Family(concept.type, description, concept.chapter);
    items.push({
      code: concept.code.slice(0, 40),
      description,
      unit: itemUnit(concept.unit, description, family),
      listPrice: cents4(concept.price / (unitLot(concept.unit)?.per ?? 1)),
      group: concept.chapter.slice(0, 60),
      discountPercent: null,
      family,
    });
  }
  return { items, skipped, truncated, unreadDiscounts: 0, composite };
}
