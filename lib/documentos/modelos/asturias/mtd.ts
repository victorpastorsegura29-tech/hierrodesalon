// Memoria técnica de diseño del Principado de Asturias: escribe los datos del
// expediente sobre el modelo BT-03A (parte Word) y BT-03BC (parte Excel), ver
// origen.ts, cada uno dentro de su casilla.
//
// Siete hojas: 1) titular, datos de la instalación y autor; 2) datos más
// significativos (casillas de marcar); 3) previsión de cargas de la
// instalación; 4) previsión de cargas de un edificio de viviendas (se deja en
// blanco: el expediente es de una sola instalación); 5) cálculo de líneas
// (apaisada); 6) esquema unifilar; 7) croquis de la instalación.

import { formatCompact } from "@/lib/formato";
import { isDwelling, type DossierResult, type LineResult } from "../../calculo";
import { fieldCross, fieldText, type DocFile, type DocPage, type FieldTextOptions, type FormField, type OverflowNote, type PageItem } from "../../pagina";
import type { Dossier, Line, LinkLine } from "../../tipos";
import { compactUnifilarFits, drawBlockDiagram, drawUnifilar } from "../../unifilar";
import { conduitColumn } from "../cataluna/mtd";
import { bt20Code, circuitWithPoints, conductorsText, num, surgeProtector } from "../comunes";
import { sketchInField } from "../croquis";
import { layoutText } from "../descripcion";
import { KIND_NAMES } from "../hojas";
import { P1, P2, P3, P5, P6, P7, type LineRow } from "./casillas";
import { MTD_ASTURIAS_FILES, MTD_ASTURIAS_SOURCE } from "./origen";

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

export interface MtdAsturiasResult {
  file: DocFile;
  overflow: OverflowNote[];
  /** Líneas que no caben en el cálculo de líneas (33 filas) y van solo en la hoja de cálculos. */
  annexCodes: string[];
  /** Receptores que no caben en la previsión de cargas (37 filas) y van juntos en «Resto». */
  loadsGrouped: number;
  /** El esquema unifilar no cabía en su hoja y va un diagrama de bloques. */
  blockDiagram: boolean;
  /** El croquis del trazado va entero en su hoja del impreso: no hace falta otra. */
  sketchWhole: boolean;
}

/** Rellena el modelo asturiano de la memoria técnica de diseño. */
export function buildMtdAsturias(dossier: Dossier, result: DossierResult): MtdAsturiasResult {
  const pages: PageItem[][] = Array.from({ length: MTD_ASTURIAS_SOURCE.pages }, () => []);
  const overflow: OverflowNote[] = [];
  const put = (field: FormField, label: string, value: string | number | null, options?: FieldTextOptions) => {
    const textValue = typeof value === "number" ? num(value) : (value ?? "");
    if (!textValue.trim()) return;
    const drawn = fieldText(field, textValue, { size: 8.5, ...options });
    pages[field.page - 1].push(...drawn.items);
    if (drawn.truncated) overflow.push({ field: label, text: textValue });
  };
  const cross = (field: FormField, on: boolean) => {
    if (on) pages[field.page - 1].push(...fieldCross(field));
  };
  const centre: FieldTextOptions = { align: "center" };
  const right: FieldTextOptions = { align: "right" };
  const { holder, site, supply, link, board, installer, designer } = dossier;
  const circuits = result.circuits;
  const dwelling = isDwelling(dossier.kind);
  const powerW = supply.plannedPowerW ?? (result.installedPowerW > 0 ? result.installedPowerW : null);
  const voltage = supply.lineType === "singlePhase" ? "230 V" : "400 V";

  // ===== Hoja 1 · Titular =====
  put(P1.holderName, "Titular", holder.name);
  put(P1.holderAddress, "Dirección del titular", holder.address);
  put(P1.holderTown, "Localidad del titular", holder.town);
  put(P1.holderPostalCode, "Código postal del titular", holder.postalCode, centre);
  put(P1.holderProvince, "Provincia del titular", holder.province);
  put(P1.holderPhone, "Teléfono del titular", holder.phone, centre);

  // Datos de la instalación
  put(P1.address, "Dirección", site.address);
  put(P1.town, "Localidad", site.town);
  put(P1.postalCode, "Código postal", site.postalCode, centre);
  put(P1.municipality, "Municipio", site.town);
  put(P1.use, "Uso a que se destina", site.use.trim() || KIND_NAMES[dossier.kind]);
  put(P1.surface, "Superficie", site.surfaceM2 !== null ? `${formatCompact(site.surfaceM2)} m²` : "", centre);
  // Potencia máxima admisible: la del interruptor general (si no se sabe, la prevista)
  const maxPowerW = result.maxAdmissiblePowerW ?? powerW;
  put(P1.maxPower, "Potencia máxima admisible", maxPowerW !== null ? `${num(Math.round(maxPowerW))} W` : "", centre);
  put(P1.voltage, "Tensión", voltage, centre);
  cross(P1.workNew, dossier.work === "new");
  cross(P1.workExtension, dossier.work === "extension");
  cross(P1.workReform, dossier.work === "modification");
  put(P1.supplies, "N.º de suministros", "1", centre);

  // Autor de la memoria: el técnico titulado o el instalador habilitado
  if (designer.signs) {
    put(P1.authorName, "Autor de la memoria", designer.name);
    put(P1.college, "Colegio profesional", designer.college);
    put(P1.collegiateNumber, "N.º de colegiado", designer.collegiateNumber, centre);
  } else {
    put(P1.authorName, "Autor de la memoria", installer.installerName);
    put(P1.authorId, "NIF del autor", installer.installerId, centre);
    put(P1.authorAddress, "Dirección del autor", installer.address);
    put(P1.authorTown, "Localidad del autor", installer.town);
    put(P1.authorPhone, "Teléfono del autor", installer.phone, centre);
    cross(installer.category === "IBTE" ? P1.specialist : P1.basic, true);
  }
  put(P1.company, "Empresa instaladora", installer.company);
  put(P1.companyNumber, "N.º de empresa instaladora", installer.registration, centre);

  // Lugar y fecha: «En ... A ... DE ... DE 20..»
  const [year, month, day] = dossier.signature.date.split("-");
  put(P1.signPlace, "Lugar", dossier.signature.place, centre);
  put(P1.signDay, "Día", day ? String(Number(day)) : "", centre);
  put(P1.signMonth, "Mes", MONTHS[Number(month) - 1] ?? "", centre);
  put(P1.signYear, "Año", year ? year.slice(2) : "", { align: "left" });

  // ===== Hoja 2 · Datos más significativos =====
  // 4.1 Clasificación
  const kinds = P2.classification;
  const others = new Set(dossier.otherInstallations.map((item) => item.type));
  const marks = new Set<FormField>();
  if (dwelling) marks.add(kinds.dwellings);
  if (dossier.kind === "publicPremises") marks.add(kinds.publicPremises);
  if (dossier.kind === "temporaryWorks") marks.add(kinds.works);
  if (dossier.fireRisk) marks.add(kinds.fireRisk);
  if (dossier.specialPremises.some((item) => item.type === "wet")) marks.add(kinds.wet);
  if (others.has("generating")) marks.add(kinds.generators);
  if (others.has("caravans")) marks.add(kinds.caravans);
  if (others.has("fairs")) marks.add(kinds.temporaryFairs);
  if (dossier.pool.present) marks.add(kinds.poolsFountains);
  if (marks.size === 0) marks.add(kinds.generic);
  marks.forEach((field) => cross(field, true));

  // 4.2 Sistema de instalación: el de las líneas de enlace y el de los circuitos
  const surfaceHint = /superficie|superficial|\bvist[ao]s?\b/i.test(dossier.layoutNote);
  const systems = P2.system;
  const systemOf = (line: Pick<Line, "method"> & { system?: string }): FormField | null => {
    const code = line.system !== undefined ? bt20Code(line as Pick<LinkLine, "system" | "method">) : "";
    if (code === "AERO") return systems.overhead;
    if (code === "ENTR.") return systems.underground;
    if (code === "F.D.P.") return systems.onWalls;
    if (code === "BANDJ.") return systems.trays;
    if (code === "C.P.") return systems.trunking;
    if (code === "MOLD.") return systems.mouldings;
    if (code === "C.E.P.") return systems.busbar;
    if (code === "I.H.C.") return systems.cavities;
    const where = conduitColumn(line, surfaceHint);
    if (where === "embedded") return systems.embeddedConduit;
    if (where === "surface") return systems.surfaceConduit;
    if (where === "buried") return systems.underground;
    return line.method === "C" ? systems.onWalls : null;
  };
  const lines: Array<Pick<Line, "method"> & { system?: string }> = [...(link.lga.present ? [link.lga] : []), link.di, ...dossier.circuits];
  new Set(lines.map(systemOf).filter((field): field is FormField => field !== null)).forEach((field) => cross(field, true));

  // 4.3 Neutro: TT, el de las instalaciones alimentadas desde la red de distribución pública (ITC-BT-08, apdo. 3)
  cross(P2.neutral.tt, true);

  // 4.5 y 4.6 Contactos directos e indirectos (ITC-BT-24): aislamiento y envolventes; corte automático con puesta a tierra y
  // diferenciales; diferencial de 30 mA como protección complementaria; conexiones equipotenciales si las hay
  const rcds = board.mainRcd.present ? [board.mainRcd, ...board.rcds] : board.rcds;
  const hasRcd = rcds.some((rcd) => rcd.sensitivityMa !== null);
  cross(P2.direct.insulation, true);
  cross(P2.direct.enclosures, true);
  cross(P2.direct.rcd, rcds.some((rcd) => rcd.sensitivityMa !== null && rcd.sensitivityMa <= 30));
  cross(P2.indirect.automaticDisconnection, hasRcd);
  cross(P2.indirect.earthing, true);
  cross(P2.indirect.rcd, hasRcd);
  cross(P2.indirect.equipotential, (dossier.bathroom.present && dossier.bathroom.equipotential) || dossier.pool.present);

  // 4.8 Observaciones: la protección contra sobretensiones (la categoría de 4.4 la elige quien firma)
  const surge = surgeProtector(dossier);
  const remarks = [surge ? `Protección contra sobretensiones: ${surge}.` : "", "Esquema unifilar y cálculos justificativos en las hojas adjuntas."]
    .filter(Boolean)
    .join(" ");
  put(P2.remarks, "Observaciones", remarks, { size: 8 });

  // ===== Hoja 3 · Previsión de cargas =====
  let loadsGrouped = 0;
  const rows = P3.rows;
  const writeLoad = (row: (typeof rows)[number], label: string, watts: number | null) => {
    put(row.receiver, label, label);
    put(row.powerW, `${label}: potencia`, watts !== null ? Math.round(watts) : null, right);
    put(row.units, `${label}: unidades`, "1", centre);
    put(row.factor, `${label}: coeficiente`, "1", centre);
    put(row.totalW, `${label}: total`, watts !== null ? Math.round(watts) : null, right);
  };
  if (dwelling) {
    // Una vivienda: su previsión es la de su grado de electrificación (ITC-BT-10), no la suma de circuitos
    writeLoad(rows[0], `Vivienda, electrificación ${supply.grade === "basic" ? "básica" : "elevada"}`, powerW);
    put(P3.totalW, "Potencia total prevista", powerW !== null ? Math.round(powerW) : null, right);
  } else if (circuits.length > 0) {
    const fits = circuits.length <= rows.length;
    const shown = fits ? circuits : circuits.slice(0, rows.length - 1);
    shown.forEach((entry, index) => writeLoad(rows[index], circuitWithPoints(entry.circuit), entry.circuit.powerW));
    if (!fits) {
      const grouped = circuits.slice(rows.length - 1);
      loadsGrouped = grouped.length;
      const watts = grouped.reduce((sum, entry) => sum + (entry.circuit.powerW ?? 0), 0);
      writeLoad(rows[rows.length - 1], `Resto: ${grouped.map((entry) => entry.circuit.code.trim() || entry.circuit.name.trim()).join(", ")}`, watts);
    }
    const total = circuits.reduce((sum, entry) => sum + (entry.circuit.powerW ?? 0), 0);
    put(P3.totalW, "Potencia total prevista", Math.round(total), right);
  }

  // ===== Hoja 5 · Cálculo de líneas =====
  const lineRow = (row: LineRow, label: string, line: Line, watts: number | null, calc: LineResult | null) => {
    const [name, units, power, factor, volts, length, cosPhi, current, type, conductivity, section, maxCurrent, dropV, dropPercent] = row;
    const small: FieldTextOptions = { align: "center", size: 7 };
    put(name, label, label, { size: 7 });
    put(units, `${label}: unidades`, "1", small);
    put(power, `${label}: potencia`, watts !== null ? Math.round(watts) : null, small);
    put(factor, `${label}: coeficiente`, "1", small);
    put(volts, `${label}: tensión`, calc ? num(calc.voltageV) : "", small);
    put(length, `${label}: longitud`, line.lengthM, small);
    put(cosPhi, `${label}: cos φ`, num(line.powerFactor, 2), small);
    put(current, `${label}: intensidad`, calc ? num(calc.designCurrentA, 2) : "", small);
    put(type, `${label}: tipo de conductor`, line.cable.trim() || (line.material === "copper" ? "Cu" : "Al"), small);
    put(conductivity, `${label}: conductividad`, calc ? num(calc.conductivity, 1) : "", small);
    put(section, `${label}: sección`, conductorsText(line, line.lineType), small);
    put(maxCurrent, `${label}: intensidad máxima`, calc?.ampacityA != null ? num(calc.ampacityA, 1) : "", small);
    put(dropV, `${label}: caída en V`, calc?.dropV != null ? num(calc.dropV, 2) : "", small);
    put(dropPercent, `${label}: caída en %`, calc?.dropPercent != null ? num(calc.dropPercent, 2) : "", small);
  };
  const calcRows = [...P5.rows];
  if (link.lga.present && link.lga.sectionMm2 !== null) lineRow(calcRows.shift()!, "Línea general de alimentación", link.lga, link.lga.powerW, result.lga);
  if (link.di.sectionMm2 !== null) lineRow(calcRows.shift()!, "Derivación individual", link.di, result.diPowerW, result.di);
  circuits.slice(0, calcRows.length).forEach((entry, index) =>
    lineRow(calcRows[index], [entry.circuit.code.trim(), entry.circuit.name.trim()].filter(Boolean).join(" "), entry.circuit, entry.circuit.powerW, entry.line),
  );
  const annexCodes = circuits.slice(calcRows.length).map((entry) => entry.circuit.code.trim() || entry.circuit.name.trim());

  // ===== Hoja 6 · Esquema unifilar (o diagrama de bloques si no cabe; el completo va en las hojas adjuntas) =====
  const area = P6.unifilar;
  const unifilarBox = { x: area.x + 4, y: area.y + 4, width: area.w - 8, height: area.h - 8 };
  let blockDiagram = false;
  if (dossier.circuits.length > 0) {
    if (compactUnifilarFits(dossier, unifilarBox)) {
      pages[5].push(...drawUnifilar(dossier, result, unifilarBox, { compact: false }));
    } else {
      blockDiagram = true;
      pages[5].push(...drawBlockDiagram(dossier, unifilarBox));
    }
  }

  // ===== Hoja 7 · Croquis: el del plano (sin plano, lo dibuja quien firma), con el emplazamiento y la nota del trazado =====
  const notes = [dossier.locationNote.trim() ? `Emplazamiento: ${dossier.locationNote.trim()}` : "", layoutText(dossier)].filter(Boolean).join("\n");
  const sketch = sketchInField(dossier, P7.sketch, notes);
  pages[6].push(...sketch.items);
  put(sketch.note, "Croquis de la instalación", notes, { size: sketch.noteSize });

  const { width, height } = MTD_ASTURIAS_SOURCE.pageSize;
  const landscape: readonly number[] = MTD_ASTURIAS_SOURCE.landscapePages;
  const docPages: DocPage[] = pages.map((items, index) => {
    const turned = landscape.includes(index + 1);
    return {
      label: `Memoria técnica de diseño, hoja ${index + 1} de ${pages.length}`,
      width: turned ? height : width,
      height: turned ? width : height,
      template: { pdf: MTD_ASTURIAS_FILES.pdf, pageIndex: index, image: MTD_ASTURIAS_FILES.image(index + 1) },
      items,
    };
  });

  return {
    file: { title: "Memoria técnica de diseño (Asturias)", fileName: "memoria-tecnica-de-diseno", pages: docPages },
    overflow,
    annexCodes,
    loadsGrouped,
    blockDiagram,
    sketchWhole: sketch.whole,
  };
}
