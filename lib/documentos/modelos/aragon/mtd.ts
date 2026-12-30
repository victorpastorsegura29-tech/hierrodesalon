// Memoria técnica de diseño de Aragón: escribe los datos del expediente sobre
// el modelo C0001 del Gobierno de Aragón (ver origen.ts), cada uno dentro de
// su casilla.
//
// El modelo tiene dos hojas: 1) titular, emplazamiento, características
// generales, protecciones, puesta a tierra, características específicas y
// previsión de cargas; 2) justificación de las líneas (13 filas), memoria
// descriptiva (dos renglones), esquema unifilar y quién hace la memoria. Lo
// que no cabe va en hojas adicionales, como prevé el propio impreso.

import { formatCompact, formatNumber } from "@/lib/formato";
import { isDwelling, type CircuitResult, type DossierResult, type LineResult } from "../../calculo";
import { fieldCross, fieldText, text, INK, type DocFile, type DocPage, type FieldTextOptions, type FormField, type OverflowNote, type PageItem } from "../../pagina";
import { sanitizeText, wrapText } from "../../texto";
import type { Circuit, Dossier, InstallationKind, Line } from "../../tipos";
import { compactUnifilarFits, drawBlockDiagram, drawUnifilar } from "../../unifilar";
import { industryWithRisk, kw, lgaWithFuse, material, num, rcdSensitivities, splitAddress } from "../comunes";
import { descriptionSheet, descriptiveText } from "../descripcion";
import { KIND_NAMES } from "../hojas";
import { P1, P2 } from "./casillas";
import { MTD_ARAGON_FILES, MTD_ARAGON_SOURCE } from "./origen";

/**
 * Uso según la tabla 1 del Anexo II de la Orden de 5 de octubre de 2017 (nota
 * 1 del impreso). Solo los que encajan sin duda; una vivienda en un edificio
 * no tiene fila propia para un solo certificado y se deja sin código.
 */
const ARAGON_USES: Partial<Record<InstallationKind, { code: string; name: string }>> = {
  detachedDwelling: { code: "1B", name: "Vivienda unifamiliar" },
  premises: { code: "1C", name: "Local u oficina sin consideración de pública concurrencia" },
  commonServices: { code: "1D", name: "Servicios comunes sin riesgos especiales en edificios" },
  publicPremises: { code: "2B", name: "Local de pública concurrencia" },
  garageForced: { code: "3C", name: "Garaje con ventilación forzada" },
  garageNatural: { code: "3D", name: "Garaje con ventilación natural con n.º de plazas > 5" },
  temporaryWorks: { code: "7A", name: "Instalación temporal para maquinaria de obras en construcción" },
  outdoorLighting: { code: "9A", name: "Instalaciones de alumbrado exterior" },
  industry: { code: "14A", name: "Industrias en general" },
};

export interface MtdAragonResult {
  file: DocFile;
  overflow: OverflowNote[];
  /** Código de uso de la tabla 1 escrito en el impreso, o `null` si se deja sin código. */
  useCode: string | null;
  /** `true` si el unifilar no cabe en su recuadro y se pone un diagrama de bloques. */
  blockDiagram: boolean;
  /** `true` si la memoria descriptiva no cabe en sus dos renglones y va en hoja adicional. */
  descriptionSheet: boolean;
  /** Líneas que no caben en la tabla de justificación (13 filas) y van solo en la hoja de cálculos. */
  annexCodes: string[];
  /** Circuitos que no caben en la tabla de alumbrado o de fuerza (6 filas cada una) y van juntos en «Resto». */
  loadsGrouped: number;
}

/** Uso de la instalación: código y nombre de la tabla 1 y, si lo hay, el uso concreto. */
export function aragonUse(dossier: Dossier): { code: string | null; text: string } {
  // Con un riesgo especial le toca otra fila de la tabla 1, que el expediente no sabe cuál es
  const entry = industryWithRisk(dossier) ? undefined : ARAGON_USES[dossier.kind];
  const use = dossier.site.use.trim();
  // Un garaje con 5 plazas o menos no está en la tabla 1
  const garageOutOfTable = dossier.kind === "garageNatural" && dossier.site.parkingSpaces !== null && dossier.site.parkingSpaces <= 5;
  if (!entry || garageOutOfTable) return { code: null, text: use || KIND_NAMES[dossier.kind] };
  const extra = use && use.toLowerCase() !== entry.name.toLowerCase() && use.toLowerCase() !== KIND_NAMES[dossier.kind].toLowerCase() ? ` (${use})` : "";
  return { code: entry.code, text: `${entry.code} · ${entry.name}${extra}` };
}

/** Tipo de la línea según la nota 6 del impreso: aérea, subterránea o interior. */
function lineKind(system: string): string {
  const value = system.toLowerCase();
  if (/enterrad|subterr/.test(value)) return "Subterránea";
  if (/a[ée]re|posad|tensad|fachada/.test(value)) return "Aérea";
  return "Interior";
}

/** Nombre del circuito en las tablas: «C1 Alumbrado (8 puntos)». */
function circuitName(circuit: Circuit): string {
  const points =
    circuit.points !== null ? ` (${circuit.points} ${circuit.use === "lighting" ? (circuit.points === 1 ? "punto" : "puntos") : circuit.points === 1 ? "toma" : "tomas"})` : "";
  return `${[circuit.code.trim(), circuit.name.trim()].filter(Boolean).join(" ")}${points}`;
}

/** Rellena el modelo aragonés C0001 de la memoria técnica de diseño. */
export function buildMtdAragon(dossier: Dossier, result: DossierResult): MtdAragonResult {
  const pages: PageItem[][] = Array.from({ length: MTD_ARAGON_SOURCE.pages }, () => []);
  const overflow: OverflowNote[] = [];
  const put = (field: FormField, label: string, value: string | number | null, options?: FieldTextOptions) => {
    const textValue = typeof value === "number" ? num(value) : (value ?? "");
    if (!textValue.trim()) return;
    const drawn = fieldText(field, textValue, { size: 8, ...options });
    pages[field.page - 1].push(...drawn.items);
    if (drawn.truncated) overflow.push({ field: label, text: textValue });
  };
  const cross = (field: FormField, on: boolean) => {
    if (on) pages[field.page - 1].push(...fieldCross(field));
  };
  const centre: FieldTextOptions = { align: "center" };
  const right: FieldTextOptions = { align: "right" };
  const { holder, site, supply, link, board, installer, designer } = dossier;

  // ===== Hoja 1 =====
  // Titular
  put(P1.holderName, "Titular", holder.name);
  put(P1.holderId, "NIF del titular", holder.idNumber);
  put(P1.email, "Correo del titular", holder.email);
  put(P1.phone, "Teléfono del titular", holder.phone);

  // Emplazamiento: la dirección se parte solo si está clara; si no, va entera en «Calle/Plaza/Otros»
  const address = splitAddress(site.address);
  put(P1.street, "Emplazamiento", address.street);
  put(P1.numberFloor, "Número y piso", [address.number, [address.floor, address.door].filter(Boolean).join(" ")].filter(Boolean).join(", "));
  put(P1.province, "Provincia", site.province);
  put(P1.town, "Localidad", site.town);
  put(P1.postalCode, "Código postal", site.postalCode, centre);
  put(P1.denomination, "Denominación", site.use.trim() || KIND_NAMES[dossier.kind]);

  // Objeto de la memoria
  const majorModification = dossier.work === "modification" && dossier.existing.majorModification === true;
  cross(P1.workNew, dossier.work === "new");
  cross(P1.workExtension, dossier.work === "extension");
  cross(P1.workModification, dossier.work === "modification" && !majorModification);
  cross(P1.workMajorModification, majorModification);

  // Características generales
  const use = aragonUse(dossier);
  put(P1.use, "Uso de la instalación", use.text);
  // Nota 2: la potencia ampliada es 0 en una instalación nueva o una modificación; en una ampliación la pone quien firma
  if (dossier.work !== "extension") put(P1.extendedKw, "Potencia ampliada", "0", right);
  put(P1.installedKw, "Potencia instalada", result.installedPowerW > 0 ? kw(result.installedPowerW) : "", right);
  const singlePhase = supply.lineType === "singlePhase";
  put(P1.voltage, "Tensión", singlePhase ? "230" : "400", right);
  put(P1.phases, "Fases", singlePhase ? "1" : "3", centre);
  put(P1.neutral, "Neutro", "Sí", centre);

  // Línea general de alimentación o, si no se ejecuta, derivación individual (la acometida la da la distribuidora)
  const feeder = link.lga.present ? link.lga : link.di;
  put(P1.lineType, "Tipo de línea", lineKind(feeder.system));
  put(P1.lineSection, "Sección de la línea", feeder.sectionMm2 !== null ? `${formatCompact(feeder.sectionMm2)} ${material(feeder)}` : "", right);

  // Protecciones: interruptor general y diferencial (el general, si lo hay; si no, los del cuadro)
  put(P1.mainBreakerA, "Interruptor general", board.mainBreakerA, right);
  const rcds = board.mainRcd.present ? [{ ratedA: board.mainRcd.ratedA, sensitivityMa: board.mainRcd.sensitivityMa }] : board.rcds;
  const distinct = (values: Array<number | null>) => [...new Set(values.filter((value): value is number => value !== null))].sort((a, b) => a - b);
  put(P1.rcdA, "Interruptor diferencial", distinct(rcds.map((rcd) => rcd.ratedA)).map((value) => formatCompact(value)).join(" / "), right);
  put(P1.sensitivityMa, "Sensibilidad", rcdSensitivities(board), right);

  // Puesta a tierra: resistencia prevista y sección del conductor que se ha descrito. En una vivienda de
  // un edificio suele ser la línea principal de tierra del edificio; si lo dice, va en su casilla
  put(P1.earthOhm, "Resistencia de diseño", link.earth.resistanceOhm !== null ? formatCompact(link.earth.resistanceOhm, 1) : "", right);
  const bondSection = /(\d+(?:[.,]\d+)?)\s*mm/i.exec(link.earth.bondConductor);
  const mainEarth = /principal/i.test(link.earth.bondConductor);
  put(mainEarth ? P1.mainEarthSection : P1.bondSection, mainEarth ? "Línea principal de tierra" : "Línea de enlace", bondSection ? bondSection[1].replace(".", ",") : "", right);

  // Características específicas (solo las que se saben por el expediente)
  const others = new Set(dossier.otherInstallations.map((other) => other.type));
  cross(P1.specific[0], others.has("homeAutomation"));
  cross(P1.specific[5], dossier.fireRisk);
  cross(P1.specific[7], others.has("luminousSigns"));
  cross(P1.specific[8], others.has("generating") || (supply.inverterKw ?? 0) > 0);

  // Previsión de cargas
  let loadsGrouped = 0;
  if (isDwelling(dossier.kind)) {
    // Apartado 3 de la ITC-BT-10: una vivienda, con su grado y su demanda
    const demandW = supply.plannedPowerW ?? (result.installedPowerW > 0 ? result.installedPowerW : null);
    const row = P1.dwellings[0];
    put(row.grade, "Grado de electrificación", supply.grade === "basic" ? "Básico" : "Elevado", centre);
    put(row.count, "N.º de viviendas", "1", centre);
    put(row.surface, "Superficie", site.surfaceM2, right);
    put(row.demandW, "Demanda por vivienda", demandW, right);
    put(P1.prevA, "Prevista (A)", demandW, right);
    put(P1.totalBuilding, "Carga total del edificio", demandW, right);
  } else {
    // Apartado 4 de la ITC-BT-10: receptores de alumbrado y de fuerza, un circuito por fila
    const table = (rows: ReadonlyArray<{ name: FormField; powerW: FormField }>, entries: CircuitResult[], label: string): number => {
      const fits = entries.length <= rows.length;
      const shown = fits ? entries : entries.slice(0, rows.length - 1);
      shown.forEach((entry, index) => {
        put(rows[index].name, label, circuitName(entry.circuit));
        put(rows[index].powerW, `${label}: potencia`, entry.circuit.powerW, right);
      });
      if (fits) return 0;
      const grouped = entries.slice(rows.length - 1);
      const last = rows[rows.length - 1];
      put(last.name, label, `Resto: ${grouped.map((entry) => entry.circuit.code.trim() || entry.circuit.name.trim()).join(", ")}`);
      put(last.powerW, `${label}: potencia`, grouped.reduce((sum, entry) => sum + (entry.circuit.powerW ?? 0), 0), right);
      return grouped.length;
    };
    const lighting = result.circuits.filter((entry) => entry.circuit.use === "lighting");
    const power = result.circuits.filter((entry) => entry.circuit.use === "power");
    loadsGrouped = table(P1.lighting, lighting, "Alumbrado") + table(P1.power, power, "Fuerza");
    const sum = (entries: CircuitResult[]) => entries.reduce((total, entry) => total + (entry.circuit.powerW ?? 0), 0);
    if (lighting.length > 0) put(P1.totalLighting, "Total alumbrado", sum(lighting), right);
    if (power.length > 0) put(P1.totalPower, "Total fuerza", sum(power), right);
    if (result.circuits.length > 0) put(P1.totalLoad, "Carga total prevista", sum(lighting) + sum(power), right);
  }
  put(P1.installations, "N.º de instalaciones", "1", centre);

  // ===== Hoja 2 =====
  // Justificación: LGA, derivación individual y circuitos, una fila cada uno
  const rows: Array<{ name: string; line: Pick<Line, "lengthM" | "sectionMm2" | "material" | "protectionA">; powerW: number | null; calc: LineResult | null }> = [];
  if (link.lga.present) rows.push({ name: "Línea general de alimentación", line: lgaWithFuse(dossier), powerW: link.lga.powerW, calc: result.lga });
  rows.push({ name: "Derivación individual", line: link.di, powerW: result.diPowerW, calc: result.di });
  for (const entry of result.circuits) rows.push({ name: circuitName(entry.circuit), line: entry.circuit, powerW: entry.circuit.powerW, calc: entry.line });
  const fieldsRows = P2.rows;
  rows.slice(0, fieldsRows.length).forEach((row, index) => {
    const fields = fieldsRows[index];
    const label = row.name;
    put(fields.name, label, row.name);
    put(fields.powerW, `${label}: potencia`, row.powerW, centre);
    put(fields.voltageV, `${label}: tensión`, row.calc ? row.calc.voltageV : null, centre);
    put(fields.currentA, `${label}: intensidad`, row.calc?.designCurrentA != null ? formatNumber(row.calc.designCurrentA, 2) : "", centre);
    put(fields.lengthM, `${label}: longitud`, row.line.lengthM, centre);
    put(fields.section, `${label}: sección`, row.line.sectionMm2 !== null ? `${formatCompact(row.line.sectionMm2)} ${material(row.line)}` : "", centre);
    put(fields.ampacityA, `${label}: intensidad admisible`, row.calc?.ampacityA != null ? formatCompact(row.calc.ampacityA, 1) : "", centre);
    put(fields.dropPercent, `${label}: caída`, row.calc?.dropPercent != null ? formatNumber(row.calc.dropPercent, 2) : "", centre);
    put(fields.protectionA, `${label}: protección`, row.line.protectionA, centre);
  });
  const annexCodes = rows.slice(fieldsRows.length).map((row) => row.name);
  // La hoja de cálculos va siempre adjunta, pero solo se marca si hay líneas que no caben aquí
  cross(P2.moreCalculations, annexCodes.length > 0);

  // Memoria descriptiva: dos renglones; si no cabe, entera en una hoja adicional
  const size = 8;
  const [first, second] = P2.description;
  const words = descriptiveText(dossier, result).map((sentence) => sanitizeText(sentence)).join(" ");
  const firstLines = wrapText(words, first.w - 4, size);
  const rest = firstLines.slice(1).join(" ");
  const secondLines = rest ? wrapText(rest, second.w - 4, size) : [];
  const needsSheet = secondLines.length > 1;
  const lines = needsSheet
    ? [...wrapText(words, first.w - 4, size).slice(0, 1), "(Sigue en la hoja adicional de memoria descriptiva.)"]
    : [firstLines[0] ?? "", secondLines[0] ?? ""];
  lines.forEach((line, index) => {
    const field = P2.description[index];
    if (line) pages[1].push(text(field.x + 2, field.y + field.h - 2.5, line, size, { color: INK }));
  });
  cross(P2.moreDescription, needsSheet);

  // Esquema unifilar (o diagrama de bloques si no cabe; el unifilar completo va en hoja adicional)
  const area = P2.unifilar;
  const unifilarBox = { x: area.x + 2, y: area.y + 2, width: area.w - 4, height: area.h - 4 };
  let blockDiagram = false;
  if (dossier.circuits.length > 0) {
    if (compactUnifilarFits(dossier, unifilarBox)) {
      pages[1].push(...drawUnifilar(dossier, result, unifilarBox, { compact: true }));
    } else {
      blockDiagram = true;
      pages[1].push(...drawBlockDiagram(dossier, unifilarBox));
    }
  }
  cross(P2.moreUnifilar, blockDiagram);

  // Quién hace la memoria
  if (designer.signs) {
    cross(P2.byTechnician, true);
    put(P2.techName, "Técnico", designer.name);
    put(P2.college, "Colegio", designer.college);
    put(P2.collegiateNumber, "N.º de colegiado", designer.collegiateNumber, centre);
  } else {
    cross(P2.byCompany, true);
    put(P2.company, "Empresa instaladora", installer.company);
    put(P2.companyId, "NIF de la empresa", installer.companyId, centre);
    // Representante: el instalador habilitado que firma por la empresa, si no es la misma persona
    if (installer.installerName.trim() && installer.installerName.trim().toLowerCase() !== installer.company.trim().toLowerCase()) {
      put(P2.representative, "Representante", installer.installerName);
      put(P2.representativeId, "NIF del representante", installer.installerId, centre);
    }
    put(P2.companyAddress, "Dirección de la empresa", [installer.address, installer.town].map((part) => part.trim()).filter(Boolean).join(", "));
  }

  const { width, height } = MTD_ARAGON_SOURCE.pageSize;
  const docPages: DocPage[] = pages.map((items, index) => ({
    label: `Memoria técnica de diseño, hoja ${index + 1} de ${pages.length}`,
    width,
    height,
    template: { pdf: MTD_ARAGON_FILES.pdf, pageIndex: index, image: MTD_ARAGON_FILES.image(index + 1) },
    items,
  }));
  if (needsSheet) docPages.push(...descriptionSheet(dossier, result, "Hoja adicional del modelo C0001 (Aragón)"));

  return {
    file: { title: "Memoria técnica de diseño (Aragón)", fileName: "memoria-tecnica-de-diseno", pages: docPages },
    overflow,
    useCode: use.code,
    blockDiagram,
    descriptionSheet: needsSheet,
    annexCodes,
    loadsGrouped,
  };
}
