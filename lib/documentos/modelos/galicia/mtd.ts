// Memoria técnica de diseño de Galicia: escribe los datos del expediente sobre
// el impreso de la Xunta del procedimiento IN614C (ver origen.ts), cada uno
// dentro de su casilla.
//
// El impreso tiene cinco hojas: 1) titular, localización e instalador,
// edificios, características de los circuitos (10 filas) y firma; 2) cuadro
// resumen del cálculo y plano de emplazamiento; 3) memoria; 4) esquema
// unifilar; 5) croquis del trazado. Los planos los dibuja quien firma: aquí
// solo se escriben las notas del expediente.

import { formatCompact, formatNumber } from "@/lib/formato";
import { type CircuitResult, type DossierResult, type LineResult } from "../../calculo";
import { fieldText, type DocFile, type DocPage, type FieldTextOptions, type FormField, type OverflowNote, type PageItem } from "../../pagina";
import type { Circuit, Dossier, InstallationKind, Line } from "../../tipos";
import { compactUnifilarFits, drawBlockDiagram, drawUnifilar } from "../../unifilar";
import { conduitColumn } from "../cataluna/mtd";
import { cableRatedKv, num } from "../comunes";
import { sketchInField } from "../croquis";
import { descriptiveText, layoutText } from "../descripcion";
import { P1, P2, P3, P4, P5 } from "./casillas";
import { MTD_GALICIA_FILES, MTD_GALICIA_SOURCE } from "./origen";

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

/** Fila de la tabla «Edificios» que corresponde a cada clase de instalación (0 vivendas … 3 garaxe). */
const BUILDING_ROW: Partial<Record<InstallationKind, number>> = {
  dwelling: 0,
  detachedDwelling: 0,
  premises: 1,
  publicPremises: 1,
  commonServices: 2,
  garageNatural: 3,
  garageForced: 3,
};

export interface MtdGaliciaResult {
  file: DocFile;
  overflow: OverflowNote[];
  /** `true` si el unifilar no cabe en su recuadro y se pone un diagrama de bloques. */
  blockDiagram: boolean;
  /** Circuitos que no caben en la tabla de la hoja 1 (10 filas) y van solo en la hoja de cálculos. */
  annexCodes: string[];
  /** El croquis del trazado va entero en su hoja del impreso: no hace falta otra. */
  sketchWhole: boolean;
}

/** Sección como la pide la tabla: «2×2,5+T2,5» no cabe; basta la de fase, «2,5». */
function sectionText(line: Pick<Line, "sectionMm2">): string {
  return line.sectionMm2 === null ? "" : formatCompact(line.sectionMm2);
}

/** Clase de aislamiento según la designación del cable: «0,6/1 kV» o «450/750 V». */
function insulationClass(cable: string): string {
  const rated = cableRatedKv(cable);
  return rated === "0,6/1" ? "0,6/1 kV" : rated ? "450/750 V" : "";
}

/** Tipo de montaje en palabras: tubo empotrado o en superficie, enterrado o sin tubo. */
function mountingText(line: Pick<Line, "method"> & { system?: string }, surfaceHint: boolean): string {
  const where = conduitColumn(line, surfaceHint);
  if (where === "embedded") return "Tubo empotrado";
  if (where === "surface") return "Tubo en superficie";
  if (where === "buried") return "Enterrado";
  return line.system?.trim() || (line.method === "C" ? "Sobre pared" : "Al aire");
}

function circuitName(circuit: Circuit): string {
  return circuit.name.trim() || circuit.code.trim();
}

function receiversText(circuit: Circuit): string {
  if (circuit.points === null) return "";
  if (circuit.use === "lighting") return `${circuit.points} ${circuit.points === 1 ? "punto de luz" : "puntos de luz"}`;
  return `${circuit.points} ${circuit.points === 1 ? "toma" : "tomas"}`;
}

/** Rellena el impreso gallego de la memoria técnica de diseño. */
export function buildMtdGalicia(dossier: Dossier, result: DossierResult): MtdGaliciaResult {
  const pages: PageItem[][] = Array.from({ length: MTD_GALICIA_SOURCE.pages }, () => []);
  const overflow: OverflowNote[] = [];
  const put = (field: FormField, label: string, value: string | number | null, options?: FieldTextOptions) => {
    const textValue = typeof value === "number" ? num(value) : (value ?? "");
    if (!textValue.trim()) return;
    const drawn = fieldText(field, textValue, { size: 8.5, ...options });
    pages[field.page - 1].push(...drawn.items);
    if (drawn.truncated) overflow.push({ field: label, text: textValue });
  };
  const centre: FieldTextOptions = { align: "center" };
  const right: FieldTextOptions = { align: "right" };
  const { holder, site, supply, link, installer } = dossier;

  // ===== Hoja 1 =====
  put(P1.holderName, "Titular", holder.name);
  put(P1.holderId, "NIF del titular", holder.idNumber, centre);
  // Localización: la vía con su número (el código postal va con el concello, que no tiene otra casilla)
  put(P1.siteAddress, "Localización", site.address);
  put(P1.siteProvince, "Provincia", site.province);
  put(P1.siteTown, "Concello", [site.postalCode, site.town].filter((part) => part.trim()).join(" "));
  put(P1.installerName, "Instalador", installer.installerName);
  put(P1.installerId, "NIF del instalador", installer.installerId, centre);
  put(P1.company, "Empresa instaladora", installer.company);
  put(P1.companyId, "NIF de la empresa", installer.companyId, centre);

  // Edificios: la fila de la clase de instalación (una unidad) y el total
  const buildingRow = BUILDING_ROW[dossier.kind];
  const powerW = supply.plannedPowerW ?? (result.installedPowerW > 0 ? result.installedPowerW : null);
  if (buildingRow !== undefined) {
    const row = P1.buildings[buildingRow];
    put(row.unitPowerW, "Potencia unitaria", powerW, right);
    put(row.count, "Número", "1", centre);
    put(row.surface, "Superficie", site.surfaceM2, right);
    put(row.totalPowerW, "Potencia total", powerW, right);
  }
  put(P1.buildings[4].totalPowerW, "Potencia total del edificio", powerW, right);

  // Características de los circuitos: uno por fila, en el orden del cuadro
  const rows = P1.circuits;
  const shown = result.circuits.slice(0, rows.length);
  shown.forEach((entry, index) => {
    const { circuit, line } = entry;
    const fields = rows[index];
    put(fields.name, "Circuito", circuitName(circuit));
    put(fields.number, "Número de circuito", circuit.code, centre);
    put(fields.voltage, "Tensión", line.voltageV, centre);
    put(fields.section, "Sección", sectionText(circuit), centre);
    put(fields.conduit, "Diámetro del tubo", circuit.conduitMm, centre);
    put(fields.breaker, "Interruptor automático", circuit.protectionA, centre);
    put(fields.receivers, "Receptores", receiversText(circuit));
  });
  const annexCodes = result.circuits.slice(rows.length).map((entry) => entry.circuit.code.trim() || entry.circuit.name.trim());

  const [year, month, day] = dossier.signature.date.split("-");
  put(P1.place, "Lugar", dossier.signature.place);
  put(P1.day, "Día", day ? String(Number(day)) : "", centre);
  put(P1.month, "Mes", MONTHS[Number(month) - 1] ?? "", centre);
  put(P1.year, "Año", year ?? "", centre);

  // ===== Hoja 2 · Cuadro resumen del cálculo =====
  // Los circuitos no dicen si el tubo va en superficie: solo si lo dice la nota del trazado (como en Cataluña)
  const surfaceHint = /superficie|superficial|\bvist[ao]s?\b/i.test(dossier.layoutNote);
  const summaryRow = (index: number, line: Pick<Line, "lengthM" | "sectionMm2" | "cable" | "method"> & { system?: string }, calc: LineResult | null, label: string) => {
    const fields = P2.summary[index];
    put(fields.lengthM, `${label}: longitud`, line.lengthM, centre);
    put(fields.insulation, `${label}: aislamiento`, insulationClass(line.cable), centre);
    put(fields.mounting, `${label}: montaje`, mountingText(line, surfaceHint), { size: 7.5 });
    put(fields.currentA, `${label}: intensidad`, calc?.designCurrentA != null ? formatNumber(calc.designCurrentA, 2) : "", centre);
    put(fields.section, `${label}: sección`, sectionText(line), centre);
    put(fields.dropV, `${label}: caída en V`, calc?.dropV != null ? formatNumber(calc.dropV, 2) : "", centre);
    put(fields.dropPercent, `${label}: caída en %`, calc?.dropPercent != null ? formatNumber(calc.dropPercent, 2) : "", centre);
  };
  // Fila 0 · acometida: la da la distribuidora. Filas 3 y 5 · líneas secundarias: no hay subcuadros
  if (link.lga.present) summaryRow(1, link.lga, result.lga, "LGA");
  if (link.di.sectionMm2 !== null) summaryRow(2, link.di, result.di, "Derivación individual");
  const worst = (id: string | null): CircuitResult | undefined => result.circuits.find((entry) => entry.circuit.id === id);
  const lighting = worst(result.worstLightingId);
  if (lighting) summaryRow(4, lighting.circuit, lighting.line, "Derivación más desfavorable en alumbrado");
  const power = worst(result.worstPowerId);
  if (power) summaryRow(6, power.circuit, power.line, "Derivación más desfavorable en fuerza");

  // Plano de emplazamiento: lo dibuja quien firma; aquí va la nota del expediente, si la hay
  put(P2.location, "Plano de emplazamiento", dossier.locationNote.trim() ? `Emplazamiento: ${dossier.locationNote.trim()}` : "", { size: 9 });

  // ===== Hoja 3 · Memoria =====
  put(P3.memory, "Memoria", descriptiveText(dossier, result).join("\n"), { size: 9.5 });

  // ===== Hoja 4 · Esquema unifilar (o diagrama de bloques si no cabe; el completo va en la hoja adjunta) =====
  const area = P4.unifilar;
  const unifilarBox = { x: area.x + 3, y: area.y + 3, width: area.w - 6, height: area.h - 6 };
  let blockDiagram = false;
  if (dossier.circuits.length > 0) {
    if (compactUnifilarFits(dossier, unifilarBox)) {
      pages[3].push(...drawUnifilar(dossier, result, unifilarBox, { compact: false }));
    } else {
      blockDiagram = true;
      pages[3].push(...drawBlockDiagram(dossier, unifilarBox));
      put(P4.notes, "Observaciones del unifilar", "Por número de circuitos, el esquema unifilar completo va en la hoja adjunta.", { size: 9 });
    }
  }

  // ===== Hoja 5 · Croquis del trazado: el del plano; sin plano, lo dibuja quien firma. La nota va en sus observaciones =====
  const sketch = sketchInField(dossier, P5.layout, "");
  pages[4].push(...sketch.items);
  put(P5.notes, "Observaciones del croquis", [layoutText(dossier), sketch.partial ? "El croquis completo va en la hoja adjunta." : ""].filter(Boolean).join(" "), { size: 9 });

  const { width, height } = MTD_GALICIA_SOURCE.pageSize;
  const docPages: DocPage[] = pages.map((items, index) => ({
    label: `Memoria técnica de diseño, hoja ${index + 1} de ${pages.length}`,
    width,
    height,
    template: { pdf: MTD_GALICIA_FILES.pdf, pageIndex: index, image: MTD_GALICIA_FILES.image(index + 1) },
    items,
  }));

  return {
    file: { title: "Memoria técnica de diseño (Galicia)", fileName: "memoria-tecnica-de-diseno", pages: docPages },
    overflow,
    blockDiagram,
    annexCodes,
    sketchWhole: sketch.whole,
  };
}
