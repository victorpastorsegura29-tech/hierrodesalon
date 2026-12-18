// Abrir un archivo de tarifa: según lo que sea (BC3, Excel o CSV) se lee de
// una forma u otra. Un BC3 ya dice qué es cada cosa; de un Excel o un CSV
// hay que saber qué columna es la descripción, el precio, etc. (se adivina y
// el instalador lo corrige antes de importar).

import { bc3ToItems, guessMapping, rowsToItems, type ColumnMapping, type ImportedItem } from "./tarifa-importada";
import { looksLikeBc3, parseBc3 } from "./bc3";
import { parseCsv } from "./csv";
import { decodeBytes } from "./texto";
import { isLegacyExcel, isZip, readXlsx, SpreadsheetError, type Sheet } from "./xlsx";

export { SpreadsheetError as TariffFileError };

export const MAX_FILE_BYTES = 40 * 1024 * 1024;

export type TariffFile =
  | {
      kind: "bc3";
      title: string;
      items: ImportedItem[];
      skipped: number;
      truncated: boolean;
      /** Partidas de obra (con su descomposición) entre los artículos. */
      composite: number;
    }
  | {
      kind: "sheet";
      format: "xlsx" | "csv";
      sheets: Sheet[];
      /** Hoja que parece la tarifa. */
      sheetIndex: number;
      mapping: ColumnMapping;
    };

/** Cuántos artículos salen de una hoja con unas columnas (para elegir la hoja buena). */
function usefulRows(sheet: Sheet, mapping: ColumnMapping): number {
  return rowsToItems(sheet.rows.slice(0, 400), mapping).items.length;
}

/** La hoja con más artículos legibles y sus columnas. */
export function bestSheet(sheets: ReadonlyArray<Sheet>): { sheetIndex: number; mapping: ColumnMapping } {
  let best = { sheetIndex: 0, mapping: guessMapping(sheets[0]?.rows ?? []) };
  let bestCount = sheets[0] ? usefulRows(sheets[0], best.mapping) : 0;
  sheets.forEach((sheet, index) => {
    if (index === 0) return;
    const mapping = guessMapping(sheet.rows);
    const count = usefulRows(sheet, mapping);
    if (count > bestCount) {
      bestCount = count;
      best = { sheetIndex: index, mapping };
    }
  });
  return best;
}

export async function readTariffFile(fileName: string, bytes: Uint8Array): Promise<TariffFile> {
  if (bytes.length === 0) throw new SpreadsheetError("El archivo está vacío.");
  if (bytes.length > MAX_FILE_BYTES) throw new SpreadsheetError("El archivo pesa más de 40 MB. Prueba a quitar hojas o columnas que no hagan falta.");
  const extension = /\.([a-z0-9]+)$/i.exec(fileName)?.[1]?.toLowerCase() ?? "";
  if (extension === "bc3" || looksLikeBc3(bytes)) {
    const file = parseBc3(bytes);
    const { items, skipped, truncated, composite } = bc3ToItems(file);
    if (items.length === 0) throw new SpreadsheetError("En el BC3 no hay ningún concepto con precio.");
    return { kind: "bc3", title: file.title, items, skipped, truncated, composite };
  }
  if (isLegacyExcel(bytes)) throw new SpreadsheetError("Es un Excel antiguo (.xls). Ábrelo en Excel y guárdalo como .xlsx o como CSV.");
  if (isZip(bytes) || extension === "xlsx") {
    const sheets = await readXlsx(bytes);
    return { kind: "sheet", format: "xlsx", sheets, ...bestSheet(sheets) };
  }
  if (["pdf", "doc", "docx", "zip", "rar", "jpg", "jpeg", "png"].includes(extension)) {
    throw new SpreadsheetError("Ese archivo no es una tarifa que se pueda leer. Sirven Excel (.xlsx), CSV o BC3.");
  }
  const { text } = decodeBytes(bytes);
  const rows = parseCsv(text);
  if (rows.length === 0) throw new SpreadsheetError("El archivo no tiene filas con datos.");
  const sheets: Sheet[] = [{ name: fileName, rows }];
  return { kind: "sheet", format: "csv", sheets, sheetIndex: 0, mapping: guessMapping(rows) };
}
