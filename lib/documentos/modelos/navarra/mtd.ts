// Memoria técnica de diseño de Navarra: escribe los datos del expediente
// sobre la memoria técnica Fc7.09.008.BT del Gobierno de Navarra (ver
// origen.ts), cada uno dentro de su casilla.
//
// El impreso tiene cinco hojas: 1) emplazamiento, instalación,
// características eléctricas, enlace, tierra, empresas y firma; 2) memoria;
// 3) cálculos de viviendas, servicios generales y garajes; 4) cálculos de
// industrias, agrarias o de servicios; 5) presupuesto. El croquis y el
// esquema unifilar son modelos A3 aparte: el unifilar va en las hojas
// adjuntas.
//
// Las casillas con desplegable del impreso se escriben con una de sus
// opciones, tal cual; las que dependen de las tablas propias de Navarra
// (grupo y clase de instalación) se dejan para el instalador.

import { formatCompact, formatNumber } from "@/lib/formato";
import { isDwelling, type CircuitResult, type DossierResult, type LineResult } from "../../calculo";
import { fieldCross, fieldText, type DocFile, type DocPage, type FieldTextOptions, type FormField, type OverflowNote, type PageItem } from "../../pagina";
import type { Dossier, InstallationKind, Line, LinkLine } from "../../tipos";
import { conduitColumn } from "../cataluna/mtd";
import { circuitWithPoints, circuitsByNumber, conductorsText, electrodeKind, kw, material, mostSignificant, num, surgeProtector, TRUNKING } from "../comunes";
import { descriptionSheet, descriptiveText } from "../descripcion";
import { KIND_NAMES } from "../hojas";
import { P1, P2, P3, P4, P5, type CalcRow } from "./casillas";
import { MTD_NAVARRA_FILES, MTD_NAVARRA_SOURCE } from "./origen";

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

/** Clase de edificio del impreso (la de la ITC-BT-10), solo cuando el tipo de instalación la dice sin duda. */
const BUILDING_CLASS: Partial<Record<InstallationKind, string>> = {
  dwelling: "Principalmente para viviendas",
  detachedDwelling: "Principalmente para viviendas",
  commonServices: "Principalmente para viviendas",
  premises: "Comerciales o de oficinas",
  industry: "Industria específica",
};

/** Clases que se calculan en la hoja 3 (viviendas, servicios generales y garajes); las demás, en la hoja 4. */
function usesDwellingSheet(kind: InstallationKind): boolean {
  return isDwelling(kind) || kind === "commonServices" || kind === "garageNatural" || kind === "garageForced";
}

/** Opción del desplegable «Constituida» (línea general y derivación individual) según cómo va la línea. */
function systemOption(line: Pick<Line, "method"> & { system?: string }, surfaceHint: boolean): string {
  const system = (line.system ?? "").toLowerCase();
  if (/prefabricad/.test(system)) return "Canalizaciones prefabricadas UNE-EN 60.439-2";
  if (TRUNKING.test(system)) return "Cond. aisl. en canales con tapa abrir útil";
  if (/conducto/.test(system)) return "Cond. aisl. en conductos cerrados de obra exclusiv.";
  const where = conduitColumn(line, surfaceHint);
  if (where === "embedded") return "Cond. aisl. inter. tubos empotr.";
  if (where === "buried") return "Cond. aisl. inter. tubos enterr.";
  if (where === "surface") return "Cond. aisl. inter. tubos mont. superf.";
  return "";
}

/** Partículas que van con el apellido siguiente: «de la Fuente». */
export const PARTICLES = new Set(["de", "del", "la", "las", "los", "y", "i"]);

/**
 * Parte un nombre completo en nombre y apellidos para las casillas del
 * instalador: los dos últimos apellidos (con sus partículas, «de la Fuente»)
 * y lo de delante es el nombre. Con una sola palabra, todo es nombre.
 */
export function splitPersonName(fullName: string): { firstName: string; surnames: string } {
  const words = fullName.trim().split(/\s+/).filter(Boolean);
  if (words.length < 2) return { firstName: words.join(" "), surnames: "" };
  let start = words.length;
  for (let surnames = 0; surnames < 2 && start > 1; surnames++) {
    start--;
    while (start > 1 && PARTICLES.has(words[start - 1].toLowerCase())) start--;
  }
  return { firstName: words.slice(0, start).join(" "), surnames: words.slice(start).join(" ") };
}

export interface MtdNavarraResult {
  file: DocFile;
  overflow: OverflowNote[];
  /** Circuitos que no caben en la tabla resumen de cálculo (18 filas) y van solo en la hoja de cálculos. */
  annexCodes: string[];
  /** Circuitos que no caben en la previsión de cargas de la hoja 4 (14 filas) y van juntos en «Resto». */
  loadsGrouped: number;
  /** `true` si la memoria descriptiva no cabe en la hoja 2 y va en una hoja adicional. */
  descriptionSheet: boolean;
}

/** Rellena la memoria técnica de diseño de Navarra. */
export function buildMtdNavarra(dossier: Dossier, result: DossierResult): MtdNavarraResult {
  const pages: PageItem[][] = Array.from({ length: MTD_NAVARRA_SOURCE.pages }, () => []);
  const overflow: OverflowNote[] = [];
  const put = (field: FormField, label: string, value: string | number | null, options?: FieldTextOptions) => {
    const textValue = typeof value === "number" ? num(value) : (value ?? "");
    if (!textValue.trim()) return;
    const drawn = fieldText(field, textValue, { size: 9, ...options });
    pages[field.page - 1].push(...drawn.items);
    if (drawn.truncated) overflow.push({ field: label, text: textValue });
  };
  const centre: FieldTextOptions = { align: "center" };
  const { site, supply, link, board, installer } = dossier;
  const circuits = result.circuits;
  const powerW = supply.plannedPowerW ?? (result.installedPowerW > 0 ? result.installedPowerW : null);
  const sum = (entries: CircuitResult[]) => Math.round(entries.reduce((total, entry) => total + (entry.circuit.powerW ?? 0), 0));
  const surfaceHint = /superficie|superficial|\bvist[ao]s?\b/i.test(dossier.layoutNote);
  const singlePhase = supply.lineType === "singlePhase";
  const [year, month, day] = dossier.signature.date.split("-");

  // ===== Hoja 1 =====
  // Emplazamiento (polígono, parcela, coordenadas y expediente, en blanco)
  put(P1.address, "Dirección", site.address);
  put(P1.town, "Localidad", site.town);
  put(P1.postalCode, "Código postal", site.postalCode, centre);
  put(P1.cups, "CUPS", supply.cups, { size: 7 });

  // Instalación
  put(P1.work, "Tipo de actuación", { new: "Nueva", extension: "Ampliación", modification: "Modificación" }[dossier.work], centre);
  const establishment = dossier.kind === "industry" ? "IN" : dossier.kind === "temporaryWorks" || dossier.kind === "other" ? "" : "NI";
  put(P1.establishment, "Tipo de establecimiento", establishment, centre);
  // Categoría que pide la instalación (ITC-BT-03, apartado 3.2): especialista si hay riesgo de incendio o explosión; básica si
  // la hace un instalador de categoría básica. Un especialista puede hacer las dos: entonces se deja para él
  const category = dossier.fireRisk ? "Especial" : installer.category === "IBTB" ? "Básica" : "";
  put(P1.category, "Categoría", category, { align: "center", size: 8 });
  put(P1.buildingClass, "Clase de edificio", BUILDING_CLASS[dossier.kind] ?? "", { size: 8 });
  put(P1.use, "Uso", site.use.trim() || KIND_NAMES[dossier.kind]);
  if (isDwelling(dossier.kind)) put(P1.grade, "Grado de electrificación", supply.grade === "basic" ? "Básica" : "Elevada", centre);

  // Características eléctricas principales: suministro desde la red de baja tensión de la distribuidora,
  // esquema TT (ITC-BT-08, apartado 3)
  put(P1.supplyAt, "Acometida en", "BT", centre);
  put(P1.earthingSystem, "Esquema de distribución", "TT", centre);
  if (link.cgp.present) {
    // Con línea general de alimentación (centralización, casos 2.2.2 y 2.2.3 de la ITC-BT-12), las dos casillas de la izquierda
    if (link.lga.present) {
      put(P1.cgpFuseBuildingA, "Fusible de la CGP", link.cgp.fuseA, centre);
    } else {
      put(P1.cgpFuseA, "Fusible de la CGP", link.cgp.fuseA, centre);
    }
  }
  if (link.lga.present && link.meters.inScope) put(P1.mainSwitchBuildingA, "Interruptor general de maniobra", link.meters.mainSwitchA, centre);
  put(P1.mainBreakerA, "Interruptor general automático", board.mainBreakerA, centre);
  if (board.mainRcd.present) {
    put(P1.mainRcdA, "Diferencial general", board.mainRcd.ratedA, centre);
    put(P1.mainRcdMa, "Diferencial general: sensibilidad", board.mainRcd.sensitivityMa, centre);
  }
  // Diferenciales de los circuitos: las dos parejas distintas (intensidad y sensibilidad) que hay sitio
  const pairs = [...new Map(board.rcds.filter((rcd) => rcd.ratedA !== null || rcd.sensitivityMa !== null).map((rcd) => [`${rcd.ratedA}/${rcd.sensitivityMa}`, rcd])).values()];
  const rcdFields = [
    [P1.rcd1A, P1.rcd1Ma],
    [P1.rcd2A, P1.rcd2Ma],
  ] as const;
  pairs.slice(0, 2).forEach((rcd, index) => {
    put(rcdFields[index][0], "Diferencial", rcd.ratedA, centre);
    put(rcdFields[index][1], "Diferencial: sensibilidad", rcd.sensitivityMa, centre);
  });
  const rcdsLeft = pairs.length > 2;
  // Tipo de conductor / conductores y sección (la acometida la da la distribuidora)
  const lineCells = (line: LinkLine, cableField: FormField, conductorsField: FormField, label: string) => {
    // El material va con el tipo de conductor: la casilla de los conductores es muy corta
    put(cableField, `${label}: conductor`, [line.cable.trim(), line.sectionMm2 !== null ? material(line) : ""].filter(Boolean).join(", "), { size: 8 });
    put(conductorsField, `${label}: conductores`, line.sectionMm2 !== null ? conductorsText(line, line.lineType) : "", { align: "center", size: 7 });
  };
  if (link.lga.present) lineCells(link.lga, P1.lgaCable, P1.lgaConductors, "Línea general");
  lineCells(link.di, P1.diCable, P1.diConductors, "Derivación individual");
  put(P1.maxAdmissibleKw, "Potencia máxima admisible", result.maxAdmissiblePowerW !== null ? `${kw(result.maxAdmissiblePowerW)} kW` : "", centre);
  // Sobretensiones: si el cuadro lleva protección, la situación es «controlada» (ITC-BT-23)
  if (surgeProtector(dossier)) {
    put(P1.surge, "Protección contra sobretensiones", "Sí", centre);
    put(P1.surgeSituation, "Situación de sobretensiones", "Controlada", centre);
  }
  put(P1.voltage, "Tensión", singlePhase ? "230" : "230/400", centre);
  put(P1.earthResistance, "Resistencia a tierra prevista", link.earth.resistanceOhm, centre);

  // Características complementarias: acometida (solo si es subterránea; la aérea puede ser sobre poste o pared)
  if (link.cgp.present && link.cgp.feed === "underground") put(P1.serviceType, "Acometida", "Subterránea");
  const placement = link.meters.placement;
  const severalPlaces = (link.meters.centralisations ?? 1) > 1;
  if (placement === "individual" || placement === "cpm") put(P1.linkScheme, "Esquema de enlace", "Un solo usuario (2.1)");
  if (placement === "concentratedRoom" || placement === "concentratedCabinet") {
    put(P1.linkScheme, "Esquema de enlace", severalPlaces ? "Varios usuarios cont. centr. más de un lugar (2.2.3)" : "Varios usuarios cont. central. mismo lugar (2.2.2)", { size: 8 });
  }
  if (link.cgp.present && link.cgp.scheme.trim()) put(placement === "cpm" ? P1.cpmType : P1.cgpType, placement === "cpm" ? "Caja de protección y medida" : "Caja general de protección", link.cgp.scheme.trim());
  const percent = (calc: LineResult | null) => (calc?.dropPercent != null ? formatNumber(calc.dropPercent, 2) : "");
  if (link.lga.present) {
    put(P1.lgaSystem, "Línea general: constituida", systemOption(link.lga, surfaceHint), { size: 8 });
    put(P1.lgaDropPercent, "Línea general: caída de tensión", percent(result.lga), centre);
  }
  put(P1.diSystem, "Derivación individual: constituida", systemOption(link.di, surfaceHint), { size: 8 });
  put(P1.diDropPercent, "Derivación individual: caída de tensión", percent(result.di), centre);
  // Contadores: solo si entran en esta memoria
  if (link.meters.inScope) {
    if (placement === "individual" || placement === "cpm") put(P1.metersLayout, "Forma de colocación", "Un usuario");
    if (placement === "concentratedRoom" || placement === "concentratedCabinet") {
      put(P1.metersLayout, "Forma de colocación", severalPlaces ? "Concentrados distinto lugar" : "Concentrados mismo lugar", { size: 8 });
      put(P1.metersConcentrated, "Colocación de los concentrados", placement === "concentratedRoom" ? "En local" : "En armario", centre);
    }
    put(P1.metersCount, "N.º de contadores", link.meters.totalMeters ?? (placement === "individual" || placement === "cpm" ? 1 : null), centre);
    if (placement === "concentratedRoom" && link.meters.extinguisher.trim()) put(P1.extinguisher, "Extintor", "Sí", centre);
  }
  // Tierra: número y tipo de electrodo si el texto lo dice; el conductor de tierra con su sección
  const earth = electrodeKind(link.earth.electrode);
  put(P1.electrodes, "N.º de electrodos", earth.count, centre);
  put(P1.electrodeType, "Tipo de electrodo", { Picas: "Pica", Placas: "Placas", Mallas: "Malla" }[earth.type] ?? "");
  const bondSection = /(\d+(?:[.,]\d+)?)\s*mm/i.exec(link.earth.bondConductor);
  const bondType = link.earth.bondConductor.replace(/(?:de\s+)?\d+(?:[.,]\d+)?\s*mm(?:²|2)?/i, "").replace(/\s+/g, " ").trim().replace(/[,;]$/, "");
  put(P1.earthConductorType, "Conductor de tierra: tipo", bondType, { size: 8 });
  put(P1.earthConductorSection, "Conductor de tierra: sección", bondSection ? `${bondSection[1].replace(".", ",")} mm²` : "");
  put(P1.distributor, "Empresa suministradora", supply.distributor);

  // Empresa instaladora e instalador habilitado
  put(P1.company, "Empresa instaladora", installer.company);
  put(P1.companyId, "NIF de la empresa", installer.companyId);
  put(P1.companyRegistration, "N.º de registro (RII)", installer.registration);
  const person = splitPersonName(installer.installerName);
  put(P1.installerFirstName, "Nombre del instalador", person.firstName);
  put(P1.installerSurnames, "Apellidos del instalador", person.surnames);
  put(P1.installerId, "DNI del instalador", installer.installerId, centre);
  // Lugar y fecha: «En ___ . a __ de ____ de 20__»
  const dateCells = (cells: { place: FormField; day: FormField; month: FormField; year: FormField }) => {
    put(cells.place, "Lugar", dossier.signature.place);
    put(cells.day, "Día", day ? String(Number(day)) : "", centre);
    put(cells.month, "Mes", MONTHS[Number(month) - 1] ?? "", centre);
    put(cells.year, "Año", year && year.startsWith("20") ? year.slice(2) : "");
  };
  dateCells(P1);

  // ===== Hoja 2 · Memoria =====
  const description = descriptiveText(dossier, result).join("\n");
  const drawnDescription = fieldText(P2.memory, description, { size: 9 });
  const needsSheet = drawnDescription.truncated || (drawnDescription.items[0]?.size ?? 9) < 6.5;
  if (needsSheet) {
    put(P2.memory, "Memoria", "Sigue en la hoja adicional de memoria descriptiva.");
  } else {
    pages[1].push(...drawnDescription.items);
  }

  // ===== Hojas 3 y 4 · Cálculos =====
  const dwellingSheet = usesDwellingSheet(dossier.kind);
  let loadsGrouped = 0;
  if (dwellingSheet) {
    if (isDwelling(dossier.kind)) {
      put(P3.grade, "Grado de electrificación", supply.grade === "basic" ? "Básica" : "Elevada", centre);
      put(P3.plannedW, "Previsión de potencia", powerW !== null ? `${num(Math.round(powerW))} W` : "", centre);
      for (const [number] of circuitsByNumber(circuits, 12)) pages[2].push(...fieldCross(P3.circuits[number - 1]));
    } else if (dossier.kind === "commonServices") {
      const lifts = circuits.filter((entry) => /ascensor|elevador|montacarga/i.test(entry.circuit.name));
      const stairs = circuits.filter((entry) => !lifts.includes(entry) && entry.circuit.use === "lighting");
      const others = circuits.filter((entry) => !lifts.includes(entry) && !stairs.includes(entry));
      const small: FieldTextOptions = { align: "center", size: 6 };
      if (lifts.length > 0) put(P3.liftsW, "Ascensores", sum(lifts), small);
      if (stairs.length > 0) put(P3.stairLightingW, "Alumbrado de escalera", sum(stairs), small);
      if (others.length > 0) put(P3.otherServicesW, "Otros servicios", sum(others), small);
      if (circuits.length > 0) put(P3.servicesW, "Carga de servicios generales", sum(circuits), small);
    } else {
      put(P3.garagesW, "Carga de garajes", powerW !== null ? Math.round(powerW) : null, { align: "center", size: 6 });
    }
    put(P3.plannedKw, "Potencia prevista", kw(powerW), centre);
  } else {
    // Receptores por circuito (14 filas): si no caben, los últimos juntos en «Resto»
    const rows = P4.receivers;
    const fits = circuits.length <= rows.length;
    const shown = fits ? circuits : circuits.slice(0, rows.length - 1);
    const small: FieldTextOptions = { align: "center", size: 8 };
    shown.forEach((entry, index) => {
      put(rows[index].number, "Receptor: n.º", entry.circuit.code.trim() || String(index + 1), small);
      put(rows[index].name, "Receptor", circuitWithPoints({ ...entry.circuit, code: "" }), { size: 8 });
      put(rows[index].voltageV, "Receptor: tensión", entry.line.voltageV, small);
      put(rows[index].powerKw, "Receptor: potencia", kw(entry.circuit.powerW), small);
    });
    if (!fits) {
      const grouped = circuits.slice(rows.length - 1);
      const last = rows[rows.length - 1];
      put(last.name, "Receptor", `Resto: ${grouped.map((entry) => entry.circuit.code.trim() || entry.circuit.name.trim()).join(", ")}`, { size: 8 });
      put(last.powerKw, "Receptor: potencia", kw(sum(grouped)), small);
      loadsGrouped = grouped.length;
    }
    const tiny: FieldTextOptions = { align: "center", size: 7 };
    const lighting = circuits.filter((entry) => entry.circuit.use === "lighting");
    const power = circuits.filter((entry) => entry.circuit.use === "power");
    if (lighting.length > 0) put(P4.lightingKw, "Potencia instalada de alumbrado", kw(sum(lighting)), tiny);
    if (power.length > 0) put(P4.powerKw, "Potencia instalada de fuerza", kw(sum(power)), tiny);
    if (circuits.length > 0) put(P4.installedKw, "Potencia total instalada", kw(sum(circuits)), tiny);
    put(P4.plannedKw, "Potencia prevista", kw(powerW), tiny);
  }

  // Tabla resumen de cálculo (18 filas): línea general, derivación individual y circuitos; si no caben, los más
  // significativos y el resto en la hoja de cálculos adjunta
  const table = dwellingSheet ? P3.table : P4.table;
  const cell: FieldTextOptions = { align: "center", size: 7 };
  const calcRow = (row: CalcRow, label: string, shortName: string, line: Pick<Line, "lengthM" | "sectionMm2" | "material" | "lineType">, powerValue: number | null, calc: LineResult | null, totalDrop: number | null, protectionA: number | null) => {
    // Si el nombre entero sale con letra muy pequeña, solo el código del circuito
    const whole = fieldText(row.name, label, { size: 7 });
    put(row.name, label, (whole.items[0]?.size ?? 7) < 6 && shortName ? shortName : label, { size: 7 });
    put(row.powerW, `${label}: potencia`, powerValue !== null ? Math.round(powerValue) : null, cell);
    put(row.voltageV, `${label}: tensión`, calc ? calc.voltageV : null, cell);
    put(row.lengthM, `${label}: longitud`, line.lengthM, cell);
    put(row.conductors, `${label}: conductores`, line.sectionMm2 !== null ? `${conductorsText(line, line.lineType)} ${material(line)}` : "", cell);
    put(row.currentA, `${label}: intensidad`, calc?.designCurrentA != null ? formatNumber(calc.designCurrentA, 2) : "", cell);
    put(row.ampacityA, `${label}: intensidad admisible`, calc?.ampacityA != null ? formatCompact(calc.ampacityA, 1) : "", cell);
    put(row.dropPercent, `${label}: caída parcial`, percent(calc), cell);
    put(row.totalDropPercent, `${label}: caída total`, totalDrop !== null ? formatNumber(totalDrop, 2) : "", cell);
    put(row.protectionA, `${label}: protección`, protectionA, cell);
  };
  let next = 0;
  if (link.lga.present) {
    calcRow(table[next++], "Línea general", "LGA", link.lga, link.lga.powerW, result.lga, result.lga?.dropPercent ?? null, link.cgp.fuseA);
  }
  calcRow(table[next++], "Derivación individual", "DI", link.di, result.diPowerW, result.di, result.di.dropPercent, link.di.protectionA);
  const { shown, rest } = mostSignificant(circuits, table.length - next, result);
  shown.forEach((entry) =>
    calcRow(
      table[next++],
      [entry.circuit.code.trim(), entry.circuit.name.trim()].filter(Boolean).join(" "),
      entry.circuit.code.trim(),
      entry.circuit,
      entry.circuit.powerW,
      entry.line,
      entry.totalDropPercent,
      entry.circuit.protectionA,
    ),
  );
  const annexCodes = rest.map((entry) => entry.circuit.code.trim() || entry.circuit.name.trim());
  const notes: string[] = [];
  if (annexCodes.length > 0) notes.push(`Circuitos ${annexCodes.join(", ")}: en la hoja de cálculos adjunta.`);
  if (rcdsLeft) notes.push(`Diferenciales de los circuitos: ${pairs.map((rcd) => `${num(rcd.ratedA)} A ${num(rcd.sensitivityMa)} mA`).join("; ")}.`);
  if (notes.length > 0) put(dwellingSheet ? P3.otherCalculations : P4.otherCalculations, "Otros cálculos", notes.join("\n"));

  // ===== Hoja 5 · Presupuesto (en blanco) y lugar y fecha =====
  dateCells(P5);

  const { width, height } = MTD_NAVARRA_SOURCE.pageSize;
  const docPages: DocPage[] = pages.map((items, index) => ({
    label: `Memoria técnica de diseño, hoja ${index + 1} de ${pages.length}`,
    width,
    height,
    template: { pdf: MTD_NAVARRA_FILES.pdf, pageIndex: index, image: MTD_NAVARRA_FILES.image(index + 1) },
    items,
  }));
  if (needsSheet) docPages.push(...descriptionSheet(dossier, result, "Hoja adicional de la memoria técnica de diseño (Navarra)"));

  return {
    file: { title: "Memoria técnica de diseño (Navarra)", fileName: "memoria-tecnica-de-diseno", pages: docPages },
    overflow,
    annexCodes,
    loadsGrouped,
    descriptionSheet: needsSheet,
  };
}
