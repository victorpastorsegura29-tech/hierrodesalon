// Memoria técnica de diseño de Cantabria: escribe los datos del expediente
// sobre el «Mod. MTD-BT (Anexo II)» del Gobierno de Cantabria (ver
// origen.ts), cada uno dentro de su casilla.
//
// El impreso tiene tres hojas: 1) titular, emplazamiento y uso,
// características técnicas y autor de la memoria; 2) datos del instalador o
// del técnico, previsión de cargas, cuadro resumen de cálculos (7 filas) y
// observaciones; 3) documentación adjunta y firma. El esquema unifilar es el
// anexo 1 y va en las hojas adjuntas.

import { protectiveConductorSection } from "@/lib/calc/seccion-cable";
import { formatCompact, formatNumber } from "@/lib/formato";
import { isDwelling, type CircuitResult, type DossierResult, type LineResult } from "../../calculo";
import { fieldCross, fieldText, type DocFile, type DocPage, type FieldTextOptions, type FormField, type OverflowNote, type PageItem } from "../../pagina";
import type { Dossier } from "../../tipos";
import { cableRatedKv, electrodeKind, linkLineKind, mostSignificant, num, splitAddress, surgeProtector } from "../comunes";
import { KIND_NAMES, METER_NAMES } from "../hojas";
import { P1, P2, P3, type CalcRow } from "./casillas";
import { MTD_CANTABRIA_FILES, MTD_CANTABRIA_SOURCE } from "./origen";

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

/** Tipos de vía que se separan del nombre de la calle para la casilla «Tipo de vía». */
const STREET_TYPES = /^(calle|c\/|avenida|avda\.?|av\.|plaza|pza\.?|paseo|camino|carretera|ctra\.?|ronda|travesía|urbanización|urb\.?|polígono|barrio|bajada|cuesta|glorieta|pasaje|callejón|lugar)\s+/i;

/** Dirección partida para las filas del impreso: tipo de vía, nombre, número, piso y puerta. */
export function cantabriaAddress(address: string): { streetType: string; street: string; number: string; floor: string; door: string } {
  const parts = splitAddress(address);
  const type = STREET_TYPES.exec(parts.street);
  return { streetType: type ? type[1] : "", street: type ? parts.street.slice(type[0].length) : parts.street, number: parts.number, floor: parts.floor, door: parts.door };
}

export interface MtdCantabriaResult {
  file: DocFile;
  overflow: OverflowNote[];
  /** Circuitos que no caben en el cuadro resumen (7 filas con la derivación individual) y van en la hoja de cálculos. */
  annexCodes: string[];
}

/** Rellena el modelo MTD-BT de Cantabria. */
export function buildMtdCantabria(dossier: Dossier, result: DossierResult): MtdCantabriaResult {
  const pages: PageItem[][] = Array.from({ length: MTD_CANTABRIA_SOURCE.pages }, () => []);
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
  const { holder, site, supply, link, board, installer, designer } = dossier;
  const circuits = result.circuits;
  const powerW = supply.plannedPowerW ?? (result.installedPowerW > 0 ? result.installedPowerW : null);
  const sum = (entries: CircuitResult[]) => Math.round(entries.reduce((total, entry) => total + (entry.circuit.powerW ?? 0), 0));
  const addressCells = (row: typeof P1.holderAddress, address: string, postalCode: string, town: string, label: string) => {
    const parts = cantabriaAddress(address);
    put(row.streetType, `${label}: tipo de vía`, parts.streetType, { size: 7 });
    put(row.street, `${label}: vía`, parts.street);
    put(row.number, `${label}: número`, parts.number, centre);
    put(row.floor, `${label}: piso`, parts.floor, centre);
    put(row.door, `${label}: puerta`, parts.door, centre);
    put(row.postalCode, `${label}: código postal`, postalCode, centre);
    put(row.locality, `${label}: localidad`, town);
  };

  // ===== Hoja 1 =====
  // 1.- Titular
  put(P1.holderId, "NIF del titular", holder.idNumber, centre);
  put(P1.holderName, "Titular", holder.name);
  addressCells(P1.holderAddress, holder.address, holder.postalCode, holder.town, "Titular");
  put(P1.holderMunicipality, "Titular: municipio", holder.town);
  put(P1.holderProvince, "Titular: provincia", holder.province);
  put(P1.holderPhone, "Titular: teléfono", holder.phone, centre);
  put(P1.holderEmail, "Titular: correo", holder.email, { size: 7 });

  // 2.- Identificación, emplazamiento y uso
  cross(P1.cupsCheck, supply.cups.trim() !== "");
  put(P1.cups, "CUPS", supply.cups);
  addressCells(P1.siteAddress, site.address, site.postalCode, site.town, "Emplazamiento");
  put(P1.siteMunicipality, "Emplazamiento: municipio", site.town);
  put(P1.siteProvince, "Emplazamiento: provincia", site.province);
  put(P1.cadastralRef, "Referencia catastral", site.cadastralRef, { size: 7 });
  put(P1.use, "Uso", site.use.trim() || KIND_NAMES[dossier.kind]);
  put(P1.surface, "Superficie útil", site.surfaceM2, centre);
  // Clasificación
  cross(P1.fireRisk, dossier.fireRisk);
  cross(P1.wet, dossier.specialPremises.some((premises) => premises.type === "wet" || premises.type === "humid"));
  cross(P1.publicPremises, dossier.kind === "publicPremises");
  cross(P1.works, dossier.kind === "temporaryWorks");

  // 3.- Características técnicas
  const singlePhase = supply.lineType === "singlePhase";
  put(P1.voltage, "Tensión", singlePhase ? "230" : "400", centre);
  put(P1.mainBreakerA, "IGA", board.mainBreakerA, centre);
  put(P1.maxAdmissibleW, "Potencia máxima admisible", result.maxAdmissiblePowerW !== null ? Math.round(result.maxAdmissiblePowerW) : null, { align: "center", size: 7 });
  // Tipo de acometida (nota 2: aérea, subterránea, interior), si la caja general dice cómo llega
  if (link.cgp.present && link.cgp.feed) put(P1.serviceType, "Tipo de acometida", link.cgp.feed === "underground" ? "Subterránea" : "Aérea", centre);
  if (board.mainRcd.present) {
    put(P1.mainRcdA, "Diferencial en cabeza", board.mainRcd.ratedA, centre);
    put(P1.mainRcdMa, "Diferencial en cabeza: sensibilidad", board.mainRcd.sensitivityMa, centre);
  }
  // Derivación individual: conductor según su denominación (UNE 20.434), sección y material
  put(P1.diCable, "Derivación individual: conductor", link.di.cable.trim(), { size: 7 });
  put(P1.diSection, "Derivación individual: sección", link.di.sectionMm2 !== null ? formatCompact(link.di.sectionMm2) : "", centre);
  cross(link.di.material === "copper" ? P1.copper : P1.aluminium, link.di.sectionMm2 !== null);
  // Módulo de medida: solo si entra en esta memoria. Situación (nota 6): CC cuarto, L local, A armario, F fachada
  if (link.meters.inScope) {
    put(P1.meterType, "Módulo de medida", METER_NAMES[link.meters.placement], { size: 7 });
    const place = { concentratedRoom: "CC", concentratedCabinet: "A", cpm: "F", individual: "", other: "" }[link.meters.placement];
    put(P1.meterPlace, "Situación de la medida", place, centre);
  }
  // Puesta a tierra (nota 7: picas, placas, malla)
  const earth = electrodeKind(link.earth.electrode);
  // Nota 7: «Picas, placas, malla, etc.»; un anillo o un conductor enterrado se dicen con esas palabras
  const earthType = earth.type || (/anillo/i.test(link.earth.electrode) ? "Anillo" : /conductor|cable/i.test(link.earth.electrode) ? "Conductor enterrado" : "");
  put(P1.earthType, "Tipo de toma de tierra", earthType, centre);
  put(P1.earthResistance, "Resistencia de tierra", link.earth.resistanceOhm, centre);
  const bondSection = /(\d+(?:[.,]\d+)?)\s*mm/i.exec(link.earth.bondConductor);
  put(P1.bondSection, "Línea de enlace con tierra", bondSection ? bondSection[1].replace(".", ",") : "", centre);
  put(P1.protectiveSection, "Conductor de protección", link.di.sectionMm2 !== null ? formatCompact(protectiveConductorSection(link.di.sectionMm2)) : "", centre);

  // 4.- Autor de la memoria: el instalador habilitado (con sus datos y los de la empresa) o el técnico titulado
  cross(designer.signs ? P1.byTechnician : P1.byInstaller, true);
  if (designer.signs) {
    put(P1.authorName, "Autor de la memoria", designer.name);
  } else {
    put(P1.authorId, "NIF del instalador", installer.installerId, centre);
    put(P1.authorName, "Autor de la memoria", installer.installerName);
    addressCells(P1.authorAddress, installer.address, "", installer.town, "Autor");
    put(P1.authorMunicipality, "Autor: municipio", installer.town);
    put(P1.authorPhone, "Autor: teléfono", installer.phone, centre);
    put(P1.authorEmail, "Autor: correo", installer.email, { size: 7 });
  }

  // ===== Hoja 2 =====
  if (designer.signs) {
    put(P2.collegiateNumber, "N.º de colegiado", designer.collegiateNumber, centre);
    put(P2.college, "Colegio oficial", designer.college);
  } else {
    put(P2.company, "Empresa instaladora", installer.company, { size: 7 });
    put(P2.companyRegistration, "N.º REI de la empresa", installer.registration, centre);
    put(P2.installerCategory, "Categoría", installer.category === "IBTE" ? "Especialista" : "Básica", centre);
  }

  // 5.- Previsión de cargas
  if (isDwelling(dossier.kind)) {
    cross(supply.grade === "basic" ? P2.basic : P2.elevated, true);
    put(P2.dwellings, "N.º de viviendas", "1", centre);
    put(P2.dwellingSurface, "Superficie unitaria", site.surfaceM2, centre);
    put(P2.dwellingDemandW, "Demanda máxima por vivienda", powerW !== null ? Math.round(powerW) : null, centre);
    put(P2.dwellingsW, "(A) Carga prevista en viviendas", powerW !== null ? Math.round(powerW) : null);
  } else if (dossier.kind === "commonServices") {
    const lifts = circuits.filter((entry) => /ascensor|elevador|montacarga/i.test(entry.circuit.name));
    const stairs = circuits.filter((entry) => !lifts.includes(entry) && entry.circuit.use === "lighting");
    const others = circuits.filter((entry) => !lifts.includes(entry) && !stairs.includes(entry));
    if (lifts.length > 0) put(P2.liftsW, "Ascensores", sum(lifts), centre);
    if (stairs.length > 0) put(P2.stairLightingW, "Alumbrado de escalera", sum(stairs), centre);
    if (others.length > 0) put(P2.otherServicesW, "Otros servicios", sum(others), centre);
    put(P2.servicesW, "(B) Carga prevista en servicios generales", powerW !== null ? Math.round(powerW) : null);
  } else if (dossier.kind === "garageNatural" || dossier.kind === "garageForced") {
    put(P2.garageM2, "Garajes", site.surfaceM2, centre);
    put(P2.servicesTotalW, "Potencia total prevista", powerW !== null ? Math.round(powerW) : null, centre);
    put(P2.servicesW, "(B) Carga prevista en servicios generales", powerW !== null ? Math.round(powerW) : null);
  } else if (dossier.kind === "premises" || dossier.kind === "publicPremises") {
    put(P2.premisesM2, "Superficie útil total", site.surfaceM2, centre);
    put(P2.premisesW, "(C) Carga prevista en locales", powerW !== null ? Math.round(powerW) : null);
  }
  put(P2.totalW, "Carga total prevista", powerW !== null ? Math.round(powerW) : null);

  // 6.- Cuadro resumen de cálculos (7 filas): derivación individual (nota 3) y los circuitos más significativos
  const cell: FieldTextOptions = { align: "center", size: 7 };
  const rcdOf = (rcdId: string) => board.rcds.find((rcd) => rcd.id === rcdId) ?? null;
  const calcRow = (row: CalcRow, code: string, receivers: string, line: { lengthM: number | null; sectionMm2: number | null; cable: string }, powerValue: number | null, calc: LineResult | null, protectionA: number | null, rcd: { ratedA: number | null; sensitivityMa: number | null } | null) => {
    put(row.code, `${code}: circuito`, code, cell);
    put(row.lengthM, `${code}: longitud`, line.lengthM, cell);
    put(row.receivers, `${code}: receptores`, receivers, { size: 7 });
    put(row.powerW, `${code}: potencia`, powerValue !== null ? Math.round(powerValue) : null, cell);
    put(row.currentA, `${code}: intensidad`, calc?.designCurrentA != null ? formatNumber(calc.designCurrentA, 2) : "", cell);
    put(row.voltageV, `${code}: tensión`, calc ? calc.voltageV : null, cell);
    const rated = cableRatedKv(line.cable);
    const insulation = rated === "0,6/1" ? "0,6/1 kV" : rated ? "450/750 V" : "";
    put(row.conductor, `${code}: conductor`, [line.cable.trim(), insulation && !line.cable.includes(insulation) ? insulation : ""].filter(Boolean).join(" "), { align: "center", size: 6 });
    put(row.ampacityA, `${code}: intensidad admisible`, calc?.ampacityA != null ? formatCompact(calc.ampacityA, 1) : "", cell);
    put(row.dropV, `${code}: caída en V`, calc?.dropV != null ? formatNumber(calc.dropV, 2) : "", cell);
    put(row.dropPercent, `${code}: caída en %`, calc?.dropPercent != null ? formatNumber(calc.dropPercent, 2) : "", cell);
    put(row.sectionMm2, `${code}: sección`, line.sectionMm2 !== null ? formatCompact(line.sectionMm2) : "", cell);
    put(row.breakerA, `${code}: PIA`, protectionA, cell);
    put(row.rcdA, `${code}: diferencial`, rcd?.ratedA ?? null, cell);
    put(row.rcdMa, `${code}: sensibilidad`, rcd?.sensitivityMa ?? null, cell);
  };
  const table = P2.table;
  let next = 0;
  const mainRcd = board.mainRcd.present ? board.mainRcd : null;
  calcRow(table[next++], "DI", "Derivación individual", link.di, result.diPowerW, result.di, link.di.protectionA, null);
  const { shown, rest } = mostSignificant(circuits, table.length - next, result);
  for (const entry of shown) {
    const code = entry.circuit.code.trim() || String(next);
    calcRow(table[next++], code, entry.circuit.name.trim(), entry.circuit, entry.circuit.powerW, entry.line, entry.circuit.protectionA, rcdOf(entry.circuit.rcdId) ?? mainRcd);
  }
  const annexCodes = rest.map((entry) => entry.circuit.code.trim() || entry.circuit.name.trim());

  // 7.- Observaciones
  const remarks: string[] = [];
  if (annexCodes.length > 0) {
    remarks.push(`El cuadro resumen tiene 7 filas: ${annexCodes.length === 1 ? `el circuito ${annexCodes[0]} va` : `los circuitos ${annexCodes.join(", ")} van`} en la hoja de cálculos adjunta.`);
  }
  const feeder = link.lga.present ? link.lga : null;
  if (feeder) remarks.push(`Línea general de alimentación: ${linkLineKind(feeder.system).toLowerCase()}, ${feeder.cable.trim()}${feeder.sectionMm2 !== null ? ` de ${formatCompact(feeder.sectionMm2)} mm²` : ""}.`);
  const surge = surgeProtector(dossier);
  if (surge) remarks.push(`Protección contra sobretensiones: ${surge}.`);
  put(P2.remarks, "Observaciones", remarks.join("\n"), { size: 8 });

  // ===== Hoja 3 · Documentación adjunta y firma =====
  // Anexo 1, el esquema unifilar, va siempre en las hojas adjuntas; el 3, el croquis, si el expediente trae el plano;
  // el 2, la tierra, lo añade el instalador
  cross(P3.unifilarAnnex, true);
  cross(P3.sketchAnnex, dossier.sketches.length > 0);
  const [year, month, day] = dossier.signature.date.split("-");
  put(P3.place, "Lugar", dossier.signature.place, centre);
  put(P3.day, "Día", day ? String(Number(day)) : "", centre);
  put(P3.month, "Mes", MONTHS[Number(month) - 1] ?? "", centre);
  put(P3.year, "Año", year ?? "", centre);
  put(P3.signedBy, "Firma", designer.signs ? designer.name : installer.installerName, centre);

  const { width, height } = MTD_CANTABRIA_SOURCE.pageSize;
  const docPages: DocPage[] = pages.map((items, index) => ({
    label: `Memoria técnica de diseño, hoja ${index + 1} de ${pages.length}`,
    width,
    height,
    template: { pdf: MTD_CANTABRIA_FILES.pdf, pageIndex: index, image: MTD_CANTABRIA_FILES.image(index + 1) },
    items,
  }));

  return {
    file: { title: "Memoria técnica de diseño (Cantabria)", fileName: "memoria-tecnica-de-diseno", pages: docPages },
    overflow,
    annexCodes,
  };
}
