// Memoria técnica de diseño de Melilla (ID 0321-08): escribe los datos del
// expediente sobre el modelo de la Ciudad Autónoma (ver origen.ts), cada uno
// dentro de su casilla.
//
// Son siete hojas: 1) titular, emplazamiento, características y quien firma;
// 2) previsión de cargas; 3) memoria descriptiva y datos técnicos; 4 a 7)
// circuitos según la clase de instalación, y en la 7, la documentación que se
// adjunta. El impreso dice «imprimir solo si es necesario» en las tablas de
// circuitos: va la que toca, y la 7 siempre.

import { protectiveConductorSection } from "@/lib/calc/seccion-cable";
import { formatCompact, formatNumber } from "@/lib/formato";
import { circuitLoad, isDwelling, powerFromCurrent, type CircuitResult, type DossierResult } from "../../calculo";
import { INK, text, type DocFile, type DocPage, type FieldTextOptions, type FormField, type OverflowNote } from "../../pagina";
import { sanitizeText, wrapText } from "../../texto";
import type { Circuit, Dossier, LinkLine } from "../../tipos";
import { surgeParts } from "../canarias/certificado";
import { conduitColumn } from "../cataluna/mtd";
import { activeConductors, admissiblePowerW, bt20Code, electrodeKind, kw, kw2, lgaWithFuse, material, mostSignificant, num, splitAddress, streetAddress, surgeProtector } from "../comunes";
import { descriptionSheet, descriptiveText } from "../descripcion";
import { KIND_NAMES } from "../hojas";
import { allRcds, cableLevel, formWriter, sectionTriple, siteUse } from "../impreso";
import { BLOCKS, cupsTail, installationType, materialOption, OTHERS, P1, P2, P3, P7, PREMISES, workReason, type CircuitTable, type DwellingBlock } from "./casillas";
import { MTD_MELILLA_FILES, MTD_MELILLA_SOURCE } from "./origen";

export interface MtdMelillaResult {
  file: DocFile;
  overflow: OverflowNote[];
  /** Circuitos que no tienen fila en las tablas del impreso y van solo en la hoja de cálculos. */
  annexCodes: string[];
  /** Circuitos de servicios generales sin columna en la hoja 2. */
  servicesOut: string[];
  /** La memoria descriptiva no cabía en su recuadro y sigue en una hoja adicional. */
  descriptionSheet: boolean;
  /** Qué pasa con la generación fotovoltaica: ficha por adjuntar, más de 10 kW (el impreso no la recoge), por aclarar o nada. */
  solar: "sheet" | "over10" | "unknown" | "none";
  /** El interruptor general no es de ninguna fila del grado de electrificación: hay que elegirla a mano. */
  dwellingRowMissing: boolean;
}

const circuitName = (circuit: Circuit) => circuit.code.trim() || circuit.name.trim() || "un circuito sin nombre";

/** Filas con nombre impreso en las tablas de una vivienda, desde la primera del bloque. */
const PRINTED_ROWS: Record<string, readonly number[]> = { C1: [0], C2: [1], C3: [2], C4: [3, 4, 5], C5: [6], C6: [7], C7: [8], C8: [9], C9: [10], C10: [11], C11: [12], C13: [14] };

/** Código impreso en esa fila: «C1», «C4.2»... */
function rowName(row: number): string {
  const [code, rows] = Object.entries(PRINTED_ROWS).find(([, list]) => list.includes(row)) ?? ["", []];
  return rows.length > 1 ? `${code}.${rows.indexOf(row) + 1}` : code;
}

/** Circuito impreso que le toca: los adicionales (C6 y C7) llevan en el expediente el tipo del que toman los datos (C1 y C2). */
function printedCode(circuit: Circuit): string | null {
  const own = /^C\s*(\d+)\b/i.exec(circuit.code.trim())?.[1];
  if (own === "6" && circuit.dwellingCode === "C1") return "C6";
  if (own === "7" && circuit.dwellingCode === "C2") return "C7";
  // El C12 no tiene fila con nombre: va en una de las libres
  if (own === "12") return null;
  if (circuitLoad(circuit, true) === "ev") return "C13";
  return circuit.dwellingCode;
}

/** El «2» de «C4.2» o «C4-2»; 0 si el código no lleva segundo número o no es de los C4. */
function subNumber(circuit: Circuit): number {
  return Number(/^C\s*4\s*[.\-]\s*([1-3])$/i.exec(circuit.code.trim())?.[1] ?? 0);
}

/** Fila de cada circuito en el bloque de una vivienda, y los que no caben. */
export function dwellingRows(circuits: CircuitResult[], rows: number): { placed: Array<{ entry: CircuitResult; row: number; printed: boolean }>; rest: CircuitResult[] } {
  const placed: Array<{ entry: CircuitResult; row: number; printed: boolean }> = [];
  const taken = new Set<number>();
  const pending: CircuitResult[] = [];
  // Las filas C4.1, C4.2 y C4.3 son para el circuito que lleve ese número
  const reserved = new Set(circuits.flatMap(({ circuit }) => (printedCode(circuit) === "C4" && subNumber(circuit) > 0 ? [PRINTED_ROWS.C4[subNumber(circuit) - 1]] : [])));
  for (const entry of circuits) {
    const code = printedCode(entry.circuit);
    const candidates = (code && PRINTED_ROWS[code]) || [];
    const own = candidates[subNumber(entry.circuit) - 1];
    const row = own !== undefined && own < rows && !taken.has(own) ? own : candidates.find((index) => index < rows && !taken.has(index) && !reserved.has(index));
    if (row === undefined) {
      pending.push(entry);
    } else {
      taken.add(row);
      placed.push({ entry, row, printed: true });
    }
  }
  // Las filas sin nombre: la 14.ª y, desde la 16.ª, todas
  const free = Array.from({ length: rows }, (_, index) => index).filter((index) => index === 13 || index > 14);
  const rest: CircuitResult[] = [];
  for (const entry of pending) {
    const row = free.shift();
    if (row === undefined) rest.push(entry);
    else placed.push({ entry, row, printed: false });
  }
  return { placed, rest };
}

/** Columnas de la previsión de los servicios generales, en su orden. */
const SERVICE_COLUMNS: ReadonlyArray<readonly [column: number, words: RegExp]> = [
  [6, /telecom|\brit[isu]\b|\bict\b/i],
  [0, /ascensor|montacarga|elevador/i],
  [3, /presi[oó]n|bombeo|grupo de agua/i],
  [2, /ventila|extracci/i],
  [5, /piscina|depuradora/i],
  [1, /calor|fr[ií]o|clima|calefac|caldera|aerotermia/i],
];

function serviceColumn(circuit: Circuit): number | null {
  if (circuit.use === "lighting" || /^\s*(alumbrado|iluminaci)/i.test(circuit.name)) return 4;
  if (/\btomas?\b|enchufe/i.test(circuit.name)) return null;
  return SERVICE_COLUMNS.find(([, words]) => words.test(circuit.name))?.[0] ?? null;
}

/** «Tipo de derivación» con los valores de su lista o, si no está en ella, con las palabras del expediente. */
function derivationType(line: LinkLine, surfaceHint: boolean): string {
  switch (bt20Code(line)) {
    case "C.P.":
      return "Canal Protectora";
    case "C.E.P.":
      return "Canaliz. Prefabricada";
    case "I.H.C.":
      return "Conducto Cerrado Obra";
    case "ENTR.":
      return "Tubos Enterrados";
    case "T.P.":
      return conduitColumn(line, surfaceHint) === "surface" ? "Tubos Superficie" : "Tubos Empotrados";
    default:
      return line.system.trim();
  }
}

/** Tipo de instalación de la tabla de protecciones, con los valores de su lista. */
function deviceType(dossier: Dossier): string {
  if (isDwelling(dossier.kind)) return dossier.supply.grade === "basic" ? "Viv. Elect. Básica" : "Viv. Elec. Elevada";
  if (dossier.kind === "commonServices") return "Servicios Generales";
  if (dossier.kind === "garageForced" || dossier.kind === "garageNatural") return "Garaje";
  if (dossier.kind === "premises" || dossier.kind === "publicPremises") return "Local";
  return KIND_NAMES[dossier.kind];
}

const CONDUIT_NAMES = { embedded: "Empotrada", surface: "Superficial", buried: "Enterrada", free: "Sin tubo" } as const;

/** Rellena el modelo de memoria técnica de diseño de Melilla. */
export function buildMtdMelilla(dossier: Dossier, result: DossierResult): MtdMelillaResult {
  const { pages, overflow, put, cross } = formWriter(MTD_MELILLA_SOURCE.pages, 8);
  const centre: FieldTextOptions = { align: "center" };
  const right: FieldTextOptions = { align: "right" };
  const { holder, site, supply, link, board, installer, designer } = dossier;
  const singlePhase = supply.lineType === "singlePhase";
  const dwelling = isDwelling(dossier.kind);
  const surfaceHint = /superficie|superficial|\bvist[ao]s?\b/i.test(dossier.layoutNote);

  // ===== Hoja 1 =====
  const address = (fields: typeof P1.holder, value: string, label: string) => {
    const parts = streetAddress(value);
    put(fields.type, `${label}: tipo de vía`, parts.streetType);
    put(fields.street, `${label}: vía`, parts.street);
    put(fields.number, `${label}: número`, parts.number, centre);
    put(fields.floor, `${label}: piso`, parts.floor, centre);
    put(fields.door, `${label}: puerta`, parts.door, centre);
  };
  // A. Titular
  put(P1.holderName, "Titular", holder.name);
  put(P1.holderId, "NIF del titular", holder.idNumber);
  address(P1.holder, holder.address, "Titular");
  put(P1.holderTown, "Localidad del titular", holder.town);
  put(P1.holderPhone, "Teléfono del titular", holder.phone);
  put(P1.holderEmail, "Correo del titular", holder.email);
  // B. Emplazamiento
  address(P1.site, site.address, "Emplazamiento");
  put(P1.cadastral, "Referencia catastral", site.cadastralRef);
  put(P1.postalCode, "Código postal", site.postalCode);
  // C. Características generales
  put(P1.installationType, "Tipo de instalación", installationType(dossier));
  put(P1.use, "Uso", siteUse(dossier), { valign: "top" });
  put(P1.surface, "Superficie", site.surfaceM2);
  put(P1.reason, "Motivo", workReason(dossier.work));
  const solarKw = supply.inverterKw;
  let solar: MtdMelillaResult["solar"] = "none";
  if (solarKw !== null && solarKw > 10) {
    solar = "over10";
  } else if (solarKw !== null && solarKw > 0) {
    solar = "sheet";
    put(P1.solar, "Generación fotovoltaica", "EXISTE (Se adjunta Ficha Técnica Descriptiva)");
    put(P1.solarKw, "Potencia fotovoltaica", num(solarKw), right);
    put(P1.solarCups, "CUPS del suministro asociado", cupsTail(supply.cups));
  } else if (dossier.otherInstallations.some((item) => item.type === "generating")) {
    // Hay un generador, pero el expediente no dice si es fotovoltaico
    solar = "unknown";
  } else {
    put(P1.solar, "Generación fotovoltaica", "NO EXISTE");
  }
  const { cgp, lga, di, meters, earth } = link;
  if (cgp.present) {
    put(P1.connectionType, "Acometida: tipo", cgp.feed === "overhead" ? "AÉREA" : cgp.feed === "underground" ? "SUBTERRÁNEA" : "");
    put(P1.cgpType, "Tipo de CGP", (cgp.scheme.trim() ? /cpm/i.test(cgp.scheme) : meters.inScope && meters.placement === "cpm") ? "CPM" : "CGP");
    put(P1.cgpMounting, "Montaje de la CGP", cgp.mounting === "surface" ? "SUPERFICIAL" : cgp.mounting === "niche" ? "NICHO EN PARED" : "", { size: 7 });
    put(P1.cgpRated, "CGP: intensidad nominal", cgp.ratedA, centre);
  }
  // Los fusibles de la caja protegen la línea general: también van si la caja ya estaba
  if (cgp.present || lga.present) put(P1.cgpFuse, "CGP: fusibles", cgp.fuseA, centre);
  if (lga.present && lga.sectionMm2 !== null) {
    put(P1.lgaSection, "LGA: sección", formatCompact(lga.sectionMm2));
    put(P1.lgaMaterial, "LGA: material", materialOption(lga));
  }
  if (meters.inScope) {
    const together = meters.placement === "concentratedRoom" || meters.placement === "concentratedCabinet";
    const single = meters.placement === "individual" || meters.placement === "cpm";
    put(P1.mainSwitch, "Interruptor general de maniobra", meters.mainSwitchA, centre);
    if (together) put(P1.derivations, "N.º de derivaciones individuales", meters.totalMeters, centre);
    put(P1.metersType, "Módulo de medida", together ? "CENTRALIZACIÓN DE CONTADORES" : single ? "MÓDULO DE MEDIDA INDIVIDUAL" : "");
    put(P1.metersPlace, "Situación de los contadores", meters.placement === "concentratedRoom" ? "LOCAL" : meters.placement === "concentratedCabinet" ? "ARMARIO" : meters.placement === "other" ? meters.otherPlace : "");
    // Con varios contadores no se sabe cuántos son de cada tensión
    if (single) put(singlePhase ? P1.supplies230 : P1.supplies400, "N.º de suministros", "1", centre);
  }
  const electrode = electrodeKind(earth.electrode);
  put(P1.electrode, "Puesta a tierra: tipo", electrode.type.toUpperCase());
  put(P1.earthSection, "Sección de la línea de tierra", /(\d+(?:[.,]\d+)?)\s*mm/i.exec(earth.bondConductor)?.[1].replace(".", ",") ?? "", right);
  put(P1.protectiveSection, "Sección del conductor de protección", di.sectionMm2 !== null ? formatCompact(protectiveConductorSection(di.sectionMm2)) : "", right);
  // D. Quien firma
  if (designer.signs) {
    cross(P1.byDesigner, true);
    put(P1.designerName, "Técnico", designer.name);
    put(P1.college, "Colegio oficial", designer.college);
    put(P1.collegiateNumber, "N.º de colegiado", designer.collegiateNumber);
  } else {
    cross(P1.byInstaller, true);
    put(P1.installerName, "Instalador", installer.installerName);
    put(P1.installerId, "NIF del instalador", installer.installerId);
    put(P1.company, "Empresa instaladora", installer.company);
    put(P1.registration, "N.º de empresa instaladora", installer.registration);
    put(P1.companyId, "NIF de la empresa", installer.companyId);
    put(P1.companyAddress, "Domicilio de la empresa", installer.address);
    put(P1.companyTown, "Localidad de la empresa", installer.town);
    put(P1.companyPhone, "Teléfono de la empresa", installer.phone);
    cross(P1.basic, installer.category === "IBTB");
    cross(P1.specialist, installer.category === "IBTE");
  }

  // ===== Hoja 2 · Previsión de cargas =====
  const powerW = result.installedPowerW > 0 ? result.installedPowerW : null;
  /** Suma en kW; vacía si ninguno tiene la potencia puesta. */
  const sumKw = (entries: CircuitResult[]) => (entries.some((entry) => entry.circuit.powerW !== null) ? kw(entries.reduce((sum, entry) => sum + (entry.circuit.powerW ?? 0), 0)) : "");
  /** Previsión de un local, una industria o un garaje: la del expediente, sin bajar del mínimo de la ITC-BT-10. */
  const forecastW = (perM2: number, minimumW: number) => (powerW === null ? null : Math.max(powerW, minimumW, (site.surfaceM2 ?? 0) * perM2));
  const servicesOut: string[] = [];
  let dwellingRowMissing = false;
  if (dwelling) {
    const { mainBreakerA } = board;
    let totalKw = kw2(powerW);
    if (singlePhase) {
      // La tabla va por el interruptor general, que tiene que ser de ese grado de electrificación
      const row = P2.dwellings.find((item) => item.mainBreakerA === mainBreakerA && item.grade === supply.grade);
      if (row) {
        totalKw = num(row.kw);
        put(row.count, "N.º de viviendas", "1", centre);
        put(row.totalKw, "Potencia de las viviendas", totalKw, centre);
      } else {
        dwellingRowMissing = true;
      }
    } else if (mainBreakerA !== null) {
      totalKw = kw2(powerFromCurrent(mainBreakerA, "threePhase"));
      put(P2.threePhase.mainBreakerA, "Vivienda trifásica: IGA", mainBreakerA, centre);
      put(P2.threePhase.kw, "Vivienda trifásica: potencia", totalKw, centre);
      put(P2.threePhase.count, "N.º de viviendas", "1", centre);
      put(P2.threePhase.totalKw, "Potencia de las viviendas", totalKw, centre);
    }
    if (totalKw) {
      put(P2.factor, "Coeficiente de simultaneidad", "1", centre);
      put(P2.dwellingsKw, "Viviendas: total", totalKw, centre);
      put(P2.dwellingsTotal, "Viviendas: potencia prevista", totalKw, centre);
    }
  } else if (dossier.kind === "commonServices") {
    const columns = new Map<number, CircuitResult[]>();
    for (const entry of result.circuits) {
      const column = serviceColumn(entry.circuit);
      if (column === null) servicesOut.push(circuitName(entry.circuit));
      else columns.set(column, [...(columns.get(column) ?? []), entry]);
    }
    for (const [column, entries] of columns) put(P2.services[column], "Servicios generales: potencia", sumKw(entries), centre);
    // En el impreso, el total es la potencia máxima admisible (así suman sus casillas)
    const maxKw = kw2(result.maxAdmissiblePowerW);
    put(P2.services[7], "Servicios generales: máxima admisible", maxKw, centre);
    put(P2.services[8], "Servicios generales: total", maxKw, centre);
    put(P2.servicesTotal, "Servicios generales: potencia prevista", maxKw, centre);
  } else if (dossier.kind === "garageForced" || dossier.kind === "garageNatural") {
    const forced = dossier.kind === "garageForced";
    const perM2 = forced ? 20 : 10;
    const totalKw = kw2(forecastW(perM2, 3450));
    [site.use.trim() || "Garaje", forced ? "Forzada" : "Natural", String(perM2), num(site.surfaceM2), kw2(result.maxAdmissiblePowerW), totalKw].forEach((value, index) => put(P2.garage[index], "Garaje: previsión de cargas", value, centre));
    put(P2.garageTotal, "Garaje: potencia prevista", totalKw, centre);
  } else if (dossier.kind === "premises" || dossier.kind === "publicPremises" || dossier.kind === "industry") {
    const industry = dossier.kind === "industry";
    const office = dossier.kind === "premises" && /oficina|despacho/i.test(site.use);
    const totalKw = kw2(forecastW(industry ? 125 : 100, industry ? 10350 : 3450));
    [industry ? "Industrias" : office ? "Oficinas" : "Comercial", industry ? "125 (Industrias)" : "100 (Com. y Ofic.)", "1", num(site.surfaceM2), totalKw, totalKw].forEach((value, index) => put(P2.premises[index], "Locales: previsión de cargas", value, centre));
    put(P2.premisesTotal, "Locales: potencia prevista", totalKw, centre);
  } else {
    // E-2: alumbrado exterior, obras y otras instalaciones
    const lighting = result.circuits.filter((entry) => entry.circuit.use === "lighting");
    const power = result.circuits.filter((entry) => entry.circuit.use === "power");
    put(P2.others.name, "Otras instalaciones: denominación", siteUse(dossier));
    put(P2.others.itc, "Otras instalaciones: ITC", dossier.kind === "outdoorLighting" ? "09" : dossier.kind === "temporaryWorks" ? "33" : "");
    put(P2.others.lighting, "Otras instalaciones: alumbrado", sumKw(lighting), centre);
    put(P2.others.power, "Otras instalaciones: fuerza", sumKw(power), centre);
    put(P2.others.sum, "Otras instalaciones: suma", sumKw(result.circuits), centre);
    put(P2.othersTotal, "Otras instalaciones: carga total", sumKw(result.circuits), centre);
  }

  // ===== Hoja 3 =====
  // F. Memoria descriptiva: baja la letra hasta 6 puntos y, si no cabe, sigue en una hoja aparte
  const { description } = P3;
  const sentences = descriptiveText(dossier, result).map(sanitizeText);
  let descriptionSize = 8;
  let lines: string[] = [];
  let maxLines = 0;
  for (; descriptionSize >= 6; descriptionSize -= 0.5) {
    lines = sentences.flatMap((sentence) => wrapText(sentence, description.w, descriptionSize));
    maxLines = Math.floor(description.h / (descriptionSize * 1.18));
    if (lines.length <= maxLines) break;
  }
  const needsSheet = lines.length > maxLines;
  if (needsSheet) {
    descriptionSize = 7;
    lines = sentences.flatMap((sentence) => wrapText(sentence, description.w, descriptionSize));
    maxLines = Math.floor(description.h / (descriptionSize * 1.18));
    lines = [...lines.slice(0, maxLines - 1), "(Sigue entera en la hoja adicional de memoria descriptiva, al final de esta memoria.)"];
  }
  lines.forEach((line, index) => pages[2].push(text(description.x, description.y + descriptionSize + index * descriptionSize * 1.18, line, descriptionSize, { color: INK })));

  // G-1. Línea general de alimentación
  const percent = (value: number | null | undefined) => (value === null || value === undefined ? "" : formatNumber(value, 2));
  if (lga.present) {
    put(P3.lga.powerKw, "LGA: potencia de cálculo", kw(lga.powerW), centre);
    put(P3.lga.maxKw, "LGA: potencia máxima admisible", kw2(admissiblePowerW(lgaWithFuse(dossier), result.lga)), centre);
    if (lga.sectionMm2 !== null) {
      put(P3.lga.phase, "LGA: fase", formatCompact(lga.sectionMm2), right);
      put(P3.lga.neutral, "LGA: neutro", formatCompact(lga.sectionMm2));
      put(P3.lga.material, "LGA: material", material(lga), centre);
    }
    put(P3.lga.conduit, "LGA: diámetro del tubo", lga.conduitMm, centre);
    put(P3.lga.length, "LGA: longitud", lga.lengthM, centre);
    put(P3.lga.drop, "LGA: caída de tensión", percent(result.lga?.dropPercent), centre);
    put(P3.lga.protection, "LGA: protección", cgp.fuseA, centre);
  }
  // G-2. Derivación individual y el inmueble al que va
  const sections = (fields: FormField[], label: string) => {
    if (di.sectionMm2 === null) return;
    sectionTriple(di).split("/").forEach((value, index) => put(fields[index], label, value, { align: (["right", "center", "left"] as const)[index], size: index === 1 ? 7 : 8 }));
  };
  put(P3.di.type, "Derivación individual: tipo", derivationType(di, surfaceHint), { size: 7.5 });
  put(P3.di.count, "Derivación individual: n.º de idénticas", "1", centre);
  put(P3.di.powerKw, "Derivación individual: potencia de cálculo", kw(result.diPowerW), centre);
  put(P3.di.maxKw, "Derivación individual: potencia máxima admisible", kw2(admissiblePowerW({ ...di, lineType: supply.lineType }, result.di)), centre);
  put(P3.di.voltage, "Derivación individual: tensión", singlePhase ? "230V" : "230-400V", centre);
  sections(P3.di.sections, "Derivación individual: sección");
  put(P3.di.conduit, "Derivación individual: diámetro del tubo", di.conduitMm, centre);
  put(P3.di.insulation, "Derivación individual: aislamiento", cableLevel(di.cable), centre);
  put(P3.di.protection, "Derivación individual: protección", di.protectionA, centre);
  const parts = splitAddress(site.address);
  put(P3.assignment.property, "Inmueble", [parts.floor, parts.door].filter(Boolean).join(" ") || siteUse(dossier), centre);
  sections(P3.assignment.sections, "Inmueble: derivación individual");
  put(P3.assignment.length, "Inmueble: longitud", di.lengthM, centre);
  put(P3.assignment.drop, "Inmueble: caída de tensión", percent(result.di.dropPercent), centre);

  // G-3. Interruptor general y diferenciales, agrupados por intensidad, polos y sensibilidad
  const poles = (threePhase: boolean) => (threePhase ? "4" : "2");
  const device = P3.devices[0];
  put(device.type, "Protecciones: tipo de instalación", deviceType(dossier));
  put(device.count, "Protecciones: n.º de idénticas", "1", centre);
  if (board.mainBreakerA !== null) {
    put(device.poles, "Interruptor general: polos", poles(!singlePhase), right);
    put(device.ratedA, "Interruptor general: intensidad", board.mainBreakerA, centre);
    put(device.breakingKa, "Interruptor general: poder de corte", board.mainBreakingKa);
  }
  const groups = new Map<string, { units: number; poles: string; ratedA: number | null; sensitivityMa: number | null }>();
  for (const rcd of allRcds(board)) {
    // El general y el que lleva algún circuito trifásico son de 4 polos en un suministro trifásico
    const fourPoles = !singlePhase && (!("id" in rcd) || dossier.circuits.some((circuit) => circuit.rcdId === rcd.id && circuit.lineType === "threePhase"));
    const key = `${fourPoles}/${rcd.ratedA}/${rcd.sensitivityMa}`;
    const group = groups.get(key);
    if (group) group.units += 1;
    else groups.set(key, { units: 1, poles: poles(fourPoles), ratedA: rcd.ratedA, sensitivityMa: rcd.sensitivityMa });
  }
  [...groups.values()].forEach((group, index) => {
    const row = P3.devices[index];
    if (!row) {
      overflow.push({ field: "Diferenciales", text: [`${group.units}`, group.ratedA !== null ? `de ${num(group.ratedA)} A` : "", group.sensitivityMa !== null ? `de ${num(group.sensitivityMa)} mA` : ""].filter(Boolean).join(" ") });
      return;
    }
    put(row.rcdPoles, "Diferencial: unidades y polos", `${group.units}-${group.poles}`, right);
    put(row.rcdRatedA, "Diferencial: intensidad", group.ratedA, centre);
    put(row.rcdMa, "Diferencial: sensibilidad", group.sensitivityMa);
  });
  const surge = surgeParts(surgeProtector(dossier));
  put(device.surgeType, "Sobretensiones: tipo", surge.type, centre);
  put(device.surgeKv, "Sobretensiones: tensión", surge.kv, centre);

  // ===== Hojas 4 a 7 · Circuitos =====
  const small: FieldTextOptions = { align: "center", size: 7 };
  const circuitRow = (table: CircuitTable, row: number, entry: CircuitResult, rowCode: string | null) => {
    const { circuit, line } = entry;
    const y = table.top + row * table.pitch;
    const label = circuitName(circuit);
    const cell = (x: number, w: number): FormField => ({ page: table.page, x, y: y - 0.3, w, h: table.pitch + 0.4, kind: "text" });
    const column = (index: number) => cell(table.edges[index] + 0.3, table.edges[index + 1] - table.edges[index] - 0.6);
    const [nameX, nameW] = table.name;
    const ownCode = circuit.code.trim().replace(/\s+/g, "").replace("-", ".").toUpperCase();
    if (rowCode === null) {
      put(cell(nameX, nameW), `${label}: nombre`, [circuit.code.trim(), circuit.name.trim()].filter(Boolean).join(" "), { size: 6.5 });
    } else if (ownCode && ownCode !== rowCode && !rowCode.startsWith(`${ownCode}.`)) {
      // El nombre impreso no es el del esquema unifilar: se dice al lado
      put(cell(table.edges[0] - 24, 23), `${label}: código`, `(${circuit.code.trim()})`, { align: "right", size: 6 });
    }
    // La curva del automático no está en el expediente: queda en blanco detrás del guion
    put(cell(table.edges[0] + 0.3, table.dash - table.edges[0] - 0.8), `${label}: automático`, circuit.protectionA, { align: "right", size: 7 });
    put(column(1), `${label}: tensión`, line.voltageV, small);
    put(column(2), `${label}: intensidad de cálculo`, percent(line.designCurrentA), small);
    if (circuit.sectionMm2 !== null) {
      put(cell(table.edges[3] + 0.3, table.times[0] - table.edges[3] - 0.6), `${label}: conductores`, activeConductors(circuit.lineType), { align: "right", size: 7 });
      put(cell(table.times[1] + 0.3, table.edges[4] - table.times[1] - 0.6), `${label}: sección`, formatCompact(circuit.sectionMm2), { size: 7 });
    }
    put(column(4), `${label}: tubo`, circuit.conduitMm, small);
    put(column(5), `${label}: tipo de instalación`, CONDUIT_NAMES[conduitColumn(circuit, surfaceHint)], { align: "center", size: 6.5 });
    put(column(6), `${label}: longitud`, circuit.lengthM, small);
    put(column(7), `${label}: caída de tensión`, percent(line.dropPercent), small);
    put(column(8), `${label}: intensidad máxima admisible`, line.ampacityA !== null ? formatCompact(line.ampacityA) : "", small);
    put(column(9), `${label}: potencia instalada`, kw(circuit.powerW), small);
  };

  let annex: CircuitResult[] = [];
  let circuitsPage: number | null = null;
  if (dwelling) {
    const { circuits } = result;
    // El bloque más corto en el que caben todos; el de la hoja 5 es el único que trae la potencia en trifásico
    const options: DwellingBlock[] = !singlePhase ? [BLOCKS.largeThreePhase] : supply.grade === "basic" ? [BLOCKS.basic] : [BLOCKS.high, BLOCKS.highLong, BLOCKS.large];
    const block = options.find((item) => dwellingRows(circuits, item.rows).rest.length === 0) ?? options[options.length - 1];
    const { placed, rest } = dwellingRows(circuits, block.rows);
    placed.forEach(({ entry, row, printed }) => circuitRow(block.table, block.first + row, entry, printed ? rowName(row) : null));
    annex = rest;
    put(block.count, "Viviendas idénticas", "1");
    if (powerW !== null) put(block.power, "Potencia de la vivienda", `${formatNumber(powerW, 0)} W`, centre);
    circuitsPage = block.table.page;
  } else {
    const table = dossier.kind === "outdoorLighting" || dossier.kind === "temporaryWorks" || dossier.kind === "other" ? OTHERS : PREMISES;
    const { shown, rest } = mostSignificant(result.circuits, table.rows, result);
    shown.forEach((entry, row) => circuitRow(table, row, entry, null));
    if (shown.length > 0) put({ page: table.page, x: table.type[0], y: table.top, w: table.type[1], h: table.pitch, kind: "text" }, "Tipo de instalación", deviceType(dossier), { size: 6.5 });
    annex = rest;
    circuitsPage = table.page;
  }

  // H. Documentación que se adjunta: lo que sale con esta memoria
  cross(P7.unifilar, dossier.circuits.length > 0);
  cross(P7.sketch, dossier.sketches.length > 0);
  cross(P7.other, true);
  put(P7.otherText, "Otra documentación", needsSheet ? "Hojas de cálculos y de memoria descriptiva" : "Hojas de cálculos");

  // Hojas que se entregan: las tres primeras, la de los circuitos y la última
  const { width, height } = MTD_MELILLA_SOURCE.pageSize;
  const numbers = [...new Set([1, 2, 3, circuitsPage, 7])];
  const docPages: DocPage[] = numbers.map((number, index) => ({
    label: `Memoria técnica de diseño, hoja ${index + 1} de ${numbers.length}`,
    width,
    height,
    template: { pdf: MTD_MELILLA_FILES.pdf, pageIndex: number - 1, image: MTD_MELILLA_FILES.image(number) },
    items: pages[number - 1],
  }));
  if (needsSheet) docPages.push(...descriptionSheet(dossier, result, "Hoja adicional de la memoria técnica de diseño (Melilla)"));

  return {
    file: { title: "Memoria técnica de diseño (Melilla)", fileName: "memoria-tecnica-de-diseno", pages: docPages },
    overflow,
    annexCodes: annex.map(({ circuit }) => circuitName(circuit)),
    servicesOut,
    descriptionSheet: needsSheet,
    solar,
    dwellingRowMissing,
  };
}
