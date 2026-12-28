// Memoria técnica de diseño de Andalucía: escribe los datos del expediente
// sobre el modelo de la Junta (anexo de la Resolución de 17 de junio de 2015,
// ver origen.ts), cada uno dentro de su casilla.
//
// El modelo tiene cuatro hojas: 1) titular, emplazamiento, quién firma y
// categoría del instalador; 2) caja general, LGA, contadores, derivaciones
// individuales, puesta a tierra y locales especiales; 3) otras instalaciones,
// receptores y cálculos de la instalación de enlace; 4) cálculos de los
// circuitos (dos filas), esquema unifilar y plano de emplazamiento.

import { protectiveConductorSection } from "@/lib/calc/seccion-cable";
import { formatCompact, formatNumber } from "@/lib/formato";
import { type CircuitResult, type DossierResult, type LineResult } from "../../calculo";
import { fieldCross, fieldText, type DocFile, type DocPage, type FieldTextOptions, type FormField, type OverflowNote, type PageItem } from "../../pagina";
import type { DocumentationResult } from "../../requisitos";
import type { Dossier, Line, SpecialPremisesType } from "../../tipos";
import { compactUnifilarFits, drawBlockDiagram, drawUnifilar } from "../../unifilar";
import { cableRatedKv, insulationText, kw, num, OTHER_ORDER, SPECIAL_NAMES, splitAddress } from "../comunes";
import { descriptiveText } from "../descripcion";
import { KIND_NAMES } from "../hojas";
import { P1, P2, P3, P4 } from "./casillas";
import { MTD_ANDALUCIA_FILES, MTD_ANDALUCIA_SOURCE } from "./origen";

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

/** Recuadro de descripción de cada tipo de local especial (cada uno sirve para dos). */
const SPECIAL_BOX: Record<SpecialPremisesType, number> = {
  humid: 0,
  wet: 0,
  highTemperature: 1,
  lowTemperature: 1,
  corrosion: 2,
  dusty: 2,
  batteries: 3,
  electricService: 3,
};

export interface MtdAndaluciaResult {
  file: DocFile;
  overflow: OverflowNote[];
  /** `true` si el unifilar no cabe en su recuadro y se pone un diagrama de bloques. */
  blockDiagram: boolean;
  /** Circuitos que no caben en la tabla de receptores (10 filas) y se agrupan en «Resto». */
  receiversGrouped: number;
}

/** «Cu 2×16+T16»: material, conductores activos y de protección. */
function sectionText(line: Pick<Line, "material" | "sectionMm2">, lineType: Line["lineType"]): string {
  if (line.sectionMm2 === null) return "";
  const active = lineType === "singlePhase" ? 2 : 4;
  return `${line.material === "copper" ? "Cu" : "Al"} ${active}×${formatCompact(line.sectionMm2)}+T${formatCompact(protectiveConductorSection(line.sectionMm2))}`;
}

function dropText(line: LineResult | null): string {
  return line && line.dropPercent !== null ? formatNumber(line.dropPercent, 2) : "";
}

/** Rellena el modelo andaluz de la memoria técnica de diseño. */
export function buildMtdAndalucia(dossier: Dossier, result: DossierResult, documentation: DocumentationResult): MtdAndaluciaResult {
  const pages: PageItem[][] = Array.from({ length: MTD_ANDALUCIA_SOURCE.pages }, () => []);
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
  // A · Titular
  put(P1.holderName, "Titular", holder.name);
  put(P1.holderId, "NIF del titular", holder.idNumber);
  put(P1.holderAddress, "Domicilio del titular", holder.address);
  put(P1.holderPostalCode, "CP del titular", holder.postalCode);
  put(P1.holderTown, "Localidad del titular", holder.town);
  put(P1.holderProvince, "Provincia del titular", holder.province);
  put(P1.holderPhone, "Teléfono del titular", holder.phone);
  put(P1.holderEmail, "Correo del titular", holder.email);
  put(P1.representative, "Representante", dossier.representative.name);
  put(P1.representativeId, "NIF del representante", dossier.representative.idNumber);

  // B · Emplazamiento y uso. La dirección se parte solo si está clara; si no, va entera
  const address = splitAddress(site.address);
  put(P1.siteAddress, "Emplazamiento", address.street);
  put(P1.siteNumber, "Número", address.number, centre);
  put(P1.siteFloor, "Piso", address.floor, centre);
  put(P1.siteDoor, "Puerta", address.door);
  put(P1.siteTown, "Localidad", site.town);
  put(P1.siteProvince, "Provincia", site.province);
  put(P1.sitePostalCode, "Código postal", site.postalCode);
  const group = documentation.findings[0];
  // La letra del grupo de la tabla del apartado 3.1 y, en palabras, la clase de instalación
  put(P1.installationType, "Tipo de instalación", group ? `${group.group}) ${KIND_NAMES[dossier.kind]}` : KIND_NAMES[dossier.kind]);
  put(P1.use, "Uso", site.use.trim() || KIND_NAMES[dossier.kind]);
  put(P1.surface, "Superficie", site.surfaceM2, right);
  cross(P1.workNew, dossier.work === "new");
  cross(P1.workExtension, dossier.work === "extension");
  cross(P1.workModification, dossier.work === "modification");

  // C · Quién firma
  if (designer.signs) {
    cross(P1.byTechnician, true);
    put(P1.technicianName, "Técnico", designer.name);
    put(P1.college, "Colegio", designer.college);
    put(P1.collegiateNumber, "N.º de colegiado", designer.collegiateNumber);
  } else {
    cross(P1.byInstaller, true);
    put(P1.installerName, "Instalador", installer.installerName);
    put(P1.installerId, "NIF del instalador", installer.installerId);
  }
  put(P1.company, "Empresa instaladora", installer.company);
  put(P1.companyId, "NIF de la empresa", installer.companyId);
  const [year, month, day] = dossier.signature.date.split("-");
  put(P1.place, "Lugar", dossier.signature.place, centre);
  put(P1.day, "Día", day ? String(Number(day)) : "", centre);
  put(P1.month, "Mes", MONTHS[Number(month) - 1] ?? "", centre);
  put(P1.year, "Año", year ?? "", centre);

  // D · Categoría del instalador
  cross(P1.basic, installer.category === "IBTB");
  cross(P1.specialist, installer.category === "IBTE");
  if (installer.category === "IBTE") {
    for (const speciality of installer.specialities) {
      const field = P1.modalities[speciality - 1];
      if (field) cross(field, true);
    }
  }

  // ===== Hoja 2 =====
  // E.1 · Caja general de protección (solo si se ejecuta con esta memoria)
  if (link.cgp.present) {
    cross(P2.cgpOverhead, link.cgp.feed === "overhead");
    cross(P2.cgpUnderground, link.cgp.feed === "underground");
    cross(P2.cgpSurface, link.cgp.mounting === "surface");
    cross(P2.cgpNiche, link.cgp.mounting === "niche");
    put(P2.cgpRatedA, "Intensidad de la CGP", link.cgp.ratedA, right);
    put(P2.cgpFuseA, "Fusibles de la CGP", link.cgp.fuseA, right);
  }

  // E.2 · Línea general de alimentación
  if (link.lga.present) {
    const rated = cableRatedKv(link.lga.cable);
    put(P2.lgaInsulationLevel, "Nivel de aislamiento de la LGA", rated ? `${rated} kV` : "");
    put(P2.lgaConductorMaterial, "Material de la LGA", link.lga.material === "copper" ? "Cobre" : "Aluminio");
    put(P2.lgaInsulationMaterial, "Aislamiento de la LGA", [link.lga.cable.trim(), insulationText(link.lga)].filter(Boolean).join(", "));
    if (link.lga.sectionMm2 !== null) {
      const s = formatCompact(link.lga.sectionMm2);
      put(P2.lgaSection, "Sección de la LGA", `${s} / ${s} / ${formatCompact(protectiveConductorSection(link.lga.sectionMm2))}`);
    }
  }
  // La potencia de este apartado es la de la LGA, la misma que en G-1: sin LGA, en blanco
  put(P2.lgaPowerKw, "Potencia prevista", link.lga.present ? kw(link.lga.powerW) : "", centre);

  // E.3 · Contadores
  if (link.meters.inScope) {
    const { placement } = link.meters;
    const concentrated = placement === "concentratedRoom" || placement === "concentratedCabinet";
    put(P2.metersIndividual, "Contador individual", concentrated ? "" : "X", centre);
    put(P2.metersConcentrated, "Contadores concentrados", concentrated ? "X" : "", centre);
    put(P2.metersInRoom, "En local", placement === "concentratedRoom" ? "X" : "", centre);
    put(P2.metersInCabinet, "En armario", placement === "concentratedCabinet" ? "X" : "", centre);
    if (concentrated) {
      put(P2.metersTotal, "Número de contadores", link.meters.totalMeters, centre);
      if (link.meters.mainSwitchA !== null) {
        put(P2.metersMainSwitch, "Interruptor general de maniobra", "X", centre);
        put(P2.metersMainSwitchA, "Intensidad del interruptor de maniobra", link.meters.mainSwitchA, right);
      }
    }
  }

  // E.4 · Derivaciones individuales: lo que pide su rótulo, en frases, y el resto de la memoria descriptiva
  const di = link.di;
  const diParts: string[] = [];
  if (di.sectionMm2 !== null) {
    const rated = cableRatedKv(di.cable);
    const s = formatCompact(di.sectionMm2);
    const neutral = supply.lineType === "singlePhase" ? `fase y neutro de ${s} mm²` : `fases de ${s} mm² y neutro de ${s} mm²`;
    diParts.push(
      `Derivación individual: ${[di.cable.trim(), rated ? `nivel de aislamiento ${rated} kV` : "", `aislamiento ${insulationText(di)}`, `conductor de ${di.material === "copper" ? "cobre" : "aluminio"}`].filter(Boolean).join(", ")}; ${neutral}, protección de ${formatCompact(protectiveConductorSection(di.sectionMm2))} mm²${di.protectionA !== null ? `; protegida con fusibles de ${num(di.protectionA)} A` : ""}${board.mainBreakerA !== null ? ` e interruptor general automático de ${num(board.mainBreakerA)} A` : ""}.`,
    );
  }
  const rest = descriptiveText(dossier, result).filter((sentence) => !sentence.startsWith("Derivación individual"));
  put(P2.individualLines, "Derivaciones individuales", [...diParts, ...rest].join("\n"), { size: 8 });

  // E.5 · Puesta a tierra
  put(P2.earthElectrode, "Electrodo", link.earth.electrode, { size: 7.5 });
  const bond = link.earth.bondConductor.trim();
  const bondSection = /(\d+(?:[.,]\d+)?)\s*mm/.exec(bond);
  put(P2.earthConductor, "Línea de enlace", bond);
  put(P2.earthSection, "Sección de la línea de enlace", bondSection ? `${bondSection[1]} mm²` : "");
  put(P2.earthOhm, "Resistencia de tierra", link.earth.resistanceOhm, right);

  // E.6 · Locales de características especiales
  const specialTexts: string[][] = [[], [], [], []];
  for (const item of dossier.specialPremises) {
    cross(P2.special[item.type], true);
    const description = item.description.trim();
    if (description) specialTexts[SPECIAL_BOX[item.type]].push(`${SPECIAL_NAMES[item.type]}: ${description}`);
  }
  specialTexts.forEach((list, index) => put(P2.specialText[index], `Locales especiales ${index + 1}`, list.join(". ")));

  // ===== Hoja 3 =====
  // E.7 · Otras instalaciones (la recarga del vehículo eléctrico también)
  const others = [...dossier.otherInstallations];
  if (dossier.ev.present && !others.some((other) => other.type === "evCharging")) {
    const schemes = dossier.ev.schemes.length > 0 ? `Esquema ${dossier.ev.schemes.join(", ")} de la ITC-BT-52` : "";
    others.push({ type: "evCharging", description: schemes, powerKw: dossier.ev.powerKw });
  }
  for (const other of others) {
    const row = P3.others[OTHER_ORDER.indexOf(other.type)];
    if (!row) continue;
    cross(row.check, true);
    // El alumbrado exterior tiene casillas aparte: la descripción va en la del tipo de lámpara
    put(other.type === "outdoorLighting" ? P3.outdoorLamp : row.description, "Otras instalaciones", other.description, { size: 7 });
    put(row.powerKw, "Potencia de otras instalaciones", other.powerKw, right);
  }

  // F · Receptores: una fila por circuito; si hay más de 10, la última es «Resto»
  const circuits = result.circuits;
  const rows = P3.receivers;
  const fits = circuits.length <= rows.length;
  const shown = fits ? circuits : circuits.slice(0, rows.length - 1);
  shown.forEach((entry, index) => {
    const { circuit } = entry;
    const points = circuit.points !== null ? ` (${circuit.points} ${circuit.use === "lighting" ? (circuit.points === 1 ? "punto" : "puntos") : circuit.points === 1 ? "toma" : "tomas"})` : "";
    put(rows[index].code, "Circuito", circuit.code, centre);
    put(rows[index].name, "Receptores", `${circuit.name.trim()}${points}`);
    put(rows[index].powerKw, "Potencia del circuito", kw(circuit.powerW), right);
  });
  let receiversGrouped = 0;
  if (!fits) {
    const grouped = circuits.slice(rows.length - 1);
    receiversGrouped = grouped.length;
    const last = rows[rows.length - 1];
    put(last.code, "Circuito", "Resto", centre);
    put(last.name, "Receptores", `Otros ${grouped.length} circuitos (${grouped.map((entry) => entry.circuit.code).join(", ")}), detallados en la hoja de cálculos adjunta`);
    put(last.powerKw, "Potencia del resto", kw(grouped.reduce((sum, entry) => sum + (entry.circuit.powerW ?? 0), 0)), right);
  }

  // G.1 · Instalaciones de enlace
  const linkRow = (fields: readonly FormField[], line: Line, lineResult: LineResult | null, powerW: number | null, label: string) => {
    put(fields[0], `${label}: potencia`, kw(powerW), centre);
    put(fields[1], `${label}: longitud`, line.lengthM, centre);
    put(fields[2], `${label}: sección`, sectionText(line, line.lineType), centre);
    put(fields[3], `${label}: intensidad admisible`, num(lineResult?.ampacityA ?? null, 1), centre);
    put(fields[4], `${label}: caída`, dropText(lineResult), centre);
  };
  if (link.lga.present && result.lga) linkRow(P3.lga, link.lga, result.lga, link.lga.powerW, "LGA");
  if (di.sectionMm2 !== null) linkRow(P3.di, { ...di, lineType: supply.lineType }, result.di, result.diPowerW, "Derivación");

  // ===== Hoja 4 =====
  // G.2 · Solo el circuito de alumbrado y el de tomas con mayor caída (lo dice el propio impreso)
  const worst = [result.worstLightingId, result.worstPowerId]
    .map((id) => circuits.find((entry) => entry.circuit.id === id))
    .filter((entry): entry is CircuitResult => entry !== undefined);
  worst.slice(0, P4.interior.length).forEach((entry, index) => {
    const fields = P4.interior[index];
    const { circuit, line } = entry;
    put(fields[0], "Circuito", [circuit.code.trim(), circuit.name.trim()].filter(Boolean).join(" "));
    put(fields[1], "Potencia", kw(circuit.powerW), centre);
    put(fields[2], "Longitud", circuit.lengthM, centre);
    put(fields[3], "Protección", circuit.protectionA, centre);
    put(fields[4], "Sección", sectionText(circuit, circuit.lineType), centre);
    put(fields[5], "Intensidad admisible", num(line.ampacityA, 1), centre);
    put(fields[6], "Caída", dropText(line), centre);
  });

  // H · Esquema unifilar (o diagrama de bloques si no cabe, como prevé el impreso)
  const area = P4.unifilar;
  const unifilarBox = { x: area.x + 2, y: area.y + 2, width: area.w - 4, height: area.h - 4 };
  let blockDiagram = false;
  if (dossier.circuits.length > 0) {
    if (compactUnifilarFits(dossier, unifilarBox)) {
      pages[3].push(...drawUnifilar(dossier, result, unifilarBox, { compact: true }));
    } else {
      blockDiagram = true;
      pages[3].push(...drawBlockDiagram(dossier, unifilarBox));
    }
  }

  // I · Plano de emplazamiento y croquis de acceso (texto; los dibujos van en hoja aparte)
  put(P4.location, "Plano de emplazamiento", [dossier.locationNote.trim(), dossier.layoutNote.trim()].filter(Boolean).join("\n"));

  const docPages: DocPage[] = pages.map((items, index) => ({
    label: `Memoria técnica de diseño, hoja ${index + 1} de ${pages.length}`,
    // Hojas del BOJA: 595 × 842 puntos
    width: 595,
    height: 842,
    template: { pdf: MTD_ANDALUCIA_FILES.pdf, pageIndex: index, image: MTD_ANDALUCIA_FILES.image(index + 1) },
    items,
  }));

  return {
    file: { title: "Memoria técnica de diseño (Andalucía)", fileName: "memoria-tecnica-de-diseno", pages: docPages },
    overflow,
    blockDiagram,
    receiversGrouped,
  };
}
