// Memoria técnica de diseño de Canarias: escribe los datos del expediente
// sobre el impreso del Gobierno de Canarias (MTD BT del trámite 3158, ver
// origen.ts), cada uno dentro de su casilla.
//
// El impreso tiene once hojas: 1) titular, ubicación y características
// eléctricas; 2) edificios de viviendas, servicios generales y garaje; 3)
// locales, oficinas e industrias; 4) almacenes y suministros singulares (luz
// de obra...); 5) memoria descriptiva; 6) cuadro resumen de cálculo; 7) croquis
// del trazado; 8) esquema unifilar; 9) croquis de situación; 10) página
// complementaria; 11) quién hace la memoria. Las hojas 1 a 10 llevan al pie
// los datos de quien firma. Van todas, aunque alguna quede en blanco, porque
// el impreso las numera «1/11» a «11/11».

import { formatCompact, formatNumber } from "@/lib/formato";
import { protectiveConductorSection } from "@/lib/calc/seccion-cable";
import { isDwelling, type CircuitResult, type DossierResult, type LineResult } from "../../calculo";
import { fieldCross, fieldText, type DocFile, type DocPage, type FieldTextOptions, type FormField, type OverflowNote, type PageItem } from "../../pagina";
import { fitText } from "../../texto";
import type { Circuit, Dossier, InstallationKind, Line } from "../../tipos";
import { compactUnifilarFits, drawBlockDiagram, drawUnifilar } from "../../unifilar";
import { conduitColumn } from "../cataluna/mtd";
import { cableRatedKv, circuitWithPoints, conductorsText, material, mostSignificant, num, splitAddress, surgeProtector } from "../comunes";
import { sketchInField } from "../croquis";
import { descriptiveText, layoutText } from "../descripcion";
import { KIND_NAMES } from "../hojas";
import { CALC, CALC_ROWS, FOOTERS, P1, P11, P2, P3, P4, P5, P7, P8, P9 } from "./casillas";
import { MTD_CANARIAS_FILES, MTD_CANARIAS_SOURCE } from "./origen";

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

/** Qué hoja de previsión de cargas se rellena según la clase de instalación. */
type LoadSheet = "dwelling" | "commonServices" | "garage" | "premises" | "singular";

function loadSheet(kind: InstallationKind): LoadSheet {
  if (isDwelling(kind)) return "dwelling";
  if (kind === "commonServices") return "commonServices";
  if (kind === "garageNatural" || kind === "garageForced") return "garage";
  if (kind === "temporaryWorks") return "singular";
  return "premises";
}

export interface MtdCanariasResult {
  file: DocFile;
  overflow: OverflowNote[];
  /** `true` si el unifilar no cabe en su recuadro y se pone un diagrama de bloques. */
  blockDiagram: boolean;
  /** Circuitos que no caben en el cuadro resumen de la hoja 6 (solo pide los más importantes) y van solo en la hoja de cálculos. */
  annexCodes: string[];
  /** Circuitos que no caben en las tablas de receptores y van juntos en «Resto». */
  loadsGrouped: number;
  /** El croquis del trazado va entero en su hoja del impreso: no hace falta otra. */
  sketchWhole: boolean;
}

/** Tensión asignada en palabras cortas para el cuadro de cálculo. */
function ratedText(cable: string): string {
  const rated = cableRatedKv(cable);
  return rated === "0,6/1" ? "0,6/1 kV" : rated ? "450/750" : "";
}

/** Valores distintos de una lista, ordenados, con la coma decimal: «1,5 / 2,5 / 4». */
function distinctText(values: Array<number | null>, separator = " / "): string {
  return [...new Set(values.filter((value): value is number => value !== null))]
    .sort((a, b) => a - b)
    .map((value) => formatCompact(value))
    .join(separator);
}

/** Canalización en palabras: tubo empotrado o en superficie, enterrado o sin tubo. */
function conduitWords(line: Pick<Line, "method"> & { system?: string }, surfaceHint: boolean): string {
  const where = conduitColumn(line, surfaceHint);
  if (where === "embedded") return "Tubo empotrado";
  if (where === "surface") return "Tubo en superficie";
  if (where === "buried") return "Tubo enterrado";
  return line.system?.trim() || (line.method === "C" ? "Sobre pared" : "Al aire");
}

/** Magnetotérmicos como pide la hoja de instrucciones: calibres y cuántos de cada uno, «25-16-10 / 1-3-2». */
export function breakersText(circuits: ReadonlyArray<Pick<Circuit, "protectionA">>): string {
  const count = new Map<number, number>();
  for (const circuit of circuits) if (circuit.protectionA !== null) count.set(circuit.protectionA, (count.get(circuit.protectionA) ?? 0) + 1);
  const ratings = [...count.keys()].sort((a, b) => b - a);
  if (ratings.length === 0) return "";
  return `${ratings.map((value) => formatCompact(value)).join("-")} / ${ratings.map((value) => count.get(value)).join("-")}`;
}

/** Caída de la LGA, en %: 0 si no la hay o no se puede calcular. */
function lgaDropPercent(result: DossierResult): number {
  return result.lga?.dropPercent ?? 0;
}

/**
 * Caída acumulada de un circuito como la define la hoja de instrucciones del
 * impreso: «suma de todas las disminuciones de tensión», también la de la LGA.
 */
function accumulatedDrop(entry: CircuitResult, result: DossierResult): number | null {
  return entry.totalDropPercent !== null ? entry.totalDropPercent + lgaDropPercent(result) : null;
}

/** Caída acumulada que admite la misma hoja de instrucciones, en %. */
const MAX_ACCUMULATED_DROP = { lighting: 3, power: 5 } as const;

/** Circuitos que pasan de la caída acumulada de Canarias, con su código. */
export function overAccumulatedDrop(result: DossierResult): string[] {
  return result.circuits
    .filter((entry) => (accumulatedDrop(entry, result) ?? 0) > MAX_ACCUMULATED_DROP[entry.circuit.use])
    .map((entry) => entry.circuit.code.trim() || entry.circuit.name.trim() || "un circuito sin nombre");
}

/** Rellena el impreso canario de la memoria técnica de diseño. */
export function buildMtdCanarias(dossier: Dossier, result: DossierResult): MtdCanariasResult {
  const pages: PageItem[][] = Array.from({ length: MTD_CANARIAS_SOURCE.pages }, () => []);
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
  const circuits = result.circuits;
  const surfaceHint = /superficie|superficial|\bvist[ao]s?\b/i.test(dossier.layoutNote);
  const powerW = supply.plannedPowerW ?? (result.installedPowerW > 0 ? result.installedPowerW : null);
  const sum = (entries: CircuitResult[]) => Math.round(entries.reduce((total, entry) => total + (entry.circuit.powerW ?? 0), 0));
  const lighting = circuits.filter((entry) => entry.circuit.use === "lighting");
  const power = circuits.filter((entry) => entry.circuit.use === "power");

  // ===== Pie de las hojas 1 a 10: quien firma la memoria =====
  const [year, month, day] = dossier.signature.date.split("-");
  const dateText = day && month && year ? `${day}/${month}/${year}` : "";
  const signerName = designer.signs ? designer.name : installer.installerName;
  for (const footer of FOOTERS) {
    put(footer.name, "Nombre de quien firma", signerName);
    put(footer.id, "Documento de quien firma", designer.signs ? "" : installer.installerId, centre);
    put(footer.date, "Fecha", dateText, centre);
    put(footer.company, "Empresa instaladora n.º", installer.registration);
    put(footer.college, "Colegiado n.º", designer.signs ? designer.collegiateNumber : "");
  }

  // ===== Hoja 1 =====
  put(P1.holderName, "Titular", holder.name);
  put(P1.holderId, "DOI/CIF del titular", holder.idNumber, centre);
  // Dirección: la calle, el número y el piso solo se separan si está claro; si no, va entera en «C/»
  const address = splitAddress(site.address);
  put(P1.street, "Dirección", address.street);
  put(P1.number, "Número", address.number, centre);
  put(P1.floor, "Portal/planta", [address.floor, address.door].filter(Boolean).join(" "), centre);
  put(P1.town, "Término municipal", site.town);
  put(P1.phone, "Teléfono", site.phone || holder.phone);
  put(P1.postalCode, "Código postal", site.postalCode, centre);
  put(P1.surface, "Superficie útil", site.surfaceM2, right);
  put(P1.use, "Uso", site.use.trim() || KIND_NAMES[dossier.kind]);

  // Potencias: la de la previsión de cargas de la ITC-BT-10 (la hoja de instrucciones llama instalada a esa misma)
  put(P1.installedW, "Potencia instalada", powerW, right);
  put(P1.plannedW, "Potencia prevista", powerW, right);
  const singlePhase = supply.lineType === "singlePhase";
  cross(singlePhase ? P1.v230 : P1.v400, true);

  // Naturaleza de los conductores. La acometida es de la distribuidora: se marca solo si se sabe si es aérea o subterránea
  cross(P1.serviceOverhead, link.cgp.feed === "overhead");
  cross(P1.serviceUnderground, link.cgp.feed === "underground");
  if (link.lga.present) {
    cross(link.lga.material === "aluminium" ? P1.lgaAl : P1.lgaCu, true);
  }
  cross(link.di.material === "aluminium" ? P1.diAl : P1.diCu, true);
  cross(P1.interiorCu, dossier.circuits.some((circuit) => circuit.material !== "aluminium"));
  cross(P1.interiorAl, dossier.circuits.some((circuit) => circuit.material === "aluminium"));

  // Aislamiento de la derivación y de la instalación interior (el de la acometida y la LGA ya viene marcado)
  const diRated = cableRatedKv(link.di.cable);
  cross(P1.di06, diRated === "0,6/1");
  cross(P1.di450, diRated === "0,45/0,75");
  const interiorRated = new Set(dossier.circuits.map((circuit) => cableRatedKv(circuit.cable)));
  cross(P1.interior06, interiorRated.has("0,6/1"));
  cross(P1.interior450, interiorRated.has("0,45/0,75"));

  // Sección, canalización y dimensión: columnas 1 (LGA), 2 (derivación individual) y 3 (instalación interior)
  const linkColumn = (index: 1 | 2, line: typeof link.di, label: string) => {
    put(P1.section[index], `${label}: sección`, line.sectionMm2 !== null ? conductorsText(line, line.lineType) : "", centre);
    put(P1.conduit[index], `${label}: canalización`, line.system.trim() || conduitWords(line, false), { size: 7 });
    put(P1.conduitSize[index], `${label}: dimensión`, line.conduitMm !== null ? `Tubo Ø ${formatCompact(line.conduitMm)} mm` : "", { size: 7 });
    put(P1.methodRef[index], `${label}: modo de instalación`, line.method, centre);
  };
  if (link.lga.present) linkColumn(1, link.lga, "LGA");
  linkColumn(2, link.di, "Derivación individual");
  if (dossier.circuits.length > 0) {
    put(P1.section[3], "Instalación interior: sección", `${distinctText(dossier.circuits.map((circuit) => circuit.sectionMm2))} mm²`, centre);
    put(P1.conduit[3], "Instalación interior: canalización", [...new Set(dossier.circuits.map((circuit) => conduitWords(circuit, surfaceHint)))].join(" y "), { size: 7 });
    const sizes = distinctText(dossier.circuits.map((circuit) => circuit.conduitMm));
    put(P1.conduitSize[3], "Instalación interior: dimensión", sizes ? `Tubo Ø ${sizes} mm` : "", { size: 7 });
    put(P1.methodRef[3], "Instalación interior: modo de instalación", [...new Set(dossier.circuits.map((circuit) => circuit.method))].join(", "), centre);
  }

  // Protecciones
  cross(P1.hasMainBreaker, board.mainBreakerA !== null);
  put(P1.mainBreakerA, "I.G.A.", board.mainBreakerA !== null ? `${formatCompact(board.mainBreakerA)}${board.mainBreakingKa !== null ? ` (Icc ${formatCompact(board.mainBreakingKa)} kA)` : ""}` : "", centre);
  const breakers = breakersText(dossier.circuits);
  cross(P1.hasBreakers, breakers !== "");
  put(P1.breakers, "Magnetotérmicos", breakers, centre);
  const surge = surgeProtector(dossier);
  cross(P1.hasSurge, surge !== "");
  const up = /Up\s*[=:]?\s*(\d+(?:[.,]\d+)?)\s*kV/i.exec(surge);
  put(P1.surgeKv, "Sobretensiones", up ? up[1].replace(".", ",") : "", centre);
  const rcds = [...(board.mainRcd.present ? [{ ratedA: board.mainRcd.ratedA, sensitivityMa: board.mainRcd.sensitivityMa, type: null }] : []), ...board.rcds];
  cross(P1.hasRcd, rcds.length > 0);
  cross(P1.rcdAC, board.rcds.some((rcd) => rcd.type === "AC"));
  cross(P1.rcdA, board.rcds.some((rcd) => rcd.type === "A"));
  cross(P1.rcdB, board.rcds.some((rcd) => rcd.type === "B"));
  if (rcds.length > 0) put(P1.rcdCount, "Diferenciales: número", rcds.length, centre);
  put(P1.rcdMa, "Diferenciales: sensibilidad", distinctText(rcds.map((rcd) => rcd.sensitivityMa)), right);
  put(P1.rcdRatedA, "Diferenciales: intensidad", distinctText(rcds.map((rcd) => rcd.ratedA)), right);

  // Medida: solo si los contadores entran en esta memoria
  if (link.meters.inScope) {
    put(P1.meters, "N.º de contadores", link.meters.totalMeters, centre);
    put(P1.meterSwitchA, "I.G.M.", link.meters.mainSwitchA, right);
  }

  // Puesta a tierra
  put(P1.electrode, "Tomas de tierra", link.earth.electrode, { size: 7 });
  const bondSection = /(\d+(?:[.,]\d+)?)\s*mm/i.exec(link.earth.bondConductor);
  put(P1.earthConductor, "Conductores de tierra", bondSection ? bondSection[1].replace(".", ",") : "", centre);
  put(P1.protectiveConductor, "Conductor de protección", link.di.sectionMm2 !== null ? formatCompact(protectiveConductorSection(link.di.sectionMm2)) : "", centre);
  cross(P1.equipotentialYes, dossier.bathroom.present && dossier.bathroom.equipotential);
  put(P1.earthOhm, "Resistencia de tierra", link.earth.resistanceOhm !== null ? formatCompact(link.earth.resistanceOhm, 1) : "", right);

  // Cuadros (el expediente describe un cuadro general) y tensión de seguridad del cálculo de tierra
  put(P1.boards, "N.º de cuadros", "1", centre);
  put(P1.mainBoards, "Cuadros principales", "1", centre);
  // La hoja de instrucciones pide 12 V en locales mojados, «todas las instalaciones a la intemperie» incluidas, 24 V en húmedos y 50 V en el resto
  const wet =
    dossier.kind === "outdoorLighting" || dossier.specialPremises.some((item) => item.type === "wet") || dossier.otherInstallations.some((other) => other.type === "outdoorLighting");
  const humid = result.earth.limitV === 24 || dossier.specialPremises.some((item) => item.type === "humid");
  cross(wet ? P1.safety12 : humid ? P1.safety24 : P1.safety50, true);

  // Tipo de instalación
  const others = dossier.otherInstallations.filter((other) => other.type !== "homeAutomation");
  const types = {
    public: dossier.kind === "publicPremises",
    fire: dossier.fireRisk,
    specialPremises: dossier.specialPremises.length > 0,
    specialInstallation: others.length > 0 || dossier.pool.present || dossier.ev.present,
    homeAutomation: dossier.otherInstallations.some((other) => other.type === "homeAutomation"),
  };
  cross(P1.typePublic, types.public);
  cross(P1.typeFire, types.fire);
  cross(P1.typeSpecialPremises, types.specialPremises);
  cross(P1.typeSpecialInstallation, types.specialInstallation);
  cross(P1.typeHomeAutomation, types.homeAutomation);
  cross(P1.typeNormal, !Object.values(types).some(Boolean));

  // ===== Hojas 2, 3 y 4 · Previsión de cargas =====
  let loadsGrouped = 0;
  /** Una tabla de receptores, un circuito por fila; si no caben, la última fila los junta en «Resto». */
  const table = (rows: ReadonlyArray<{ name: FormField; powerW: FormField }>, entries: CircuitResult[], label: string): number => {
    const fits = entries.length <= rows.length;
    const shown = fits ? entries : entries.slice(0, rows.length - 1);
    shown.forEach((entry, index) => {
      put(rows[index].name, label, circuitWithPoints(entry.circuit));
      put(rows[index].powerW, `${label}: potencia`, entry.circuit.powerW !== null ? Math.round(entry.circuit.powerW) : null, right);
    });
    if (fits) return 0;
    const grouped = entries.slice(rows.length - 1);
    const last = rows[rows.length - 1];
    put(last.name, label, `Resto: ${grouped.map((entry) => entry.circuit.code.trim() || entry.circuit.name.trim()).join(", ")}`);
    put(last.powerW, `${label}: potencia`, sum(grouped), right);
    return grouped.length;
  };
  const sheet = loadSheet(dossier.kind);
  if (sheet === "dwelling") {
    // Una vivienda: su grado, número 1, superficie y potencia; coeficiente de simultaneidad 1 (ITC-BT-10, tabla 1)
    const row = P2.dwellings[supply.grade === "basic" ? 0 : 1];
    put(row.mark, "Grado de electrificación", "X", centre);
    put(row.count, "N.º de viviendas", "1", centre);
    put(row.surface, "Superficie útil", site.surfaceM2, right);
    put(row.powerW, "Potencia por vivienda", powerW, right);
    put(P2.averageW, "Potencia media", powerW, right);
    put(P2.simultaneity, "Coeficiente de simultaneidad", "1", centre);
    put(P2.simultaneousW, "Potencia total simultánea", powerW, right);
    put(P2.buildingW, "Potencia total del edificio", powerW, right);
    // Circuitos de la vivienda elevada: por su nombre en el esquema (C6...C12) o por el de la ITC-BT-25 al que equivalen
    if (supply.grade === "high") {
      const numbers = new Set<number>();
      for (const circuit of dossier.circuits) {
        for (const code of [circuit.code, circuit.dwellingCode]) {
          const match = code ? /^C\s*(\d+)$/i.exec(code.trim()) : null;
          if (match) numbers.add(Number(match[1]));
        }
      }
      P2.elevatedCircuits.forEach((field, index) => cross(field, numbers.has(index + 6)));
    }
  } else if (sheet === "commonServices") {
    put(P2.commonLightingW, "Alumbrado de zonas comunes", lighting.length > 0 ? sum(lighting) : null, right);
    put(P2.otherServicesW, "Otros servicios", power.length > 0 ? sum(power) : null, right);
    loadsGrouped = table(P2.otherServices, power, "Otros servicios");
    if (power.length > 0) put(P2.otherServicesTotalW, "Total otros servicios", sum(power), right);
    put(P2.commonServicesW, "Total servicios generales", circuits.length > 0 ? sum(circuits) : null, right);
    put(P2.buildingW, "Potencia total del edificio", powerW, right);
  } else if (sheet === "garage") {
    cross(P2.garageYes, true);
    cross(dossier.kind === "garageForced" ? P2.garageForced : P2.garageNatural, true);
    put(P2.parkingSpaces, "N.º de aparcamientos", site.parkingSpaces, centre);
    put(P2.garageSurface, "Superficie del garaje", site.surfaceM2, right);
    put(P2.garageW, "Potencia del garaje", powerW, right);
    put(P2.buildingW, "Potencia total del edificio", powerW, right);
  } else if (sheet === "premises") {
    loadsGrouped = table(P3.lighting, lighting, "Alumbrado") + table(P3.power, power, "Fuerza");
    if (lighting.length > 0) put(P3.totalLightingW, "Total alumbrado", sum(lighting), right);
    if (power.length > 0) put(P3.totalPowerW, "Total fuerza", sum(power), right);
    if (dossier.kind === "industry") {
      put(P3.industriesCount, "N.º de industrias", "1", centre);
      put(P3.industriesSurface, "Superficie de la industria", site.surfaceM2, right);
    } else if (dossier.kind === "premises" || dossier.kind === "publicPremises") {
      put(P3.premisesCount, "N.º de locales", "1", centre);
      put(P3.premisesSurface, "Superficie del local", site.surfaceM2, right);
    }
    put(P3.plannedW, "Potencia prevista", supply.plannedPowerW, right);
    if (circuits.length > 0) put(P3.totalW, "Total fuerza y alumbrado", sum(circuits), right);
  } else {
    // Luz de obra y otros suministros singulares
    loadsGrouped = table(P4.lighting, lighting, "Alumbrado") + table(P4.power, power, "Fuerza");
    if (lighting.length > 0) put(P4.totalLightingW, "Total alumbrado", sum(lighting), right);
    if (power.length > 0) put(P4.totalPowerW, "Total fuerza", sum(power), right);
    if (circuits.length > 0) put(P4.totalW, "Total fuerza y alumbrado", sum(circuits), right);
  }

  // ===== Hoja 5 · Memoria descriptiva =====
  const memoryText = descriptiveText(dossier, result).join("\n");
  const { top, pitch, count } = P5.memoryLines;
  const memory = fitText(memoryText, { width: P5.memory.w - 4, height: count * pitch }, { size: 9, minSize: 9, multiline: true, lineHeight: pitch / 9 });
  if (memory.truncated) put(P5.memory, "Memoria descriptiva", memoryText);
  else memory.lines.forEach((line, index) => put({ ...P5.memory, y: top + index * pitch, h: pitch, multiline: false }, "Memoria descriptiva", line, { size: memory.size }));

  // ===== Hoja 6 · Cuadro resumen de cálculo =====
  type CalcRow = (typeof CALC_ROWS)[number];
  const calcRow = (row: CalcRow, label: string, shortName: string, line: Pick<Line, "lengthM" | "sectionMm2" | "material" | "cable" | "correctionFactor" | "lineType">, powerValue: number | null, calc: LineResult | null, protection: { fuseA?: number | null; breakerA?: number | null }, totalDrop: number | null, shortCircuitA: number | null = null) => {
    if ("name" in row) {
      // La columna del nombre es estrecha: el nombre del circuito si cabe y, si no, su código
      const fits = !fieldText(row.name, label, { size: 6.5 }).truncated;
      put(row.name, label, fits ? label : shortName, { size: 6.5 });
    }
    put(row.powerW, `${label}: potencia`, powerValue !== null ? Math.round(powerValue) : null, centre);
    put(row.voltageV, `${label}: tensión`, calc ? calc.voltageV : null, centre);
    const current = calc?.designCurrentA ?? null;
    put(row.currentA, `${label}: intensidad`, current !== null ? formatNumber(current, 2) : "", centre);
    put(row.factor, `${label}: factor de corrección`, formatCompact(line.correctionFactor, 2), centre);
    // Intensidad corregida: la de cálculo afectada por el factor (hoja de instrucciones)
    put(row.correctedA, `${label}: intensidad corregida`, current !== null && line.correctionFactor > 0 ? formatNumber(current / line.correctionFactor, 2) : "", centre);
    put(row.conductors, `${label}: conductores`, line.sectionMm2 !== null ? `${conductorsText(line, line.lineType)} ${material(line)}` : "", centre);
    put(row.insulationV, `${label}: aislamiento`, ratedText(line.cable), { align: "center", size: 5 });
    put(row.dropPercent, `${label}: caída`, calc?.dropPercent != null ? formatNumber(calc.dropPercent, 2) : "", centre);
    put(row.ampacityA, `${label}: intensidad admisible`, calc?.ampacityA != null ? formatCompact(calc.ampacityA, 1) : "", centre);
    put(row.fuseA, `${label}: fusible`, protection.fuseA ?? null, centre);
    put(row.breakerA, `${label}: PIA`, protection.breakerA ?? null, centre);
    put(row.lengthM, `${label}: longitud`, line.lengthM, centre);
    put(row.totalDropPercent, `${label}: caída acumulada`, totalDrop !== null ? formatNumber(totalDrop, 2) : "", centre);
    // Icc máxima donde está la protección de la línea (Guía-BT, Anexo 3), en A
    put(row.shortCircuitA, `${label}: intensidad de cortocircuito`, shortCircuitA !== null ? Math.round(shortCircuitA) : null, centre);
  };
  if (link.lga.present) calcRow(CALC_ROWS[CALC.lga], "LGA", "LGA", link.lga, link.lga.powerW, result.lga, { fuseA: link.cgp.fuseA }, result.lga?.dropPercent ?? null);
  const diDrop = result.di.dropPercent !== null ? result.di.dropPercent + lgaDropPercent(result) : null;
  calcRow(CALC_ROWS[CALC.di], "Derivación individual", "DI", link.di, result.diPowerW, result.di, { fuseA: link.di.protectionA }, diDrop, result.shortCircuit.diOriginA);
  // El cuadro pide los circuitos más significativos por su carga y su caída (nota 2): si no caben todos, van esos
  const placeCircuits = (rows: readonly number[], entries: CircuitResult[]): CircuitResult[] => {
    const { shown, rest } = mostSignificant(entries, rows.length, result);
    shown.forEach((entry, index) =>
      calcRow(CALC_ROWS[rows[index]], [entry.circuit.code.trim(), entry.circuit.name.trim()].filter(Boolean).join(" "), entry.circuit.code.trim() || entry.circuit.name.trim(), entry.circuit, entry.circuit.powerW, entry.line, { breakerA: entry.circuit.protectionA }, accumulatedDrop(entry, result), result.shortCircuit.boardA),
    );
    return rest;
  };
  const leftOver =
    sheet === "dwelling" ? placeCircuits(CALC.dwellingCircuits, circuits) : [...placeCircuits(CALC.lighting, lighting), ...placeCircuits(CALC.power, power)];
  const annexCodes = leftOver.map((entry) => entry.circuit.code.trim() || entry.circuit.name.trim());
  cross(CALC.moreSheets, annexCodes.length > 0);

  // ===== Hoja 7 · Croquis del trazado: el del plano, con su nota; sin plano, lo dibuja quien firma =====
  const sketch = sketchInField(dossier, P7.layout, layoutText(dossier));
  pages[6].push(...sketch.items);
  put(sketch.note, "Croquis del trazado", layoutText(dossier), { size: sketch.noteSize });
  cross(P7.moreSheets, sketch.partial);
  if (sketch.partial) put({ ...P7.attachedSheets, kind: "text" }, "Número de hojas adjuntas", dossier.sketches.length, centre);

  // ===== Hoja 8 · Esquema unifilar (o diagrama de bloques si no cabe; el completo va en la hoja adjunta) =====
  const area = P8.unifilar;
  const unifilarBox = { x: area.x + 3, y: area.y + 3, width: area.w - 6, height: area.h - 6 };
  let blockDiagram = false;
  if (dossier.circuits.length > 0) {
    if (compactUnifilarFits(dossier, unifilarBox)) {
      pages[7].push(...drawUnifilar(dossier, result, unifilarBox, { compact: false }));
    } else {
      blockDiagram = true;
      pages[7].push(...drawBlockDiagram(dossier, unifilarBox));
    }
  }
  cross(P8.moreSheets, blockDiagram);

  // ===== Hoja 9 · Croquis de situación: lo dibuja quien firma; aquí va la nota del emplazamiento =====
  put(P9.location, "Croquis de situación", dossier.locationNote.trim() ? `Emplazamiento: ${dossier.locationNote.trim()}` : "", { size: 9 });

  // ===== Hoja 11 · Quién hace la memoria =====
  if (designer.signs) {
    cross(P11.byTechnician, true);
    put(P11.techName, "Técnico", designer.name);
    put(P11.collegiateNumber, "N.º de colegiado", designer.collegiateNumber, centre);
    put(P11.college, "Colegio oficial", designer.college);
  } else {
    cross(P11.byInstaller, true);
    put(P11.installerName, "Profesional habilitado", installer.installerName);
    cross(installer.category === "IBTE" ? P11.specialist : P11.basic, true);
    if (installer.category === "IBTE") {
      for (const speciality of installer.specialities) {
        const field = P11.specialities[speciality as keyof typeof P11.specialities];
        if (field) cross(field, true);
      }
    }
  }
  // La empresa instaladora va siempre: es la que ejecuta la instalación
  put(P11.company, "Empresa instaladora", installer.company);
  put(P11.companyCard, "N.º de la empresa", installer.registration, centre);
  put(P11.companyAddress, "Domicilio de la empresa", installer.address);
  put(P11.companyTown, "Localidad de la empresa", installer.town);
  put(P11.companyPhone, "Teléfono de la empresa", installer.phone, centre);
  put(P11.day, "Día", day ? String(Number(day)) : "", centre);
  put(P11.month, "Mes", MONTHS[Number(month) - 1] ?? "", centre);
  put(P11.year, "Año", year ? year.slice(2) : "", centre);

  const { width, height } = MTD_CANARIAS_SOURCE.pageSize;
  const docPages: DocPage[] = pages.map((items, index) => ({
    label: `Memoria técnica de diseño, hoja ${index + 1} de ${pages.length}`,
    width,
    height,
    template: { pdf: MTD_CANARIAS_FILES.pdf, pageIndex: index, image: MTD_CANARIAS_FILES.image(index + 1) },
    items,
  }));

  return {
    file: { title: "Memoria técnica de diseño (Canarias)", fileName: "memoria-tecnica-de-diseno", pages: docPages },
    overflow,
    blockDiagram,
    annexCodes,
    loadsGrouped,
    sketchWhole: sketch.whole,
  };
}
