// Memoria técnica de diseño de la Región de Murcia: escribe los datos del
// expediente sobre la «Memoria técnica de diseño IEBT (Junio-2021)» de la
// CARM (ver origen.ts), cada uno dentro de su casilla.
//
// El impreso tiene 9 hojas: 1) titular, redactor, características, datos
// técnicos, enlace y previsión de cargas en viviendas; 2) previsión de cargas
// de servicios generales, locales e industrias, generadores y breve
// descripción; 3) alumbrado exterior (solo se añade en esas instalaciones);
// 4) presupuesto, anexos, firma y anexo I (a), plano de situación; 5) anexo I
// (b), plano de emplazamiento; 6) anexo II, plano en planta; 7) anexo III,
// esquema unifilar de 12 circuitos; 8) anexo IV, cálculos (apaisada); 9)
// tablas de la ITC-BT-04 y la ITC-BT-05. Los planos los pone el instalador.

import { protectiveConductorSection } from "@/lib/calc/seccion-cable";
import { formatCompact } from "@/lib/formato";
import { isDwelling, type CircuitResult, type DossierResult, type LineResult } from "../../calculo";
import { fieldCross, fieldText, INK, text, type DocFile, type DocPage, type FieldTextOptions, type FormField, type OverflowNote, type PageItem } from "../../pagina";
import type { DocumentationResult } from "../../requisitos";
import { fitText, sanitizeText, wrapText } from "../../texto";
import type { Circuit, Dossier } from "../../tipos";
import { cableRatedKv, conductorsText, kw, kw2, linkLineKind, num, splitAddress } from "../comunes";
import { sketchInField } from "../croquis";
import { descriptionSheet, descriptiveText, layoutText } from "../descripcion";
import { KIND_NAMES } from "../hojas";
import { P1, P2, P3, P4, P6, P7, P8, type CalcRow } from "./casillas";
import { MTD_MURCIA_FILES, MTD_MURCIA_SOURCE } from "./origen";

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

/** Circuitos que caben en el esquema unifilar y en la tabla de cálculos del impreso (de C-D a Y-Z). */
export const MURCIA_MAX_CIRCUITS = 12;

/** Filas de la relación de receptores (instalaciones industriales, temporales, agrarias o de servicios). */
type ReceiverRow = keyof typeof P2.receivers;
/** Filas de la previsión de cargas en servicios generales. */
type ServiceRow = keyof typeof P2.services;

/** Fila de la relación de receptores que corresponde a un circuito, por su nombre; si no se reconoce, «Otros». */
export function receiverRow(circuit: Pick<Circuit, "name" | "use">): ReceiverRow {
  const name = circuit.name;
  if (/frigor[ií]f|c[aá]mara|refrigera|congela/i.test(name)) return "refrigeration";
  if (/clima|calefac|aire acondicionado|aerotermia|bomba de calor|\bfr[ií]o\b|\bcalor\b/i.test(name)) return "hvac";
  if (/ascensor|elevador|montacarga|elevaci[oó]n/i.test(name)) return "lifts";
  if (/presi[oó]n|compresor/i.test(name)) return "pressure";
  if (/bombeo|\bbomba|grupo de agua|depuradora/i.test(name)) return "pumps";
  if (/garaje|aparcamiento/i.test(name)) return "garages";
  if (/puerta/i.test(name)) return "doors";
  if (/r[oó]tulo|letrero|anuncio/i.test(name)) return "signs";
  if (circuit.use === "lighting") return /exterior|jard[ií]n|farola|fachada|patio/i.test(name) ? "outdoorLighting" : "lighting";
  return "others";
}

/** Fila de la previsión de cargas en servicios generales que corresponde a un circuito. */
export function serviceRow(circuit: Pick<Circuit, "name" | "use">): ServiceRow {
  const row = receiverRow(circuit);
  if (row === "lifts" || row === "pumps" || row === "garages" || row === "doors" || row === "outdoorLighting") return row;
  if (row === "lighting") return "stairLighting";
  return "others";
}

/** Canalización de una línea en la tabla de cálculos: sin tubo, bajo tubo empotrado o en superficie (con el diámetro si se sabe). */
function conduitCells(line: { method: string; conduitMm: number | null }, system: string, surfaceHint: boolean): { noConduit: string; flush: string; surface: string } {
  const empty = { noConduit: "", flush: "", surface: "" };
  const diameter = line.conduitMm !== null ? formatCompact(line.conduitMm) : "X";
  const words = system.toLowerCase();
  if (/enterrad|subterr/.test(words)) return empty;
  if (/empotr/.test(words)) return { ...empty, flush: diameter };
  if (/superficie|superficial|\bvist[ao]s?\b/.test(words) && /tubo/.test(words)) return { ...empty, surface: diameter };
  if (line.method === "A" || line.method === "A2") return { ...empty, flush: diameter };
  if (line.method === "B" || line.method === "B2") return surfaceHint ? { ...empty, surface: diameter } : { ...empty, flush: diameter };
  if (line.method === "C" || line.method === "E" || line.method === "F" || line.method === "G") return { ...empty, noConduit: "X" };
  return empty;
}

export interface MtdMurciaResult {
  file: DocFile;
  overflow: OverflowNote[];
  /** Circuitos que no caben en el esquema unifilar ni en la tabla de cálculos (12 columnas) y van solo en las hojas adjuntas. */
  annexCodes: string[];
  /** Diferenciales que no caben en las tres casillas del esquema unifilar. */
  rcdsInAnnex: number;
  /** La breve descripción no cabía en sus renglones y sigue en una hoja adicional. */
  descriptionSheet: boolean;
  /** Se añadió la hoja 3, de alumbrado exterior. */
  outdoorPage: boolean;
  /** El croquis del trazado va entero en su hoja del impreso: no hace falta otra. */
  sketchWhole: boolean;
}

/** Rellena el modelo de memoria técnica de diseño de la Región de Murcia. */
export function buildMtdMurcia(dossier: Dossier, result: DossierResult, documentation: DocumentationResult): MtdMurciaResult {
  const pages: PageItem[][] = Array.from({ length: MTD_MURCIA_SOURCE.pages }, () => []);
  const overflow: OverflowNote[] = [];
  const put = (field: FormField, label: string, value: string | number | null, options?: FieldTextOptions) => {
    const textValue = typeof value === "number" ? num(value) : (value ?? "");
    if (!textValue.trim()) return;
    const drawn = fieldText(field, textValue, { size: field.size ?? 8, ...options });
    pages[field.page - 1].push(...drawn.items);
    if (drawn.truncated) overflow.push({ field: label, text: textValue });
  };
  const cross = (field: FormField, on: boolean) => {
    if (on) pages[field.page - 1].push(...fieldCross(field));
  };
  /** Texto en vertical (de abajo arriba) en una franja, en una o dos líneas. */
  const vertical = (page: number, label: string, value: string, x: number, band: { top: number; bottom: number }, size: number, room: number) => {
    const clean = sanitizeText(value);
    if (!clean) return;
    const fitted = fitText(clean, { width: band.bottom - band.top - 2, height: room }, { size, minSize: 4.5, multiline: true, lineHeight: 1.1 });
    const lines = fitted.lines.slice(0, Math.max(1, Math.floor(room / (fitted.size * 1.1))));
    if (fitted.truncated || lines.length < fitted.lines.length) overflow.push({ field: label, text: value });
    const step = fitted.size * 1.1;
    const centreY = (band.top + band.bottom) / 2;
    lines.forEach((line, index) => {
      // La línea base queda a la derecha de las letras
      pages[page - 1].push(text(x + fitted.size * 0.8 + index * step, centreY, line, fitted.size, { color: INK, align: "center", vertical: true }));
    });
  };
  const centre: FieldTextOptions = { align: "center" };
  const right: FieldTextOptions = { align: "right" };
  const { holder, site, supply, link, board, installer, designer } = dossier;
  const circuits = result.circuits;
  const dwelling = isDwelling(dossier.kind);
  const powerW = supply.plannedPowerW ?? (result.installedPowerW > 0 ? result.installedPowerW : null);
  const sumKw = (entries: CircuitResult[]) => kw(entries.reduce((total, entry) => total + (entry.circuit.powerW ?? 0), 0));
  const streetWithFloor = (address: string) => {
    const parts = splitAddress(address);
    return { street: [parts.street, [parts.floor, parts.door].filter(Boolean).join(" ")].filter(Boolean).join(", "), number: parts.number };
  };

  // ===== Hoja 1 =====
  // Titular
  put(P1.holderName, "Titular", holder.name);
  put(P1.holderId, "NIF del titular", holder.idNumber);
  const holderAddress = streetWithFloor(holder.address);
  put(P1.holderStreet, "Titular: dirección", holderAddress.street);
  put(P1.holderNumber, "Titular: número", holderAddress.number, centre);
  put(P1.holderLocality, "Titular: localidad", holder.town);
  put(P1.holderMunicipality, "Titular: municipio", holder.town);
  put(P1.holderProvince, "Titular: provincia", holder.province);
  put(P1.holderPostalCode, "Titular: código postal", holder.postalCode, centre);
  put(P1.holderPhone, "Titular: teléfono", holder.phone);
  put(P1.holderEmail, "Titular: correo", holder.email);

  // Redactor de la memoria: el técnico titulado o el instalador habilitado con su empresa
  if (designer.signs) {
    cross(P1.byTechnician, true);
    put(P1.technicianName, "Técnico", designer.name);
    put(P1.college, "Colegio oficial", designer.college);
    put(P1.collegiateNumber, "N.º de colegiado", designer.collegiateNumber, centre);
  } else {
    cross(P1.byInstaller, true);
    const category = installer.category === "IBTE" ? "Especialista" : "Básica";
    put(P1.company, "Empresa instaladora", installer.company);
    put(P1.companyId, "NIF de la empresa", installer.companyId);
    put(P1.companyCategory, "Categoría de la empresa", category, centre);
    put(P1.companyRegistration, "N.º de inscripción", installer.registration, centre);
    const companyAddress = streetWithFloor(installer.address);
    put(P1.companyStreet, "Domicilio social", companyAddress.street);
    put(P1.companyNumber, "Domicilio social: número", companyAddress.number, centre);
    put(P1.companyLocality, "Empresa: localidad", installer.town);
    put(P1.companyMunicipality, "Empresa: municipio", installer.town);
    put(P1.companyPhone, "Empresa: teléfono", installer.phone);
    put(P1.installerName, "Instalador habilitado", installer.installerName);
    put(P1.installerId, "NIF del instalador", installer.installerId);
    put(P1.installerCategory, "Categoría del instalador", category, centre);
  }

  // Grupo de clasificación: viviendas, oficinas y locales comerciales, o industriales, temporales, agrarias o de servicios
  const housingGroup = dwelling || dossier.kind === "premises" || dossier.kind === "publicPremises";
  cross(P1.groupDwellings, housingGroup);
  cross(P1.groupIndustrial, !housingGroup && dossier.kind !== "other");
  cross(P1.workNew, dossier.work === "new");
  cross(P1.workExtension, dossier.work === "extension");
  cross(P1.workModification, dossier.work === "modification");
  const siteAddress = streetWithFloor(site.address);
  put(P1.siteStreet, "Emplazamiento", siteAddress.street);
  put(P1.siteNumber, "Emplazamiento: número", siteAddress.number, centre);
  put(P1.siteLocality, "Emplazamiento: localidad", site.town);
  put(P1.siteMunicipality, "Emplazamiento: municipio", site.town);
  put(P1.sitePostalCode, "Emplazamiento: código postal", site.postalCode, centre);
  put(P1.activity, "Tipo de local o actividad", site.use.trim() || KIND_NAMES[dossier.kind]);

  // Datos técnicos
  cross(supply.lineType === "singlePhase" ? P1.voltage230 : P1.voltage400, true);
  put(P1.powerKw, "Potencia total instalada o prevista", kw(powerW), right);
  // Grupo del apdo. 3.1 de la ITC-BT-04 en el que entra la instalación (las mismas letras de la tabla I del impreso)
  const groups = [...new Set(documentation.findings.map((finding) => finding.group))];
  put(P1.bt04Group, "Grupo de la ITC-BT-04", groups.join(", "), centre);
  // El tipo, con palabras cortas: la descripción de la tabla no cabe en el renglón
  put(P1.bt04Type, "Tipo de instalación de la ITC-BT-04", KIND_NAMES[dossier.kind]);
  if (dossier.kind === "publicPremises") {
    put(P1.publicSurface, "Superficie útil del local", site.surfaceM2, centre);
    put(P1.publicOccupancy, "Ocupación", /^\s*\d+\s*$/.test(site.capacity) ? site.capacity.trim() : "", centre);
  }

  // Caja general de protección (la da la distribuidora) y línea general de alimentación
  if (link.cgp.present) {
    put(P1.cgpNumber, "N.º de CGP", "1", centre);
    put(P1.cgpScheme, "Tipo o esquema de la CGP", link.cgp.scheme, centre);
    put(P1.cgpRatedA, "Intensidad de la CGP", link.cgp.ratedA, centre);
  }
  if (link.lga.present) {
    put(P1.lgaCable, "LGA: denominación", link.lga.cable, centre);
    put(P1.lgaSection, "LGA: sección", link.lga.sectionMm2 !== null ? formatCompact(link.lga.sectionMm2) : "", centre);
    put(P1.lgaLength, "LGA: longitud", link.lga.lengthM, centre);
    // Nota (1): aérea, subterránea o interior
    put(P1.lgaType, "LGA: tipo", linkLineKind(link.lga.system), centre);
  }
  // Puesta a tierra: la sección del conductor descrito, en la línea de enlace o en la principal si lo dice
  put(P1.earthOhm, "Resistencia de tierra", link.earth.resistanceOhm, right);
  const bondSection = /(\d+(?:[.,]\d+)?)\s*mm/i.exec(link.earth.bondConductor);
  const mainEarth = /principal/i.test(link.earth.bondConductor);
  put(mainEarth ? P1.mainEarthSection : P1.bondSection, mainEarth ? "Línea principal de tierra" : "Línea de enlace", bondSection ? bondSection[1].replace(".", ",") : "", right);
  // Contadores: solo si los ejecuta esta memoria
  if (link.meters.inScope) {
    const centralised = link.meters.placement === "concentratedRoom" || link.meters.placement === "concentratedCabinet";
    if (centralised) put(P1.metersCentralised, "N.º de contadores centralizados", link.meters.totalMeters, centre);
    cross(P1.meterIndividual, link.meters.placement === "individual" || link.meters.placement === "cpm");
  }

  // Previsión de cargas en viviendas: una vivienda, en la primera fila de la C.G.P. n.º 1
  if (dwelling) {
    const parts = splitAddress(site.address);
    const powerKw = kw(powerW);
    put(P1.dwellingId, "Identificación de la vivienda", [parts.floor, parts.door].filter(Boolean).join(" ") || "1", centre);
    put(P1.dwellingGrade, "Grado de electrificación", supply.grade === "basic" ? "B" : "E", centre);
    put(P1.dwellingSurface, "Superficie de la vivienda", site.surfaceM2, centre);
    put(P1.dwellingKw, "Potencia de la vivienda", powerKw, centre);
    put(P1.dwellingsSumKw, "Suma de potencias de las viviendas", powerKw, right);
    put(P1.forecastCgp, "N.º de C.G.P.", "1", centre);
    put(P1.forecastDwellings, "Número de viviendas", "1", centre);
    put(P1.forecastMeanKw, "Potencia media", powerKw, centre);
    put(P1.forecastFactor, "Factor de simultaneidad", "1", centre);
    put(P1.forecastKw, "Potencia de la C.G.P.", powerKw, right);
    put(P1.dwellingsKw, "(A) Potencia total prevista en viviendas", powerKw, right);
  }

  // ===== Hoja 2 =====
  if (dossier.kind === "commonServices") {
    const rows = new Map<ServiceRow, CircuitResult[]>();
    for (const entry of circuits) {
      const row = serviceRow(entry.circuit);
      rows.set(row, [...(rows.get(row) ?? []), entry]);
    }
    for (const [row, entries] of rows) {
      const fields: { power: FormField; label?: FormField } = P2.services[row];
      put(fields.power, `Servicios generales: ${row}`, sumKw(entries), centre);
      if (fields.label) put(fields.label, "Servicios generales: otros", entries.map((entry) => entry.circuit.name.trim()).join(", "));
    }
    put(P2.servicesKw, "(B) Potencia total prevista en servicios generales", kw(powerW), right);
  } else if (dossier.kind === "premises" || dossier.kind === "publicPremises") {
    put(P2.premisesM2, "Superficie útil del local", site.surfaceM2, right);
    if (powerW !== null && site.surfaceM2 !== null && site.surfaceM2 > 0) put(P2.premisesWm2, "Potencia específica", Math.round(powerW / site.surfaceM2), right);
    put(P2.premisesKw, "Potencia del local", kw(powerW), right);
    put(P2.premisesTotalKw, "(C) Potencia total prevista en locales", kw(powerW), right);
  } else if (!dwelling && circuits.length > 0) {
    // Instalaciones industriales, temporales, agrarias o de servicios: relación de receptores (ITC-BT-10)
    const rows = new Map<ReceiverRow, CircuitResult[]>();
    for (const entry of circuits) {
      const row = receiverRow(entry.circuit);
      rows.set(row, [...(rows.get(row) ?? []), entry]);
    }
    for (const [row, entries] of rows) {
      const fields: { power: FormField; label?: FormField } = P2.receivers[row];
      put(fields.power, `Receptores: ${row}`, sumKw(entries), centre);
      if (fields.label) put(fields.label, "Receptores: otros", entries.map((entry) => entry.circuit.name.trim()).join(", "));
    }
    put(P2.installedKw, "Potencia total instalada", kw(powerW), right);
    put(P2.finalInstallations, "N.º de instalaciones individuales finales", "1", centre);
  }
  if (dwelling || dossier.kind === "commonServices" || dossier.kind === "premises" || dossier.kind === "publicPremises") {
    put(P2.buildingKw, "(A+B+C) Potencia total prevista", kw(powerW), right);
  }
  // Generadores o grupos electrógenos
  const generating = dossier.otherInstallations.filter((item) => item.type === "generating");
  if (generating.length > 0) {
    put(P2.generatorText, "Generadores", generating.map((item) => item.description.trim()).filter(Boolean).join("; ") || "Sí");
    const total = generating.reduce((sum, item) => sum + (item.powerKw ?? 0), 0);
    if (total > 0) put(P2.generatorKw, "Generadores: potencia", formatCompact(total, 3), right);
  }

  // Breve descripción en los renglones de puntos; si no cabe, sigue en una hoja adicional
  const descriptionSize = 7.5;
  const lineCount = P2.descriptionLines.length;
  const lines = descriptiveText(dossier, result).flatMap((sentence) => wrapText(sanitizeText(sentence), P2.descriptionRight - P2.descriptionLeft, descriptionSize));
  const needsSheet = lines.length > lineCount;
  const shownLines = needsSheet ? [...lines.slice(0, lineCount - 1), "(Sigue en la hoja adicional de memoria descriptiva, al final de esta memoria.)"] : lines;
  shownLines.forEach((line, index) => {
    pages[1].push(text(P2.descriptionLeft, P2.descriptionLines[index] - 1.8, line, descriptionSize, { color: INK }));
  });

  // ===== Hoja 3 · Alumbrado exterior: relación de luminarias por circuitos =====
  const outdoorPage = dossier.kind === "outdoorLighting";
  if (outdoorPage) {
    const lighting = circuits.filter((entry) => entry.circuit.use === "lighting");
    lighting.slice(0, P3.luminaires.length).forEach((entry, index) => {
      const row = P3.luminaires[index];
      const points = entry.circuit.points !== null ? `${entry.circuit.points} × ` : "";
      put(row.type, "Luminarias: tipo", `${points}${[entry.circuit.code.trim(), entry.circuit.name.trim()].filter(Boolean).join(" ")}`);
      put(row.powerW, "Luminarias: potencia", entry.circuit.powerW !== null ? Math.round(entry.circuit.powerW) : null, centre);
    });
  }

  // ===== Hoja 4 · Lugar, fecha y firma (los anexos vienen marcados en el impreso) =====
  const [year, month, day] = dossier.signature.date.split("-");
  put(P4.place, "Lugar", dossier.signature.place, centre);
  put(P4.day, "Día", day ? String(Number(day)) : "", centre);
  put(P4.month, "Mes", MONTHS[Number(month) - 1] ?? "", centre);
  put(P4.year, "Año", year ?? "", centre);
  cross(designer.signs ? P4.byTechnician : P4.byInstaller, true);
  put(P4.signedBy, "Firma", designer.signs ? designer.name : installer.installerName, centre);

  // ===== Hoja 6 · Plano en planta (anexo II): el del plano, con su nota; sin plano, lo dibuja quien firma =====
  const sketch = sketchInField(dossier, P6.plan, layoutText(dossier));
  pages[5].push(...sketch.items);
  put(sketch.note, "Plano en planta", layoutText(dossier), { size: sketch.noteSize });

  // ===== Hoja 7 · Esquema unifilar (anexo III): 12 circuitos, en el orden del cuadro =====
  const shown = circuits.slice(0, MURCIA_MAX_CIRCUITS);
  const annexCodes = circuits.slice(MURCIA_MAX_CIRCUITS).map((entry) => entry.circuit.code.trim() || entry.circuit.name.trim());
  put(P7.number, "N.º de esquema unifilar", "1", centre);
  const local = [site.use.trim() || KIND_NAMES[dossier.kind], site.address.trim()].filter(Boolean).join(", ");
  put(P7.correspondsTo, "Esquema unifilar correspondiente a", local);
  shown.forEach((entry, index) => {
    const column = P7.columns[index];
    const { circuit } = entry;
    const label = circuit.code.trim() || circuit.name.trim() || `Circuito ${index + 1}`;
    put(column.powerKw, `${label}: potencia`, kw2(circuit.powerW), centre);
    vertical(7, `${label}: receptor`, [circuit.code.trim(), circuit.name.trim()].filter(Boolean).join(" "), column.receiver.x, column.receiver, 7, column.receiver.width - 1);
    vertical(7, `${label}: sección`, conductorsText(circuit, circuit.lineType), column.section.x, column.section, 7, 9);
    if (circuit.protectionA !== null) pages[6].push(text(column.breaker.x, column.breaker.y, formatCompact(circuit.protectionA), 7, { color: INK, align: "center" }));
  });
  // Diferenciales: el general en la casilla del centro o, si son varios, uno en cada casilla con sus circuitos
  const rcdText = (ratedA: number | null, sensitivityMa: number | null) => [ratedA !== null ? `${formatCompact(ratedA)} A` : "", sensitivityMa !== null ? `${formatCompact(sensitivityMa)} mA` : ""].filter(Boolean).join(" / ");
  let rcdsInAnnex = 0;
  if (board.mainRcd.present) {
    // Debajo del general, los que cuelgan de él, agrupados: «2 × ID 40 A / 30 mA»
    const below = new Map<string, number>();
    for (const rcd of board.rcds) {
      const name = rcdText(rcd.ratedA, rcd.sensitivityMa);
      if (name) below.set(name, (below.get(name) ?? 0) + 1);
    }
    const lines = [`ID ${rcdText(board.mainRcd.ratedA, board.mainRcd.sensitivityMa)}`, ...[...below].map(([name, count]) => `${count > 1 ? `${count} × ` : ""}ID ${name}`)];
    put(P7.rcds[1], "Diferencial general", lines.join("\n"), centre);
  } else {
    board.rcds.slice(0, P7.rcds.length).forEach((rcd, index) => {
      const covered = shown.filter((entry) => entry.circuit.rcdId === rcd.id).map((entry) => entry.circuit.code.trim() || entry.circuit.name.trim());
      put(P7.rcds[index], `Diferencial ${index + 1}`, [`ID ${rcdText(rcd.ratedA, rcd.sensitivityMa)}`, covered.length > 0 ? `(${covered.join(", ")})` : ""].filter(Boolean).join("\n"), centre);
    });
    rcdsInAnnex = Math.max(0, board.rcds.length - P7.rcds.length);
  }
  put(P7.mainBreaker, "Interruptor general", board.mainBreakerA !== null ? `IGA ${formatCompact(board.mainBreakerA)} A` : "", centre);
  // Línea de enlace con tierra: sección y material, si el conductor descrito los dice
  if (bondSection && !mainEarth) vertical(7, "Línea de enlace: sección", bondSection[1].replace(".", ","), P7.bondSection.x, P7.bondSection, 7, 9);
  const bondMaterial = /cobre|\bcu\b/i.test(link.earth.bondConductor) ? "Cobre" : /alumin|\bal\b/i.test(link.earth.bondConductor) ? "Aluminio" : "";
  if (bondMaterial && !mainEarth) vertical(7, "Línea de enlace: material", bondMaterial, P7.bondMaterial.x, P7.bondMaterial, 7, 9);

  // ===== Hoja 8 · Cálculos por tramos (anexo IV) =====
  put(P8.unifilarNumber, "N.º de esquema unifilar", "1", centre);
  const surfaceHint = /superficie|superficial|\bvist[ao]s?\b/i.test(dossier.layoutNote);
  const percent = (value: number | null | undefined) => (value === null || value === undefined ? "" : formatCompact(value, 2));
  const calcRow = (
    row: CalcRow,
    label: string,
    line: { lineType: Circuit["lineType"]; sectionMm2: number | null; lengthM: number | null; cable: string; material: Circuit["material"]; method: string; conduitMm: number | null },
    system: string,
    powerValueW: number | null,
    calc: LineResult | null,
    totalDrop: number | null,
  ) => {
    put(row.powerKw, `${label}: potencia`, kw(powerValueW), centre);
    put(row.lengthM, `${label}: longitud`, line.lengthM, centre);
    put(row.currentA, `${label}: intensidad`, calc?.designCurrentA != null ? formatCompact(calc.designCurrentA, 2) : "", centre);
    put(row.sectionMm2, `${label}: sección`, line.sectionMm2 !== null ? formatCompact(line.sectionMm2) : "", centre);
    put(row.dropPartial, `${label}: caída parcial`, percent(calc?.dropPercent), centre);
    put(row.dropTotal, `${label}: caída total`, percent(totalDrop), centre);
    // La tensión de aislamiento tiene su columna: se quita del nombre del cable
    const cableName = line.cable.replace(/\s*(0[,.]6\s*\/\s*1\s*kV|450\s*\/\s*750\s*V)/i, "").trim();
    put(row.cable, `${label}: tipo de conductor`, cableName, { align: "center", size: 6 });
    const rated = cableRatedKv(line.cable);
    put(row.insulation, `${label}: tensión de aislamiento`, rated === "0,6/1" ? "0,6/1 kV" : rated ? "450/750 V" : "", centre);
    const conduit = conduitCells(line, system, surfaceHint);
    put(row.noConduit, `${label}: sin tubo`, conduit.noConduit, centre);
    put(row.flushConduit, `${label}: tubo empotrado`, conduit.flush, centre);
    put(row.surfaceConduit, `${label}: tubo en superficie`, conduit.surface, centre);
    // Neutro de la misma sección que las fases: en monofásica siempre; en trifásica, hasta 16 mm² (de ahí en adelante puede ir reducido)
    const neutral = line.sectionMm2 !== null && (line.lineType === "singlePhase" || line.sectionMm2 <= 16) ? formatCompact(line.sectionMm2) : "";
    put(row.neutralMm2, `${label}: neutro`, neutral, centre);
    put(row.protectiveMm2, `${label}: protección`, line.sectionMm2 !== null ? formatCompact(protectiveConductorSection(line.sectionMm2)) : "", centre);
  };
  const add = (...values: Array<number | null | undefined>) => (values.some((value) => value === null || value === undefined) ? null : values.reduce<number>((sum, value) => sum + (value ?? 0), 0));
  const lgaDrop = link.lga.present ? (result.lga?.dropPercent ?? null) : 0;
  if (link.lga.present) calcRow(P8.lga, "LGA", link.lga, link.lga.system, link.lga.powerW, result.lga, result.lga?.dropPercent ?? null);
  const diTotal = add(lgaDrop, result.di.dropPercent);
  calcRow(P8.di, "Derivación individual", link.di, link.di.system, result.diPowerW, result.di, diTotal);
  shown.forEach((entry, index) => {
    const label = entry.circuit.code.trim() || entry.circuit.name.trim() || `Circuito ${index + 1}`;
    calcRow(P8.circuits[index], label, entry.circuit, "", entry.circuit.powerW, entry.line, add(diTotal, entry.line.dropPercent));
  });

  // Hojas que se entregan: todas, menos la de alumbrado exterior si no lo es
  const { width, height } = MTD_MURCIA_SOURCE.pageSize;
  const landscape: readonly number[] = MTD_MURCIA_SOURCE.landscapePages;
  const docPages: DocPage[] = [];
  pages.forEach((items, index) => {
    const number = index + 1;
    if (number === MTD_MURCIA_SOURCE.outdoorPage && !outdoorPage) return;
    const turned = landscape.includes(number);
    docPages.push({
      label: "",
      width: turned ? height : width,
      height: turned ? width : height,
      template: { pdf: MTD_MURCIA_FILES.pdf, pageIndex: index, image: MTD_MURCIA_FILES.image(number) },
      items,
    });
  });
  docPages.forEach((page, index) => {
    page.label = `Memoria técnica de diseño, hoja ${index + 1} de ${docPages.length}`;
  });
  if (needsSheet) docPages.push(...descriptionSheet(dossier, result, "Hoja adicional de la memoria técnica de diseño (Región de Murcia)"));

  return {
    file: { title: "Memoria técnica de diseño (Región de Murcia)", fileName: "memoria-tecnica-de-diseno", pages: docPages },
    overflow,
    annexCodes,
    rcdsInAnnex,
    descriptionSheet: needsSheet,
    outdoorPage,
    sketchWhole: sketch.whole,
  };
}
