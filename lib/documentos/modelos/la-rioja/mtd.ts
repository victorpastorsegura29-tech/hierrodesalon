// Memoria técnica de diseño de La Rioja: escribe los datos del expediente
// sobre el «Mod. BT-21 rev.6» del Gobierno de La Rioja (ver origen.ts), cada
// uno dentro de su casilla.
//
// El impreso tiene cuatro hojas: 1) titular, instalador, instalación, tipo de
// instalación (los grupos del apdo. 3.1 de la ITC-BT-04 con su límite) y
// receptores; 2) memoria descriptiva, cálculos justificativos, recarga del
// vehículo eléctrico, lugar, fecha y firma; 3) croquis del trazado; 4)
// esquema unifilar.

import { protectiveConductorSection } from "@/lib/calc/seccion-cable";
import { formatCompact, formatNumber } from "@/lib/formato";
import { isDwelling, type CircuitResult, type DossierResult, type LineResult } from "../../calculo";
import { fieldCross, fieldText, type DocFile, type DocPage, type FieldTextOptions, type FormField, type OverflowNote, type PageItem } from "../../pagina";
import type { DocumentationResult } from "../../requisitos";
import type { Dossier, EvScheme, Line, OtherInstallationType } from "../../tipos";
import { compactUnifilarFits, drawBlockDiagram, drawUnifilar } from "../../unifilar";
import { kw, material, num, splitAddress, surgeProtector } from "../comunes";
import { sketchInField } from "../croquis";
import { layoutText } from "../descripcion";
import { KIND_NAMES, WORK_NAMES } from "../hojas";
import { P1, P2, P3, P4, SKETCH_BOX } from "./casillas";
import { MTD_LA_RIOJA_FILES, MTD_LA_RIOJA_SOURCE } from "./origen";

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

/** ITC de cada una de las «otras instalaciones» del expediente. */
const OTHER_ITC: Record<OtherInstallationType, number> = {
  outdoorLighting: 9,
  extraLowVoltage: 36,
  luminousSigns: 44,
  fairs: 34,
  agricultural: 35,
  generating: 40,
  caravans: 41,
  marinas: 42,
  heatingCables: 46,
  waterPumps: 30,
  saunas: 50,
  homeAutomation: 51,
  evCharging: 52,
};

/**
 * Instrucciones técnicas complementarias que aplican, según lo que tiene la
 * instalación: «ITC-BT-04, 15, 17, 18, 19… y 52».
 */
export function laRiojaItcs(dossier: Dossier): string {
  const itcs = new Set<number>([4, 17, 18, 19, 20, 21, 22, 23, 24]);
  const { link, kind } = dossier;
  if (link.cgp.present) itcs.add(13);
  if (link.lga.present) itcs.add(14);
  if (link.di.sectionMm2 !== null || link.di.lengthM !== null) itcs.add(15);
  if (link.meters.inScope) itcs.add(16);
  if (isDwelling(kind) || kind === "commonServices") itcs.add(10);
  if (isDwelling(kind)) {
    itcs.add(25);
    itcs.add(26);
  }
  if (dossier.bathroom.present) itcs.add(27);
  if (kind === "publicPremises") itcs.add(28);
  // Los garajes son locales con riesgo de incendio o explosión, salvo los privados de 5 vehículos o menos (ITC-BT-29, apdo. 4.2)
  const garage = kind === "garageNatural" || kind === "garageForced";
  if (dossier.fireRisk || (garage && (dossier.site.parkingSpaces ?? Infinity) > 5)) itcs.add(29);
  if (dossier.specialPremises.length > 0) itcs.add(30);
  if (dossier.pool.present) itcs.add(31);
  if (kind === "temporaryWorks") itcs.add(33);
  if (kind === "outdoorLighting") itcs.add(9);
  for (const other of dossier.otherInstallations) itcs.add(OTHER_ITC[other.type]);
  if (dossier.ev.present) itcs.add(52);
  const list = [...itcs].sort((a, b) => a - b).map((itc) => String(itc).padStart(2, "0"));
  const last = list.pop();
  return list.length > 0 ? `ITC-BT-${list.join(", ")} y ${last}` : `ITC-BT-${last}`;
}

/** Cable, conductores y material de una línea: «RZ1-K (AS) 2×10+T10 mm² Cu». */
function lineCable(line: Pick<Line, "cable" | "sectionMm2" | "material" | "lineType">): string {
  const section = line.sectionMm2 !== null ? `${line.lineType === "singlePhase" ? 2 : 4}×${formatCompact(line.sectionMm2)}+T${formatCompact(protectiveConductorSection(line.sectionMm2))} mm² ${material(line)}` : "";
  return [line.cable.trim(), section].filter(Boolean).join(" ");
}

/** Resumen del cálculo de una línea en un renglón: cable, longitud, Ib, Iz y caída con su límite. */
function lineSummary(line: Pick<Line, "cable" | "sectionMm2" | "material" | "lineType" | "lengthM">, calc: LineResult | null): string {
  const parts = [lineCable(line)];
  if (line.lengthM !== null) parts.push(`${formatCompact(line.lengthM)} m`);
  if (calc?.designCurrentA != null) parts.push(`Ib ${formatNumber(calc.designCurrentA, 1)} A`);
  if (calc?.ampacityA != null) parts.push(`Iz ${formatCompact(calc.ampacityA, 1)} A`);
  if (calc?.dropPercent != null) parts.push(`caída ${formatNumber(calc.dropPercent, 2)} % (máx. ${formatCompact(calc.limitPercent)} %)`);
  return parts.filter(Boolean).join(", ");
}

export interface MtdLaRiojaResult {
  file: DocFile;
  overflow: OverflowNote[];
  /** `true` si el unifilar no cabe en el recuadro de la hoja 4 y se pone un diagrama de bloques. */
  blockDiagram: boolean;
  /** Circuitos que no caben en la tabla de receptores (10 filas): van juntos en la última. */
  receiversGrouped: number;
  /** El croquis del trazado va entero en su hoja del impreso: no hace falta otra. */
  sketchWhole: boolean;
}

/** Rellena el modelo BT-21 de La Rioja. */
export function buildMtdLaRioja(dossier: Dossier, result: DossierResult, documentation: DocumentationResult): MtdLaRiojaResult {
  const pages: PageItem[][] = Array.from({ length: MTD_LA_RIOJA_SOURCE.pages }, () => []);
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
  const centre: FieldTextOptions = { align: "center" };
  const { holder, site, supply, link, board, installer, designer } = dossier;
  const circuits = result.circuits;
  const dwelling = isDwelling(dossier.kind);
  const powerW = supply.plannedPowerW ?? (result.installedPowerW > 0 ? result.installedPowerW : null);
  const use = site.use.trim() || KIND_NAMES[dossier.kind];
  const withFloor = (address: string) => {
    const parts = splitAddress(address);
    return { street: parts.street, number: [parts.number, parts.floor, parts.door].filter(Boolean).join(", ") };
  };

  // ===== Hoja 1 =====
  // Titular
  put(P1.holderId, "NIF del titular", holder.idNumber, centre);
  put(P1.holderName, "Titular", holder.name);
  put(P1.holderTown, "Titular: municipio y provincia", [holder.town.trim(), holder.province.trim()].filter(Boolean).join(" (") + (holder.town.trim() && holder.province.trim() ? ")" : ""));
  const holderAddress = withFloor(holder.address);
  put(P1.holderStreet, "Titular: vía pública", holderAddress.street);
  put(P1.holderNumber, "Titular: número, escalera, planta y letra", holderAddress.number);
  put(P1.holderPostalCode, "Titular: código postal", holder.postalCode, centre);

  // Instalador que redacta la memoria (o el técnico titulado)
  if (designer.signs) {
    put(P1.installerName, "Autor de la memoria", designer.name);
    put(P1.installerCapacity, "En calidad de", "Técnico titulado competente");
    put(P1.installerRegistration, "N.º de colegiado y colegio", [designer.collegiateNumber.trim(), designer.college.trim()].filter(Boolean).join(", "));
  } else {
    put(P1.installerId, "NIF del instalador", installer.installerId, centre);
    put(P1.installerName, "Instalador", installer.installerName);
    put(P1.installerCapacity, "En calidad de", `Instalador habilitado, categoría ${installer.category === "IBTE" ? "especialista" : "básica"}`);
    const company = installer.company.trim();
    const registration = installer.registration.trim();
    put(P1.installerRegistration, "N.º de registro", registration ? `${registration}${company ? ` (empresa ${company})` : ""}` : "");
  }

  // Instalación
  put(P1.siteTown, "Instalación: municipio", site.town);
  put(P1.sitePostalCode, "Instalación: código postal", site.postalCode, centre);
  const siteAddress = withFloor(site.address);
  put(P1.siteStreet, "Instalación: vía pública", siteAddress.street);
  put(P1.siteNumber, "Instalación: número, escalera, planta y letra", siteAddress.number);

  // Tipo de instalación: el uso en la fila de cada grupo de la ITC-BT-04 en el que entra (y su cuadradito)
  const groups = new Set(documentation.findings.map((finding) => finding.group));
  const writeUse = (field: FormField, label: string, value: string) => put(field, `Tipo de instalación: ${label}`, value, { align: "center", size: 7.5 });
  const otherOf = (type: OtherInstallationType) => dossier.otherInstallations.filter((other) => other.type === type);
  const describe = (items: Array<{ description: string }>, fallback: string) => items.map((item) => item.description.trim()).filter(Boolean).join(", ") || fallback;
  if (groups.has("a")) writeUse(P1.use.industry, "industrias", use);
  if (groups.has("b")) {
    const humid = dossier.specialPremises.filter((item) => item.type === "humid" || item.type === "dusty" || item.type === "corrosion");
    const pumps = otherOf("waterPumps");
    cross(P1.humidCheck, humid.length > 0);
    cross(P1.pumpsCheck, pumps.length > 0);
    writeUse(P1.use.humid, "locales húmedos o bombas", describe([...humid, ...pumps], use));
  }
  if (groups.has("c")) {
    const wet = dossier.specialPremises.filter((item) => item.type === "wet");
    const generators = otherOf("generating");
    const heating = otherOf("heatingCables");
    if (wet.length > 0) writeUse(P1.use.wet, "locales mojados", describe(wet, use));
    const inverter = (dossier.supply.inverterKw ?? 0) > 0;
    if (generators.length > 0 || heating.length > 0 || inverter) {
      cross(P1.generatorsCheck, generators.length > 0 || inverter);
      cross(P1.heatingCheck, heating.length > 0);
      writeUse(P1.use.generators, "generadores o caldeo", describe([...generators, ...heating], use));
    }
  }
  if (groups.has("d")) {
    cross(P1.worksCheck, dossier.kind === "temporaryWorks");
    writeUse(P1.use.temporary, "temporales", use);
  }
  if (groups.has("e")) writeUse(P1.use.building, "edificios de viviendas, locales y oficinas", use);
  if (groups.has("f")) writeUse(P1.use.detached, "viviendas unifamiliares", use);
  if (groups.has("h")) writeUse(P1.use.garageNatural, "garajes con ventilación natural", site.parkingSpaces !== null ? `${use} (${site.parkingSpaces} plazas)` : use);
  if (groups.has("k")) writeUse(P1.use.outdoorLighting, "alumbrado exterior", dossier.kind === "outdoorLighting" ? use : describe(otherOf("outdoorLighting"), "Alumbrado exterior"));
  if (groups.has("n")) {
    const pool = dossier.pool.present ? dossier.pool : null;
    writeUse(pool?.kind === "fountain" ? P1.use.fountain : P1.use.pool, "piscinas o fuentes", pool?.kind === "fountain" ? "Fuente" : "Piscina");
  }
  if (groups.has("z")) writeUse(dossier.ev.outdoor ? P1.use.evOutdoor : P1.use.evCharging, "recarga del vehículo eléctrico", "Recarga de vehículo eléctrico");
  // Ningún grupo con límite: «Otras para las que no se precise proyecto»
  if (documentation.findings.length === 0) writeUse(P1.use.other, "otras", use);

  // Receptores: uno por circuito, con su potencia; si no caben en las 10 filas, el resto junto en la última
  const rows = P1.receivers;
  let receiversGrouped = 0;
  const receiverName = (entry: CircuitResult) => [entry.circuit.code.trim(), entry.circuit.name.trim()].filter(Boolean).join(" ");
  const writeReceiver = (row: (typeof rows)[number], name: string, watts: number | null) => {
    put(row.receiver, `Receptores: ${name}`, name);
    put(row.powerKw, `Receptores: ${name}, potencia`, kw(watts), centre);
  };
  const withPower = circuits.filter((entry) => entry.circuit.powerW !== null || entry.circuit.name.trim());
  if (withPower.length <= rows.length) {
    withPower.forEach((entry, index) => writeReceiver(rows[index], receiverName(entry), entry.circuit.powerW));
  } else {
    const shown = withPower.slice(0, rows.length - 1);
    const rest = withPower.slice(rows.length - 1);
    shown.forEach((entry, index) => writeReceiver(rows[index], receiverName(entry), entry.circuit.powerW));
    writeReceiver(rows[rows.length - 1], `Resto: ${rest.map((entry) => entry.circuit.code.trim() || entry.circuit.name.trim()).join(", ")}`, rest.reduce((sum, entry) => sum + (entry.circuit.powerW ?? 0), 0));
    receiversGrouped = rest.length;
  }

  // ===== Hoja 2 · Memoria descriptiva =====
  const address = [site.address.trim(), site.town.trim()].filter(Boolean).join(", ");
  put(P2.object, "Objeto", `${WORK_NAMES[dossier.work]} de baja tensión: ${use.toLowerCase()}${address ? `, en ${address}` : ""}.`, { valign: "top" });
  put(P2.itcs, "ITC de aplicación", laRiojaItcs(dossier));
  put(P2.materials, "Aparatos y materiales", "Con marcado CE y conformes a sus normas UNE (REBT, art. 6).");

  // Sistemas de protección
  const breaker = board.mainBreakerA !== null ? `Interruptor general automático de ${formatCompact(board.mainBreakerA)} A${board.mainBreakingKa !== null ? ` (poder de corte ${formatCompact(board.mainBreakingKa)} kA)` : ""}` : "";
  const pias = circuits.some((entry) => entry.circuit.protectionA !== null) ? "magnetotérmico en cada circuito" : "";
  put(P2.overloads, "Sobrecargas y cortocircuitos", [breaker, pias].filter(Boolean).join(" y ") + (breaker || pias ? " (ITC-BT-22)." : ""));
  put(P2.directContacts, "Contactos directos", "Aislamiento de las partes activas, barreras y envolventes (ITC-BT-24, apdo. 3).");
  const rcds = board.mainRcd.present ? [board.mainRcd, ...board.rcds] : board.rcds;
  const sensitivities = [...new Set(rcds.map((rcd) => rcd.sensitivityMa).filter((value): value is number => value !== null))].sort((a, b) => a - b);
  put(
    P2.indirectContacts,
    "Contactos indirectos",
    `Corte automático de la alimentación${sensitivities.length > 0 ? ` con diferenciales de ${sensitivities.map((value) => formatCompact(value)).join(" y ")} mA` : ""} y puesta a tierra de las masas (ITC-BT-24, apdo. 4).`,
  );

  // Potencias
  put(P2.maxAdmissible, "Potencia máxima admisible", result.maxAdmissiblePowerW !== null ? `${formatCompact(Math.round(result.maxAdmissiblePowerW))} W` : "");
  put(P2.installed, "Potencia instalada", powerW !== null ? `${formatCompact(Math.round(powerW))} W` : "");
  if (dwelling) {
    put(P2.dwellings, "Viviendas", `Electrificación ${supply.grade === "basic" ? "básica" : "elevada"}${powerW !== null ? `, ${formatCompact(Math.round(powerW))} W` : ""} (1 vivienda)`);
  }
  // Garajes: la ventilación (si es comunitario o particular, y la inspección periódica, los marca quien firma)
  cross(P2.garageNatural, dossier.kind === "garageNatural");
  cross(P2.garageForced, dossier.kind === "garageForced");

  // Otros: lo que no tiene sitio arriba
  const others: string[] = [];
  const surge = surgeProtector(dossier);
  if (surge) others.push(`Protección contra sobretensiones: ${surge}.`);
  if (dossier.bathroom.present) others.push("Cuarto de baño con volúmenes según la ITC-BT-27.");
  others.push("Esquema unifilar en la hoja 4 y cálculos en la hoja de cálculos adjunta.");
  put(P2.others, "Otros", others.join(" "), { valign: "top" });

  // Cálculos justificativos: un renglón por línea; el detalle, en la hoja de cálculos adjunta
  if (link.lga.present) put(P2.lga, "Cálculos: LGA", lineSummary(link.lga, result.lga));
  put(P2.di, "Cálculos: derivación individual", lineSummary(link.di, result.di));
  const worst = circuits.reduce<CircuitResult | null>((max, entry) => ((entry.totalDropPercent ?? -1) > (max?.totalDropPercent ?? -1) ? entry : max), null);
  if (worst && worst.totalDropPercent !== null) {
    put(P2.secondary, "Cálculos: líneas secundarias", `${circuits.length} circuitos; mayor caída acumulada ${formatNumber(worst.totalDropPercent, 2)} % en ${worst.circuit.code.trim() || worst.circuit.name.trim()} (ver hoja de cálculos).`);
  } else if (circuits.length > 0) {
    put(P2.secondary, "Cálculos: líneas secundarias", `${circuits.length} circuitos (ver hoja de cálculos).`);
  }
  const shortCircuit = result.shortCircuit.boardA !== null ? `Icc máx. ${formatNumber(result.shortCircuit.boardA / 1000, 2)} kA en el cuadro (Guía-BT, Anexo 3). ` : "";
  put(P2.protection, "Cálculos: protección", `${shortCircuit}PIA y diferenciales en el unifilar.`);
  const { maxResistanceOhm, limitV, worstSensitivityMa } = result.earth;
  const earthLimit = maxResistanceOhm !== null && worstSensitivityMa !== null ? `máxima ${formatCompact(maxResistanceOhm, 0)} Ω (${formatCompact(limitV)} V / ${formatCompact(worstSensitivityMa)} mA)` : "";
  put(P2.earth, "Cálculos: sistema de tierras", [link.earth.electrode.trim(), link.earth.resistanceOhm !== null ? `resistencia prevista ${num(link.earth.resistanceOhm)} Ω` : "", earthLimit].filter(Boolean).join("; "));
  // Se adjuntan tablas y el cuadro de resultados comparados con los valores reglamentarios (la hoja de cálculos)
  cross(P2.attachTables, true);
  cross(P2.attachResults, true);

  // Recarga del vehículo eléctrico: esquemas marcados (y la variante, si la tiene)
  if (dossier.ev.present) {
    for (const scheme of dossier.ev.schemes) {
      const main = scheme.charAt(0) as "1" | "2" | "3" | "4";
      cross(P2.evScheme[main], true);
      const variant = P2.evVariant[scheme as Exclude<EvScheme, "2">] as FormField | undefined;
      if (variant) cross(variant, true);
    }
  }

  // En ... a ... de ... de ...
  const [year, month, day] = dossier.signature.date.split("-");
  put(P2.place, "Lugar", dossier.signature.place, centre);
  put(P2.day, "Día", day ? String(Number(day)) : "", centre);
  put(P2.month, "Mes", MONTHS[Number(month) - 1] ?? "", centre);
  put(P2.year, "Año", year ?? "", centre);
  put(P2.signedBy, "Firma", designer.signs ? designer.name : installer.installerName, centre);

  // ===== Hoja 3 · Croquis del trazado, acotado: el del plano, con su nota; sin plano, lo dibuja quien firma =====
  const sketch = sketchInField(dossier, dossier.sketches.length > 0 ? SKETCH_BOX : P3.layout, layoutText(dossier));
  pages[2].push(...sketch.items);
  put(sketch.note, "Croquis del trazado", layoutText(dossier), { size: sketch.noteSize, valign: "top" });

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
    }
  }

  const { width, height } = MTD_LA_RIOJA_SOURCE.pageSize;
  const docPages: DocPage[] = pages.map((items, index) => ({
    label: `Memoria técnica de diseño, hoja ${index + 1} de ${pages.length}`,
    width,
    height,
    template: { pdf: MTD_LA_RIOJA_FILES.pdf, pageIndex: index, image: MTD_LA_RIOJA_FILES.image(index + 1) },
    items,
  }));

  return {
    file: { title: "Memoria técnica de diseño (La Rioja)", fileName: "memoria-tecnica-de-diseno", pages: docPages },
    overflow,
    blockDiagram,
    receiversGrouped,
    sketchWhole: sketch.whole,
  };
}
