// Memoria técnica de diseño de Cataluña: los modelos ELEC-3 («Memòria
// tècnica», dos hojas apaisadas) y ELEC-2 («Esquema unifilar», una hoja),
// que se adjuntan a la declaración responsable en Canal Empresa.
//
// ELEC-3, hoja 1: tabla con la derivación individual y hasta 12 derivaciones
// (filas «C — D» a «Y — Z»), y observaciones. Hoja 2: titular, emplazamiento,
// diferenciales, potencias, tensión y firma.
// ELEC-2: esquema dibujado de antemano con las mismas 12 derivaciones. Como
// pide su nota, se repasan en grueso las que se instalan y se escriben la
// sección, el automático y la potencia máxima admisible de cada una.

import { protectiveConductorSection } from "@/lib/calc/seccion-cable";
import { formatCompact } from "@/lib/formato";
import { isDwelling, type CircuitResult, type DossierResult, type LineResult } from "../../calculo";
import { INK, fieldCross, fieldText, measure, text, type DocFile, type DocPage, type FieldTextOptions, type FormField, type OverflowNote, type PageItem } from "../../pagina";
import { fitText, sanitizeText } from "../../texto";
import type { Circuit, Dossier, Line } from "../../tipos";
import { admissiblePowerW, cableRatedKv, conductorsText, kw, kw2, num, splitAddress } from "../comunes";

export { splitAddress };
import { descriptiveText } from "../descripcion";
import { KIND_NAMES } from "../hojas";
import { ELEC2, ELEC3_COLUMN, ELEC3_OBSERVATIONS, ELEC3_P2, ELEC3_RCD, ELEC3_TABLE } from "./casillas";
import { ELEC2_FILES, ELEC3_FILES, MTD_CATALUNA_SOURCE } from "./origen";

/** Derivaciones que caben en los modelos (filas «C — D» a «Y — Z»). */
export const CATALUNA_MAX_CIRCUITS = ELEC3_TABLE.rows.length - 1;

export interface MtdCatalunaResult {
  file: DocFile;
  overflow: OverflowNote[];
  /** Circuitos que no caben en las 12 derivaciones y van solo en la hoja de cálculos. */
  annexCodes: string[];
  /** Grupos de diferenciales que no caben en las 3 filas de la hoja 2. */
  rcdGroupsLeftOut: number;
  /** La memoria descriptiva no cabe entera en las observaciones. */
  descriptionCut: boolean;
}

/** Columna de canalización en la que va una línea, según su sistema o su forma de instalación. */
export function conduitColumn(line: Pick<Line, "method"> & { system?: string }, surfaceHint: boolean): "buried" | "embedded" | "surface" | "free" {
  const system = (line.system ?? "").toLowerCase();
  if (/enterrad|subterr/.test(system)) return "buried";
  if (/superficie|superficial|vist[ao]/.test(system)) return "surface";
  if (/empotrad|encastat/.test(system)) return "embedded";
  if (/tubo/.test(system)) return surfaceHint ? "surface" : "embedded";
  if (line.method === "A" || line.method === "A2") return "embedded";
  if (line.method === "B" || line.method === "B2") return surfaceHint ? "surface" : "embedded";
  return "free";
}

/** Nombre corto del sistema sin tubo («sense tub protector (sistema)»). */
function freeSystemName(line: Pick<Line, "method"> & { system?: string }): string {
  const system = line.system?.trim();
  if (system) return system;
  if (line.method === "C") return "Sobre pared";
  if (line.method === "E") return "Al aire";
  return "Al aire";
}

/** Rellena los modelos ELEC-3 y ELEC-2 con los datos del expediente. */
export function buildMtdCataluna(dossier: Dossier, result: DossierResult): MtdCatalunaResult {
  const pages: PageItem[][] = [[], [], []];
  const overflow: OverflowNote[] = [];
  const put = (field: FormField, label: string, value: string | number | null, options?: FieldTextOptions) => {
    const textValue = typeof value === "number" ? num(value) : (value ?? "");
    if (!textValue.trim()) return;
    const drawn = fieldText(field, textValue, { size: 8, ...options });
    pages[field.page - 1].push(...drawn.items);
    if (drawn.truncated) overflow.push({ field: label, text: textValue });
  };
  const centre: FieldTextOptions = { align: "center" };
  const right: FieldTextOptions = { align: "right" };
  const { holder, site, supply, link, board, installer, designer } = dossier;
  const di = link.di;
  const lineVoltage = supply.lineType === "singlePhase" ? "230" : "230/400";
  // ¿Las canalizaciones van vistas? Solo si el trazado lo dice
  const surfaceHint = /superficie|superficial|\bvist[ao]s?\b/i.test(dossier.layoutNote);

  // ===== ELEC-3, hoja 1 · Tabla de tramos =====
  const cell = (row: { top: number; bottom: number }, column: number): FormField => {
    const x0 = ELEC3_TABLE.columns[column];
    const x1 = ELEC3_TABLE.columns[column + 1];
    return { page: 1, x: x0 + 0.5, y: row.top + 0.5, w: x1 - x0 - 1, h: row.bottom - row.top - 1, kind: "text", size: 7, multiline: true };
  };
  const tableRow = (row: { top: number; bottom: number }, line: Line & { system?: string; conduitMm: number | null }, lineResult: LineResult, totalDrop: number | null, label: string) => {
    const at = (column: number, value: string | number | null) => put(cell(row, column), label, value, { ...centre, size: 7 });
    const powerKw = line.powerW !== null ? line.powerW / 1000 : null;
    at(ELEC3_COLUMN.powerKw, kw(line.powerW));
    at(ELEC3_COLUMN.cosPhi, num(line.powerFactor, 2));
    at(ELEC3_COLUMN.currentA, num(lineResult.designCurrentA, 1));
    at(ELEC3_COLUMN.sectionMm2, line.sectionMm2);
    at(ELEC3_COLUMN.lengthM, line.lengthM);
    at(ELEC3_COLUMN.momentKwM, powerKw !== null && line.lengthM !== null ? formatCompact(powerKw * line.lengthM, 2) : "");
    at(ELEC3_COLUMN.dropPartial, num(lineResult.dropPercent, 2));
    at(ELEC3_COLUMN.dropTotal, num(totalDrop, 2));
    // La tensión del cable va en su columna: no se repite en el tipo
    at(ELEC3_COLUMN.cable, line.cable.replace(/\s*(0[,.]6\s*\/\s*1\s*kV|450\s*\/\s*750\s*V)\s*/i, " ").trim());
    const rated = cableRatedKv(line.cable);
    at(ELEC3_COLUMN.ratedVoltage, rated === "0,45/0,75" ? "450/750 V" : rated ? `${rated} kV` : "");
    const where = conduitColumn(line, surfaceHint);
    const tube = line.conduitMm !== null ? `Ø ${num(line.conduitMm)}` : "X";
    if (where === "embedded") at(ELEC3_COLUMN.conduitEmbedded, tube);
    else if (where === "surface") at(ELEC3_COLUMN.conduitSurface, tube);
    else if (where === "buried") at(ELEC3_COLUMN.buried, "X");
    else at(ELEC3_COLUMN.withoutConduit, freeSystemName(line));
    if (line.sectionMm2 !== null) {
      at(ELEC3_COLUMN.neutralMm2, line.sectionMm2);
      at(ELEC3_COLUMN.protectiveMm2, protectiveConductorSection(line.sectionMm2));
    }
  };

  tableRow(ELEC3_TABLE.diRow, { ...di, powerW: di.powerW ?? result.diPowerW }, result.di, result.di.dropPercent, "Derivación individual");

  const shown = result.circuits.slice(0, CATALUNA_MAX_CIRCUITS);
  const annexCodes = result.circuits.slice(CATALUNA_MAX_CIRCUITS).map((entry) => codeOf(entry.circuit));
  shown.forEach((entry, index) => {
    const row = { top: ELEC3_TABLE.rows[index], bottom: ELEC3_TABLE.rows[index + 1] };
    tableRow(row, entry.circuit, entry.line, entry.totalDropPercent, codeOf(entry.circuit));
    // Nombre del circuito junto a la letra del tramo, para cruzarlo con el ELEC-2 y los cálculos
    const code: FormField = { page: 1, x: ELEC3_TABLE.labelCode.x, y: row.top + 1, w: ELEC3_TABLE.labelCode.w, h: row.bottom - row.top - 2, kind: "text", size: 6.5 };
    put(code, `Tramo ${index + 1}`, codeOf(entry.circuit), { size: 6.5, align: "right" });
  });

  // Observaciones: la memoria descriptiva
  const sentences = descriptiveText(dossier, result);
  const notes = annexCodes.length > 0 ? [`Los circuitos ${annexCodes.join(", ")} no caben en la tabla: van en la hoja de cálculos adjunta.`] : [];
  const observations = [...sentences, ...notes].join(" ");
  const fitted = fitText(observations, { width: ELEC3_OBSERVATIONS.w, height: ELEC3_OBSERVATIONS.h }, { size: 7, minSize: 5.5, multiline: true });
  fitted.lines.forEach((line, index) => {
    pages[0].push(text(ELEC3_OBSERVATIONS.x, ELEC3_OBSERVATIONS.y + fitted.size * (1 + index * 1.15), line, fitted.size, { color: INK }));
  });
  const descriptionCut = fitted.truncated;

  // ===== ELEC-3, hoja 2 · Datos de la instalación =====
  const p2 = ELEC3_P2;
  put(p2.holder, "Titular", holder.name);
  const use = site.use.trim() || KIND_NAMES[dossier.kind];
  put(p2.use, "Uso", use);
  const address = splitAddress(site.address);
  put(p2.street, "Calle", address.street);
  put(p2.number, "Número", address.number, centre);
  put(p2.floor, "Piso", address.floor, centre);
  put(p2.door, "Puerta", address.door, centre);
  put(p2.town, "Localidad", site.town);
  put(p2.postalCode, "Código postal", site.postalCode, centre);
  const workField = dossier.work === "new" ? p2.workNew : dossier.work === "extension" ? p2.workExtension : p2.workReform;
  pages[1].push(...fieldCross(workField));
  put(p2.distributor, "Empresa distribuidora", supply.distributor);
  const grade = isDwelling(dossier.kind) ? (supply.grade === "basic" ? "Electrificación básica" : "Electrificación elevada") : "";
  put(p2.building, "Características", [KIND_NAMES[dossier.kind], grade].filter(Boolean).join(". "));
  put(p2.surface, "Superficie", site.surfaceM2, right);
  put(p2.diSection, "Sección de la derivación individual", di.sectionMm2, right);
  put(p2.earthOhm, "Resistencia de tierra", link.earth.resistanceOhm, right);
  put(p2.maxPowerKw, "Potencia máxima admisible", kw2(result.maxAdmissiblePowerW), right);
  put(p2.installedKw, "Potencia a instalar", result.installedPowerW > 0 ? kw(result.installedPowerW) : "", right);
  // En la casilla solo cabe un número: la tensión entre fases en trifásica
  put(p2.voltage, "Tensión", supply.lineType === "singlePhase" ? "230" : "400", right);
  put(p2.mainBreakerA, "Interruptor general", board.mainBreakerA, right);

  // Diferenciales: iguales juntos (mismo calibre y sensibilidad), con los circuitos que protegen
  const groups = rcdGroups(dossier, result.circuits);
  groups.slice(0, ELEC3_RCD.rows.length - 1).forEach((group, index) => {
    const top = ELEC3_RCD.rows[index];
    const h = ELEC3_RCD.rows[index + 1] - top - 1;
    const field = (column: { x: number; w: number }, multiline = false): FormField => ({ page: 2, x: column.x, y: top + 0.5, w: column.w, h, kind: "text", size: 8, multiline });
    put(field(ELEC3_RCD.circuits, true), "Diferencial: circuitos", group.circuits, { ...centre, size: 7 });
    put(field(ELEC3_RCD.count), "Diferencial: número", group.count, centre);
    put(field(ELEC3_RCD.ratedA), "Diferencial: In", group.ratedA, right);
    put(field(ELEC3_RCD.sensitivityMa), "Diferencial: sensibilidad", group.sensitivityMa, right);
  });
  const rcdGroupsLeftOut = Math.max(0, groups.length - (ELEC3_RCD.rows.length - 1));

  // Sello: la empresa y el instalador, por si no se estampa el sello
  const signer = designer.signs ? `${designer.name}${designer.collegiateNumber.trim() ? ` (colegiado n.º ${designer.collegiateNumber.trim()})` : ""}` : installer.installerName;
  const stampText = [installer.company, installer.registration.trim() ? `N.º de empresa ${installer.registration.trim()}` : "", signer].filter((part) => part.trim()).join("\n");
  put(p2.stamp, "Sello", stampText, { size: 7 });
  put(p2.date, "Fecha", [dossier.signature.place.trim(), formatDate(dossier.signature.date)].filter(Boolean).join(", "), { size: 7 });

  // ===== ELEC-2 · Esquema unifilar =====
  const scheme = pages[2];
  const thick = (x1: number, y1: number, x2: number, y2: number) => scheme.push({ kind: "line", x1, y1, x2, y2, width: 1.8, color: INK });
  const usedX = shown.map((_, index) => ELEC2.circuitX[index]);
  if (usedX.length > 0) {
    // Barra de los PIA y línea general hasta el contador, sin tapar las cajas
    thick(Math.min(...usedX, ELEC2.mainX), ELEC2.breakerBus, Math.max(...usedX, ELEC2.mainX), ELEC2.breakerBus);
  }
  thick(ELEC2.mainX, ELEC2.breakerBus, ELEC2.mainX, ELEC2.mainBreakerBox.top);
  thick(ELEC2.mainX, ELEC2.mainBreakerBox.bottom, ELEC2.mainX, ELEC2.icpBox.top);
  thick(ELEC2.mainX, ELEC2.icpBox.bottom, ELEC2.mainX, ELEC2.meterTop);

  shown.forEach((entry, index) => {
    const x = ELEC2.circuitX[index];
    const { circuit, line } = entry;
    thick(x, ELEC2.circuitTop, x, ELEC2.breakerBus);
    // Potencia máxima admisible (lo que pide la nota del impreso), en horizontal
    const admissible = kw2(admissiblePowerW(circuit, line));
    if (admissible) scheme.push(text(x, (ELEC2.band.power.top + ELEC2.band.power.bottom) / 2 + 2.5, admissible, 7, { color: INK, align: "center" }));
    // Receptores: nombre del circuito en vertical, en una o dos columnas
    vertical(scheme, `${codeOf(circuit)} ${circuit.name.trim()}`.trim(), x, ELEC2.band.receivers, 7);
    // Sección: «2×2,5+T2,5», en vertical a la derecha de la línea
    const sections = conductorsText(circuit, circuit.lineType);
    if (sections) vertical(scheme, sections, x + 5, ELEC2.band.sections, 7, true);
    // Automático (PIA), en A
    if (circuit.protectionA !== null) scheme.push(text(x + 3, (ELEC2.band.breakers.top + ELEC2.band.breakers.bottom) / 2 + 2.5, num(circuit.protectionA), 7.5, { color: INK }));
  });

  // Diferenciales: calibre y sensibilidad sobre los circuitos que protegen
  groups.forEach((group, index) => {
    const xs = group.indexes.filter((position) => position < shown.length).map((position) => ELEC2.circuitX[position]);
    const centreX = xs.length > 0 ? (Math.min(...xs) + Math.max(...xs)) / 2 : ELEC2.mainX;
    const rating = `${group.count > 1 ? `${group.count} × ` : ""}${group.ratedA ?? ""} A / ${group.sensitivityMa ?? ""} mA`;
    const label = group.general ? `General ${rating}` : rating;
    // En el centro, el texto se aparta de la línea general para que no lo tache
    const clear = measure(label, 6.5) / 2 + 4;
    const x = Math.abs(centreX - ELEC2.mainX) >= clear ? centreX : ELEC2.mainX + (centreX > ELEC2.mainX ? clear : -clear);
    scheme.push(text(x, ELEC2.band.rcds.top + 10 + (index % 6) * 9.5, label, 6.5, { color: INK, align: "center" }));
  });
  if (board.mainBreakerA !== null) {
    scheme.push(text(ELEC2.mainBreakerBox.right + 5, (ELEC2.mainBreakerBox.top + ELEC2.mainBreakerBox.bottom) / 2 + 3, `${num(board.mainBreakerA)} A`, 9, { color: INK }));
  }

  put(ELEC2.distributor, "Empresa distribuidora (ELEC-2)", supply.distributor);
  put(ELEC2.voltage, "Tensión (ELEC-2)", `${lineVoltage} V`, right);
  put(ELEC2.site, "Emplazamiento (ELEC-2)", [site.address, [site.postalCode, site.town].filter((part) => part.trim()).join(" ")].filter((part) => part.trim()).join(", "));
  put(ELEC2.installer, "Instalador (ELEC-2)", [installer.installerName, installer.company].filter((part) => part.trim()).join(" · "));
  put(ELEC2.holder, "Titular (ELEC-2)", holder.name);
  put(ELEC2.stamp, "Sello (ELEC-2)", stampText, { size: 7 });
  put(ELEC2.date, "Fecha (ELEC-2)", [dossier.signature.place.trim(), formatDate(dossier.signature.date)].filter(Boolean).join(", "), { size: 7 });

  const elec3Size = MTD_CATALUNA_SOURCE.elec3.pageSize;
  const elec2Size = MTD_CATALUNA_SOURCE.elec2.pageSize;
  const docPages: DocPage[] = [
    { label: "Memoria técnica (ELEC-3), hoja 1 de 2", width: elec3Size.width, height: elec3Size.height, template: { pdf: ELEC3_FILES.pdf, pageIndex: 0, image: ELEC3_FILES.image(1) }, items: pages[0] },
    { label: "Memoria técnica (ELEC-3), hoja 2 de 2", width: elec3Size.width, height: elec3Size.height, template: { pdf: ELEC3_FILES.pdf, pageIndex: 1, image: ELEC3_FILES.image(2) }, items: pages[1] },
    { label: "Esquema unifilar (ELEC-2)", width: elec2Size.width, height: elec2Size.height, template: { pdf: ELEC2_FILES.pdf, pageIndex: 0, image: ELEC2_FILES.image(1) }, items: pages[2] },
  ];

  return {
    file: { title: "Memoria técnica de diseño (Cataluña, ELEC-3 y ELEC-2)", fileName: "memoria-tecnica-de-diseno", pages: docPages },
    overflow,
    annexCodes,
    rcdGroupsLeftOut,
    descriptionCut,
  };
}

function codeOf(circuit: Circuit): string {
  return circuit.code.trim() || circuit.name.trim();
}

/** «2026-12-14» → «14/12/2026», que vale igual en castellano y en catalán. */
function formatDate(date: string): string {
  const [year, month, day] = date.split("-");
  return year && month && day ? `${Number(day)}/${Number(month)}/${year}` : "";
}

interface RcdGroup {
  general: boolean;
  ratedA: number | null;
  sensitivityMa: number | null;
  count: number;
  /** Circuitos que protegen, como se escriben: «C1, C2, C3». */
  circuits: string;
  /** Posición de esos circuitos en la tabla. */
  indexes: number[];
}

/** Diferenciales agrupados por calibre y sensibilidad, con el general delante si lo hay. */
function rcdGroups(dossier: Dossier, circuits: CircuitResult[]): RcdGroup[] {
  const groups: RcdGroup[] = [];
  const { mainRcd, rcds } = dossier.board;
  if (mainRcd.present) {
    groups.push({ general: true, ratedA: mainRcd.ratedA, sensitivityMa: mainRcd.sensitivityMa, count: 1, circuits: "General", indexes: circuits.map((_, index) => index) });
  }
  for (const rcd of rcds) {
    const indexes = circuits.flatMap((entry, index) => (entry.circuit.rcdId === rcd.id ? [index] : []));
    if (indexes.length === 0) continue;
    const same = groups.find((group) => !group.general && group.ratedA === rcd.ratedA && group.sensitivityMa === rcd.sensitivityMa);
    if (same) {
      same.count += 1;
      same.indexes.push(...indexes);
    } else {
      groups.push({ general: false, ratedA: rcd.ratedA, sensitivityMa: rcd.sensitivityMa, count: 1, circuits: "", indexes });
    }
  }
  for (const group of groups) {
    group.indexes.sort((a, b) => a - b);
    if (!group.general) group.circuits = group.indexes.map((index) => codeOf(circuits[index].circuit)).join(", ");
  }
  return groups;
}

/** Texto en vertical (de abajo arriba) dentro de una franja, en una o dos columnas a la derecha de `x`... o centradas en `x`. */
function vertical(items: PageItem[], value: string, x: number, band: { top: number; bottom: number }, size: number, rightOfLine = false) {
  const clean = sanitizeText(value);
  if (!clean) return;
  const length = band.bottom - band.top - 4;
  const fitted = fitText(clean, { width: length, height: size * 2.3 }, { size, minSize: 5, multiline: true });
  const lines = fitted.lines.slice(0, 2);
  const step = fitted.size * 1.1;
  const centreY = (band.top + band.bottom) / 2;
  lines.forEach((line, index) => {
    // La línea base queda a la derecha de las letras: se corre medio cuerpo
    const baseX = rightOfLine ? x + fitted.size * 0.75 + index * step : x + fitted.size * 0.35 + (index - (lines.length - 1) / 2) * step;
    items.push(text(baseX, centreY, line, fitted.size, { color: INK, align: "center", vertical: true }));
  });
}
