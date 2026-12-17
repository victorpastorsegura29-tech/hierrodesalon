// Memoria técnica de diseño del País Vasco: escribe los datos del expediente
// sobre el modelo de MTD del Gobierno Vasco (ver origen.ts), cada uno dentro
// de su casilla.
//
// El modelo tiene cuatro hojas: 1) titular, características generales,
// acometida, CGP, línea de enlace, medida, protecciones, tierra, presupuesto y
// firma; 2) previsión de cargas, número de instalaciones y quién hace la
// memoria; 3) cuadro resumen de cálculo de circuitos; 4) croquis del
// emplazamiento y memoria descriptiva. El esquema unifilar no tiene recuadro:
// el impreso pide presentarlo completo aparte, y va en las hojas adjuntas.

import { formatCompact, formatNumber } from "@/lib/formato";
import { isDwelling, type CircuitResult, type DossierResult, type LineResult } from "../../calculo";
import { fieldCross, fieldText, type DocFile, type DocPage, type FieldTextOptions, type FormField, type OverflowNote, type PageItem } from "../../pagina";
import type { Dossier, InstallationKind, Line, LinkLine } from "../../tipos";
import { conduitColumn } from "../cataluna/mtd";
import { cableRatedKv, circuitWithPoints, conductorsText, material, mostSignificant, num } from "../comunes";
import { descriptiveText } from "../descripcion";
import { KIND_NAMES } from "../hojas";
import { P1, P2, P3, P4 } from "./casillas";
import { MTD_EUSKADI_FILES, MTD_EUSKADI_SOURCE } from "./origen";

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

/**
 * Código del «Tipo de instalación (2)» según la tabla de usos del Gobierno
 * Vasco (3-11-2022). Solo los que encajan sin duda: un local de pública
 * concurrencia (I1 a I4), los servicios comunes de un edificio o una
 * instalación con riesgo de incendio dependen de cosas que el expediente no
 * dice, y se dejan sin código.
 */
const EUSKADI_USES: Partial<Record<InstallationKind, string>> = {
  dwelling: "E2",
  premises: "E3",
  detachedDwelling: "F1",
  garageForced: "G1",
  garageNatural: "H1",
  industry: "A1",
  temporaryWorks: "D1",
  outdoorLighting: "K1",
};

/** Código de uso de la tabla del Gobierno Vasco, o `null` si hay que ponerlo a mano. */
export function euskadiUseCode(dossier: Dossier): string | null {
  if (dossier.fireRisk) return null;
  return EUSKADI_USES[dossier.kind] ?? null;
}

export interface MtdEuskadiResult {
  file: DocFile;
  overflow: OverflowNote[];
  /** Código de la tabla de usos escrito en el impreso, o `null` si se deja en blanco. */
  useCode: string | null;
  /** Circuitos que no caben en el cuadro resumen de la hoja 3 (solo pide los principales) y van solo en la hoja de cálculos. */
  annexCodes: string[];
  /** Circuitos que no caben en la previsión de cargas (9 filas de alumbrado y 9 de fuerza) y van juntos en «Resto». */
  loadsGrouped: number;
}

/** Tipo de la línea según la nota (4): aérea, subterránea o interior. */
function lineKind(system: string): string {
  const value = system.toLowerCase();
  if (/enterrad|subterr/.test(value)) return "Subterránea";
  if (/a[ée]re|posad|tensad|fachada/.test(value)) return "Aérea";
  return "Interior";
}

/** Tipo de toma de tierra de la nota (7): picas, placas o mallas, si el electrodo lo dice. */
function earthKind(electrode: string): { type: string; count: string } {
  const value = electrode.toLowerCase();
  const words: Record<string, string> = { una: "1", dos: "2", tres: "3", cuatro: "4", cinco: "5", seis: "6" };
  const count = /(\d+|una|dos|tres|cuatro|cinco|seis)\s+(picas?|placas?)/.exec(value);
  const type = /pica/.test(value) ? "Picas" : /placa/.test(value) ? "Placas" : /malla/.test(value) ? "Mallas" : "";
  return { type, count: count ? (words[count[1]] ?? count[1]) : "" };
}

/** Rellena el modelo vasco de la memoria técnica de diseño. */
export function buildMtdEuskadi(dossier: Dossier, result: DossierResult): MtdEuskadiResult {
  const pages: PageItem[][] = Array.from({ length: MTD_EUSKADI_SOURCE.pages }, () => []);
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
  const powerW = supply.plannedPowerW ?? (result.installedPowerW > 0 ? result.installedPowerW : null);
  const sum = (entries: CircuitResult[]) => Math.round(entries.reduce((total, entry) => total + (entry.circuit.powerW ?? 0), 0));
  const lighting = circuits.filter((entry) => entry.circuit.use === "lighting");
  const power = circuits.filter((entry) => entry.circuit.use === "power");
  const distinct = (values: Array<number | null>) =>
    [...new Set(values.filter((value): value is number => value !== null))]
      .sort((a, b) => a - b)
      .map((value) => formatCompact(value))
      .join(" / ");

  // ===== Hoja 1 =====
  // Titular: el nombre o la razón social entero en su casilla (los apellidos no se separan: no se sabe dónde parten)
  put(P1.holderId, "NIF del titular", holder.idNumber, centre);
  put(P1.holderName, "Titular", holder.name);
  // Localización de la instalación
  put(P1.address, "Dirección", site.address);
  put(P1.locality, "Localidad", site.town);
  put(P1.municipality, "Municipio", site.town);
  put(P1.postalCode, "Código postal", site.postalCode, centre);
  put(P1.territory, "Territorio histórico", site.province);
  put(P1.phone, "Teléfono", site.phone || holder.phone, centre);

  // Características generales
  const singlePhase = supply.lineType === "singlePhase";
  put(P1.voltage, "Tensión", singlePhase ? "230" : "400", right);
  put(P1.plannedW, "Potencia prevista", powerW, right);
  // Nota (1): N nueva; A ampliación o reforma
  put(P1.workCode, "Memoria por", dossier.work === "new" ? "N" : "A", centre);
  const useCode = euskadiUseCode(dossier);
  put(P1.useCode, "Tipo de instalación", useCode, centre);
  put(P1.use, "Uso de la instalación", site.use.trim() || KIND_NAMES[dossier.kind]);
  put(P1.surface, "Superficie", site.surfaceM2, right);

  // CGP o caja de seguridad (solo si la ejecuta esta memoria)
  if (link.cgp.present) {
    put(P1.cgpType, "Tipo de CGP", link.cgp.scheme);
    put(P1.cgpBaseA, "Intensidad de la base", link.cgp.ratedA, right);
    put(P1.cgpFuseA, "Intensidad del cartucho", link.cgp.fuseA, right);
  }

  // Línea general de alimentación o, si no hay, derivación individual
  const feeder: LinkLine = link.lga.present ? link.lga : link.di;
  put(P1.lineType, "Tipo de línea", lineKind(feeder.system), centre);
  put(P1.lineSection, "Sección de la línea", feeder.sectionMm2 !== null ? formatCompact(feeder.sectionMm2) : "", right);
  put(P1.lineMaterial, "Material de la línea", feeder.sectionMm2 !== null ? material(feeder) : "", centre);

  // Módulo de medida: solo si entra en esta memoria y el sitio es uno de los de la nota (6)
  if (link.meters.inScope && link.meters.placement === "concentratedRoom") put(P1.meterPlace, "Situación de la medida", "En cuarto de centralización");

  // Protecciones
  put(P1.mainBreakerA, "Interruptor general", board.mainBreakerA, right);
  put(P1.breakingKa, "Poder de corte", board.mainBreakingKa, right);
  const rcds = board.mainRcd.present ? [{ ratedA: board.mainRcd.ratedA, sensitivityMa: board.mainRcd.sensitivityMa }] : board.rcds;
  put(P1.rcdA, "Interruptor diferencial", distinct(rcds.map((rcd) => rcd.ratedA)), right);
  put(P1.rcdMa, "Sensibilidad", distinct(rcds.map((rcd) => rcd.sensitivityMa)), right);

  // Puesta a tierra: tipo y número de electrodos si el texto lo dice; la sección en la casilla de la línea que se describe
  const earth = earthKind(link.earth.electrode);
  put(P1.earthType, "Tipo de toma de tierra", earth.type, centre);
  put(P1.electrodes, "Electrodos", earth.count, centre);
  const bondSection = /(\d+(?:[.,]\d+)?)\s*mm/i.exec(link.earth.bondConductor);
  const mainEarth = /principal/i.test(link.earth.bondConductor);
  put(mainEarth ? P1.mainEarthSection : P1.bondSection, mainEarth ? "Línea principal de tierra" : "Línea de enlace", bondSection ? bondSection[1].replace(".", ",") : "", right);

  // Firma del autor: el instalador autorizado o el técnico titulado, con lugar y fecha
  const [year, month, day] = dossier.signature.date.split("-");
  const sign = designer.signs
    ? { name: P1.techName, place: P1.techPlace, day: P1.techDay, month: P1.techMonth, year: P1.techYear, who: designer.name }
    : { name: P1.installerName, place: P1.installerPlace, day: P1.installerDay, month: P1.installerMonth, year: P1.installerYear, who: installer.installerName };
  put(sign.name, "Autor de la memoria", sign.who);
  put(sign.place, "Lugar", dossier.signature.place);
  put(sign.day, "Día", day ? String(Number(day)) : "", centre);
  put(sign.month, "Mes", MONTHS[Number(month) - 1] ?? "", centre);
  put(sign.year, "Año", year ?? "", centre);

  // ===== Hoja 2 · Previsión de cargas =====
  let loadsGrouped = 0;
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
  if (isDwelling(dossier.kind)) {
    // Una vivienda: grado (B básico, E elevado), número 1, superficie y demanda máxima
    const row = P2.dwellings[0];
    put(row.grade, "Grado de electrificación", supply.grade === "basic" ? "B" : "E", centre);
    put(row.count, "N.º de viviendas", "1", centre);
    put(row.surface, "Superficie unitaria", site.surfaceM2, right);
    put(row.demandW, "Demanda por vivienda", powerW, right);
    put(P2.dwellingsW, "Cargas en viviendas (A)", powerW, right);
    put(P2.buildingW, "Cargas totales del edificio", powerW, right);
  } else if (dossier.kind === "commonServices") {
    put(P2.stairLightingW, "Alumbrado de escalera", lighting.length > 0 ? sum(lighting) : null, right);
    put(P2.otherServicesW, "Otros servicios", power.length > 0 ? sum(power) : null, right);
    put(P2.commonServicesW, "Cargas en servicios generales (B)", circuits.length > 0 ? sum(circuits) : null, right);
    put(P2.buildingW, "Cargas totales del edificio", powerW, right);
  } else {
    // Instalaciones industriales, agrarias, de servicios, etc.: receptores agrupados por circuito
    loadsGrouped = table(P2.lighting, lighting, "Alumbrado") + table(P2.power, power, "Fuerza");
    if (circuits.length > 0) put(P2.totalW, "Cargas totales previstas", sum(circuits), right);
  }
  put(P2.installations, "N.º de instalaciones individuales finales", "1", centre);

  // Quién hace la memoria
  if (designer.signs) {
    cross(P2.byTechnician, true);
    put(P2.techName, "Técnico", designer.name);
    put(P2.collegiateNumber, "N.º de colegiado", designer.collegiateNumber, centre);
    put(P2.college, "Colegio oficial", designer.college);
  } else {
    cross(P2.byInstaller, true);
    put(P2.installerName, "Instalador", installer.installerName);
    cross(installer.category === "IBTE" ? P2.specialist : P2.basic, true);
    if (installer.category === "IBTE") put(P2.specialities, "Modalidad", [...installer.specialities].sort((a, b) => a - b).join(", "), centre);
  }
  put(P2.company, "Empresa instaladora", installer.company);
  // N.º de empresa «NN/EIBT/NNNN»: la casilla de delante es corta (el prefijo) y la de detrás, larga. Se parte si viene así;
  // si no, entero en la casilla larga
  const registration = /^\s*(\w{1,3})\s*\/\s*EIBT\s*\/\s*(\w+)\s*$/i.exec(installer.registration);
  put(P2.companyNumber, "N.º de empresa", registration ? registration[1] : "", centre);
  put(P2.companySuffix, "N.º de empresa", registration ? registration[2] : installer.registration, centre);

  // ===== Hoja 3 · Cuadro resumen de cálculo =====
  // Tipo de instalación de la nota (4): A y B (H07 bajo tubo flexible empotrado o rígido en superficie) y C (canalización
  // prefabricada) vienen en el impreso; las demás formas se escriben como D, E y F
  const surfaceHint = /superficie|superficial|\bvist[ao]s?\b/i.test(dossier.layoutNote);
  const customCodes: string[] = [];
  const installationCode = (line: Pick<Line, "method" | "cable"> & { system?: string }): string => {
    const system = (line.system ?? "").toLowerCase();
    const rated = cableRatedKv(line.cable);
    const where = conduitColumn(line, surfaceHint);
    if (/prefabricad/.test(system)) return "C";
    if (rated === "0,45/0,75" && where === "embedded") return "A";
    if (rated === "0,45/0,75" && where === "surface") return "B";
    const words = where === "embedded" ? "bajo tubo empotrado" : where === "surface" ? "bajo tubo en superficie" : where === "buried" ? "bajo tubo enterrado" : line.system?.trim() || "al aire";
    const description = `${line.cable.trim() || "Conductores"} ${words}`;
    let index = customCodes.indexOf(description);
    if (index < 0 && customCodes.length < P3.customCodes.length) index = customCodes.push(description) - 1;
    return index < 0 ? "" : "DEF"[index];
  };
  type Row = (typeof P3.services)[number];
  const calcRow = (row: Row, label: string, shortName: string, line: Pick<Line, "lengthM" | "sectionMm2" | "material" | "cable" | "lineType" | "method"> & { system?: string }, powerValue: number | null, calc: LineResult | null, protectionA: number | null) => {
    if ("name" in row) {
      const fits = !fieldText(row.name, label, { size: 7 }).truncated;
      put(row.name, label, fits ? label : shortName, { size: 7 });
    }
    put(row.powerW, `${label}: potencia`, powerValue !== null ? Math.round(powerValue) : null, centre);
    put(row.voltageV, `${label}: tensión`, calc ? calc.voltageV : null, centre);
    put(row.currentA, `${label}: intensidad`, calc?.designCurrentA != null ? formatNumber(calc.designCurrentA, 2) : "", centre);
    put(row.conductors, `${label}: conductores`, line.sectionMm2 !== null ? `${conductorsText(line, line.lineType)} ${material(line)}` : "", centre);
    const rated = cableRatedKv(line.cable);
    put(row.insulationV, `${label}: aislamiento`, rated === "0,6/1" ? "0,6/1 kV" : rated ? "450/750" : "", { align: "center", size: 6 });
    put(row.installation, `${label}: tipo de instalación`, installationCode(line), centre);
    put(row.ampacityA, `${label}: intensidad admisible`, calc?.ampacityA != null ? formatCompact(calc.ampacityA, 1) : "", centre);
    put(row.protectionA, `${label}: protección`, protectionA, centre);
    put(row.lengthM, `${label}: longitud`, line.lengthM, centre);
    put(row.dropV, `${label}: caída`, calc?.dropV != null ? formatNumber(calc.dropV, 2) : "", centre);
  };
  // La acometida la da la distribuidora. La fila de enlace lleva la LGA o, si no hay, la derivación individual;
  // con LGA, la derivación va en la primera fila con nombre de «Derivaciones individuales»
  if (link.lga.present) {
    calcRow(P3.feeder, "LGA", "LGA", link.lga, link.lga.powerW, result.lga, link.lga.protectionA);
    calcRow(P3.derivations[2], "Derivación individual", "DI", link.di, result.diPowerW, result.di, link.di.protectionA);
  } else {
    calcRow(P3.feeder, "Derivación individual", "DI", link.di, result.diPowerW, result.di, link.di.protectionA);
  }
  // Circuitos: los de la vivienda en «Viviendas tipo» (6 filas); los demás en las cuatro filas con nombre de
  // instalaciones industriales, agrarias o de servicios. Si no caben, los más significativos (nota 2)
  const rows: Row[] = isDwelling(dossier.kind) ? [...P3.dwellingCircuits] : P3.services.filter((row) => "name" in row);
  const { shown, rest } = mostSignificant(circuits, rows.length, result);
  shown.forEach((entry, index) =>
    calcRow(
      rows[index],
      [entry.circuit.code.trim(), entry.circuit.name.trim()].filter(Boolean).join(" "),
      entry.circuit.code.trim() || entry.circuit.name.trim(),
      entry.circuit,
      entry.circuit.powerW,
      entry.line,
      entry.circuit.protectionA,
    ),
  );
  const annexCodes = rest.map((entry) => entry.circuit.code.trim() || entry.circuit.name.trim());
  customCodes.forEach((description, index) => put(P3.customCodes[index], `Tipo de instalación ${"DEF"[index]}`, description, { size: 7 }));

  // ===== Hoja 4 · Croquis del emplazamiento (nota del expediente) y memoria descriptiva =====
  put(P4.location, "Croquis del emplazamiento", dossier.locationNote.trim() ? `Emplazamiento: ${dossier.locationNote.trim()}` : "", { size: 9 });
  put(P4.memory, "Memoria descriptiva", descriptiveText(dossier, result).join("\n"), { size: 9 });

  const { width, height } = MTD_EUSKADI_SOURCE.pageSize;
  const docPages: DocPage[] = pages.map((items, index) => ({
    label: `Memoria técnica de diseño, hoja ${index + 1} de ${pages.length}`,
    width,
    height,
    template: { pdf: MTD_EUSKADI_FILES.pdf, pageIndex: index, image: MTD_EUSKADI_FILES.image(index + 1) },
    items,
  }));

  return {
    file: { title: "Memoria técnica de diseño (País Vasco)", fileName: "memoria-tecnica-de-diseno", pages: docPages },
    overflow,
    useCode,
    annexCodes,
    loadsGrouped,
  };
}
