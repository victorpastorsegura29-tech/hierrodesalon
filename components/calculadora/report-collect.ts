// Recoge de la página lo que va en el informe PDF: los datos tal como los ve
// el instalador (cada campo de las calculadoras lleva su etiqueta, su valor y
// su unidad en atributos data-report-*) y las tablas de detalle.
//
// Así todas las calculadoras tienen informe sin repetir en cada una qué datos
// lleva: lo que se ve en «Datos» es lo que sale en el PDF.

import { OTHER_INPUTS_HEADING, type ReportInput, type ReportTable } from "@/lib/informes/informe";

/** Marca el bloque de cálculo entero (datos, resultado y detalle). */
export const WORKSPACE_ATTRIBUTE = "data-report-workspace";
/** Marca la tarjeta «Datos». */
export const FORM_ATTRIBUTE = "data-report-form";
/** Marca la tarjeta de detalle (tablas de circuitos, tomas...). */
export const DETAIL_ATTRIBUTE = "data-report-detail";

/** Atributos de cada campo. */
export interface ReportFieldAttributes {
  "data-report-label": string;
  "data-report-value": string;
  "data-report-unit"?: string;
}

/** Atributos de un campo para el informe; sin valor, el campo no sale. */
export function reportField(label: string, value: string, unit = ""): ReportFieldAttributes {
  return { "data-report-label": label, "data-report-value": value, "data-report-unit": unit };
}

const clean = (text: string | null | undefined) => (text ?? "").replace(/\s+/g, " ").trim();

/** Datos de la tarjeta «Datos», en el orden de la página. */
export function collectInputs(form: Element | null): ReportInput[] {
  if (!form) return [];
  const inputs: ReportInput[] = [];
  let group: Element | null = null;
  let hadGroup = false;
  for (const element of form.querySelectorAll("[data-report-label]")) {
    const value = clean(element.getAttribute("data-report-value"));
    if (!value) continue;
    // Casillas de un grupo («Circuitos que tiene la vivienda»): su título va delante
    const currentGroup = element.parentElement?.closest("[data-report-heading]") ?? null;
    if (currentGroup !== group) {
      if (currentGroup) {
        inputs.push({ kind: "heading", label: clean(currentGroup.getAttribute("data-report-heading")) });
        hadGroup = true;
      } else if (hadGroup) {
        inputs.push({ kind: "heading", label: OTHER_INPUTS_HEADING });
      }
      group = currentGroup;
    }
    inputs.push({
      kind: "value",
      label: clean(element.getAttribute("data-report-label")),
      value,
      unit: clean(element.getAttribute("data-report-unit")),
    });
  }
  return inputs;
}

/**
 * Texto de una celda tal como se lee en el ordenador: sin los añadidos que
 * solo salen en el móvil (clase «sm:hidden»), que repiten otra columna.
 */
function cellText(cell: Element): string {
  const copy = cell.cloneNode(true) as Element;
  for (const node of copy.querySelectorAll("[class]")) {
    if (node.classList.contains("sm:hidden")) node.remove();
  }
  // Los enlaces y botones de la tabla («Ver», «Abrir»...) no son datos
  for (const node of copy.querySelectorAll("a, button")) node.remove();
  return clean(copy.textContent);
}

/** Quita las columnas que se quedan sin datos (las de enlaces). */
function withoutEmptyColumns(headers: string[], rows: string[][]): { headers: string[]; rows: string[][] } {
  const columns = Math.max(headers.length, ...rows.map((row) => row.length));
  const keep = Array.from({ length: columns }, (_, column) => rows.some((row) => !["", "—", "-"].includes(row[column] ?? "")));
  return {
    headers: headers.filter((_, column) => keep[column]),
    rows: rows.map((row) => row.filter((_, column) => keep[column])),
  };
}

/** Tablas de la tarjeta de detalle. */
export function collectTables(detail: Element | null, fallbackCaption = "Detalle"): ReportTable[] {
  if (!detail) return [];
  const tables: ReportTable[] = [];
  for (const table of detail.querySelectorAll("table")) {
    const caption = clean(table.querySelector("caption")?.textContent) || fallbackCaption;
    const { headers, rows } = withoutEmptyColumns(
      Array.from(table.querySelectorAll("thead th"), (cell) => cellText(cell)),
      Array.from(table.querySelectorAll("tbody tr"), (row) => Array.from(row.querySelectorAll("th, td"), (cell) => cellText(cell))),
    );
    if (rows.length > 0) tables.push({ caption, headers, rows });
  }
  return tables;
}

/** Las partes del bloque de cálculo en el que está `element`. */
export function workspaceParts(element: Element | null): { form: Element | null; detail: Element | null } {
  const workspace = element?.closest(`[${WORKSPACE_ATTRIBUTE}]`) ?? null;
  return {
    form: workspace?.querySelector(`[${FORM_ATTRIBUTE}]`) ?? null,
    detail: workspace?.querySelector(`[${DETAIL_ATTRIBUTE}]`) ?? null,
  };
}
