// Memoria técnica de diseño de la Comunitat Valenciana: escribe los datos del
// expediente sobre el impreso oficial de la Generalitat (ver origen.ts), cada
// uno dentro de su casilla.
//
// El impreso tiene seis páginas: 1) titular, emplazamiento e instalación de
// enlace; 2) cuadro, canalizaciones, baños y locales especiales; 3) piscinas
// y otras instalaciones; 4) receptores y cálculos; 5) esquema unifilar,
// recarga del vehículo eléctrico y croquis; 6) categoría del instalador y firma.

import { protectiveConductorSection } from "@/lib/calc/seccion-cable";
import { formatCompact, formatNumber } from "@/lib/formato";
import { BT19_METHODS } from "@/lib/normativa/itc-bt-19";
import type { LineType } from "@/lib/normativa/rebt";
import { isDwelling, type DossierResult, type LineResult } from "../../calculo";
import { A4, BLACK, fieldCross, fieldText, type DocFile, type DocPage, type FieldTextOptions, type FormField, type OverflowNote, type PageItem } from "../../pagina";
import type { Dossier, EvScheme, Line, OtherInstallationType, SpecialPremisesType } from "../../tipos";
import { compactUnifilarFits, drawBlockDiagram, drawUnifilar } from "../../unifilar";
import { MTD_VALENCIA_FIELDS } from "./mtd-campos";
import { MTD_VALENCIA_FILES, MTD_VALENCIA_SOURCE } from "./origen";

type FieldName = keyof typeof MTD_VALENCIA_FIELDS;

const FIELDS: Record<FieldName, FormField> = MTD_VALENCIA_FIELDS;

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

/** Fila de cada tabla que corresponde a la derivación individual, según la clase de instalación. */
type DiRow = "doors" | "otherUses" | "premises";

function diRow(dossier: Dossier): DiRow {
  if (isDwelling(dossier.kind)) return "doors";
  if (dossier.kind === "premises" || dossier.kind === "publicPremises") return "premises";
  return "otherUses";
}

/** Número de fila en las tablas C.4, C.6 y E.1 (las tres siguen el mismo orden). */
const ROW_INDEX: Record<DiRow, { c4: number; c6: number; e1: number; e1Count: number }> = {
  doors: { c4: 2, c6: 1, e1: 2, e1Count: 1 },
  otherUses: { c4: 5, c6: 4, e1: 5, e1Count: 4 },
  premises: { c4: 7, c6: 6, e1: 7, e1Count: 6 },
};

const SPECIAL_CHECK: Record<SpecialPremisesType, FieldName> = {
  humid: "C11_CV1",
  wet: "C11_CV2",
  highTemperature: "C11_CV3",
  lowTemperature: "C11_CV4",
  corrosion: "C11_CV5",
  dusty: "C11_CV6",
  batteries: "C11_CV7",
  electricService: "C11_CV8",
};

/** Cada caja de texto del apartado C.11 sirve para dos tipos de local. */
const SPECIAL_TEXT: Record<SpecialPremisesType, FieldName> = {
  humid: "C11_CT1",
  wet: "C11_CT1",
  highTemperature: "C11_CT2",
  lowTemperature: "C11_CT2",
  corrosion: "C11_CT3",
  dusty: "C11_CT3",
  batteries: "C11_CT4",
  electricService: "C11_CT4",
};

const SPECIAL_NAMES: Record<SpecialPremisesType, string> = {
  humid: "Húmedo",
  wet: "Mojado",
  highTemperature: "Temperatura elevada",
  lowTemperature: "Muy baja temperatura",
  corrosion: "Riesgo de corrosión",
  dusty: "Polvoriento",
  batteries: "Baterías de acumuladores",
  electricService: "Afecto a un servicio eléctrico",
};

/** Orden de las «otras instalaciones» en el apartado C.13 (del 1 al 13). */
const OTHER_ORDER: OtherInstallationType[] = [
  "outdoorLighting",
  "extraLowVoltage",
  "luminousSigns",
  "fairs",
  "agricultural",
  "generating",
  "caravans",
  "marinas",
  "heatingCables",
  "waterPumps",
  "saunas",
  "homeAutomation",
  "evCharging",
];

const EV_CHECK: Record<EvScheme, FieldName> = {
  "1a": "G_CV1",
  "1b": "G_CV2",
  "1c": "G_CV3",
  "2": "G_CV4",
  "3a": "G_CV5",
  "3b": "G_CV6",
  "4a": "G_CV7",
  "4b": "G_CV8",
};

function num(value: number | null, maxDecimals = 2): string {
  return value === null ? "" : formatCompact(value, maxDecimals);
}

function kw(powerW: number | null): string {
  return powerW === null ? "" : formatCompact(powerW / 1000, 3);
}

function materialCode(line: Pick<Line, "material">): string {
  return line.material === "copper" ? "Cu" : "Al";
}

/** "Cu 2×10+T10": material, conductores activos y de protección. */
function sectionText(line: Pick<Line, "material" | "sectionMm2">, lineType: LineType): string {
  if (line.sectionMm2 === null) return "";
  const active = lineType === "singlePhase" ? 2 : 4;
  return `${materialCode(line)} ${active}×${formatCompact(line.sectionMm2)}+T${formatCompact(protectiveConductorSection(line.sectionMm2))}`;
}

function activeConductors(line: Pick<Line, "material" | "sectionMm2" | "cable">, lineType: LineType): string {
  if (line.sectionMm2 === null) return "";
  const active = lineType === "singlePhase" ? 2 : 4;
  return [line.cable.trim(), `${active}×${formatCompact(line.sectionMm2)} mm² ${materialCode(line)}`].filter(Boolean).join(" · ");
}

function protectiveConductor(line: Pick<Line, "material" | "sectionMm2">): string {
  if (line.sectionMm2 === null) return "";
  return `${formatCompact(protectiveConductorSection(line.sectionMm2))} mm² ${materialCode(line)}`;
}

function dropText(line: LineResult | null): string {
  return line && line.dropPercent !== null ? formatNumber(line.dropPercent, 2) : "";
}

/** Resultado de rellenar el impreso. */
export interface MtdValenciaResult {
  file: DocFile;
  /** Datos que no han cabido enteros en su casilla. */
  overflow: OverflowNote[];
  /** `true` si el unifilar no cabía en su recuadro y se ha puesto un diagrama de bloques. */
  blockDiagram: boolean;
  /** Circuitos que no caben en las tablas del impreso y van solo en las hojas anexas. */
  circuitsOnlyInAnnex: number;
}

/** Rellena el impreso valenciano de la memoria técnica de diseño. */
export function buildMtdValencia(dossier: Dossier, result: DossierResult): MtdValenciaResult {
  const pages: PageItem[][] = Array.from({ length: MTD_VALENCIA_SOURCE.pages }, () => []);
  const overflow: OverflowNote[] = [];

  const put = (name: FieldName, value: string | number | null, options?: FieldTextOptions) => {
    const textValue = typeof value === "number" ? num(value) : (value ?? "");
    if (!textValue.trim()) return;
    const field = FIELDS[name];
    const drawn = fieldText(field, textValue, options);
    pages[field.page - 1].push(...drawn.items);
    if (drawn.truncated) overflow.push({ field: name, text: textValue });
  };
  const cross = (name: FieldName, on: boolean) => {
    if (!on) return;
    const field = FIELDS[name];
    pages[field.page - 1].push(...fieldCross(field));
  };
  /** Casilla de una tabla cuyo nombre se compone de fila y columna. */
  const cell = (name: string, value: string | number | null, options?: FieldTextOptions) => {
    if (!(name in FIELDS)) throw new Error(`El impreso no tiene la casilla ${name}`);
    put(name as FieldName, value, options);
  };

  const { holder, site, supply, link, board, installer, designer } = dossier;
  const supplyType = supply.lineType;
  const row = ROW_INDEX[diRow(dossier)];
  const centre: FieldTextOptions = { align: "center" };

  // El código del impreso iba en una casilla en el margen: se repone tal cual
  pages.forEach((items, index) => {
    const field = FIELDS[`NOM_ARCHIVO@${index + 1}` as FieldName];
    items.push({
      kind: "text",
      x: field.x + field.w - 2.2,
      y: field.y + field.h,
      text: `IA - 23167 - 0${index + 1} - E`,
      size: 7,
      color: BLACK,
      vertical: true,
    });
  });

  // ===== Página 1 =====
  // A · Titular
  put("A_TIT_NOM", holder.name);
  put("A_TIT_DNI", holder.idNumber);
  put("A_TIT_DOM", holder.address);
  put("A_TIT_CP", holder.postalCode);
  put("A_TIT_LOC", holder.town);
  put("A_TIT_PRO", holder.province);
  put("A_TIT_CORREO", holder.email);
  put("A_TIT_TEL", holder.phone);
  put("A_REP_NOM", dossier.representative.name);
  put("A_REP_NIF", dossier.representative.idNumber);

  // B · Emplazamiento y uso
  put("B_EMPL", site.address);
  put("B_TEL", site.phone);
  put("B_LOC", site.town);
  put("B_PROV", site.province);
  put("B_CP", site.postalCode);
  put("B_REFCAD", site.cadastralRef);
  put("B_P_Inversor", supply.inverterKw);
  put("B_P_Instalada", result.installedPowerW > 0 ? kw(result.installedPowerW) : "");
  put("B_Uso", site.use);
  put("B_Superficie", site.surfaceM2);
  put("B_N_Modulos", supply.solarModules);

  // C.1 · Caja general de protección (solo si se ejecuta con esta memoria)
  if (link.cgp.present) {
    put("C_EMPL", link.cgp.location);
    cross("C1_CV1", link.cgp.feed === "overhead");
    cross("C1_CV2", link.cgp.feed === "underground");
    cross("C1_CV3", link.cgp.mounting === "surface");
    cross("C1_CV4", link.cgp.mounting === "niche");
    put("C_ENT", link.cgp.scheme);
    put("C_INOM", link.cgp.ratedA, centre);
    put("C_INFUS", link.cgp.fuseA, centre);
  }

  // C.2 · Línea general de alimentación
  if (link.lga.present) {
    put("C_CABL", activeConductors(link.lga, link.lga.lineType));
    put("C_COND", protectiveConductor(link.lga));
    put("C_SISTI", link.lga.system);
    put("C_DIM", link.lga.conduitMm !== null ? `Tubo de Ø ${num(link.lga.conduitMm)} mm` : "");
  }

  // C.3 · Contadores
  if (link.meters.inScope) {
    const { placement } = link.meters;
    const individual = placement === "individual" || placement === "cpm" || placement === "other";
    cross("C3_CV1", individual);
    cross("C3_CV2", placement === "cpm");
    if (placement === "other") put("C_OTRL", link.meters.otherPlace);
    cross("C3_CV3", !individual);
    cross("C3_CV4", placement === "concentratedRoom");
    cross("C3_CV5", placement === "concentratedCabinet");
    if (!individual) {
      put("C_NCC", link.meters.centralisations, centre);
      put("C_NTC", link.meters.totalMeters, centre);
      cross("C3_CV6", link.meters.mainSwitchA !== null);
      put("C_INNOM", link.meters.mainSwitchA, centre);
      cross("C3_CV7", link.meters.extinguisher.trim() !== "");
      put("C_EFEM", link.meters.extinguisher);
    }
  }

  // C.4 · Derivación individual
  const hasDi = link.di.sectionMm2 !== null;
  if (hasDi) {
    put("C4_SISTI", link.di.system);
    put("C4_DIM", link.di.conduitMm !== null ? `Tubo de Ø ${num(link.di.conduitMm)} mm` : "");
    const grade = isDwelling(dossier.kind) ? `Electrificación ${supply.grade === "basic" ? "básica" : "elevada"}` : site.use;
    cell(`C4_F${row.c4}_C2`, grade);
    cell(`C4_F${row.c4}_C3`, activeConductors(link.di, supplyType));
    cell(`C4_F${row.c4}_C4`, protectiveConductor(link.di));
    cell(`C4_F${row.c4}_C5`, link.di.protectionA, centre);
  }

  // C.5 · Puesta a tierra
  put("C_PRTE", [link.earth.electrode.trim(), link.earth.bondConductor.trim()].filter(Boolean).join(" + "));
  put("C_RESPT", link.earth.resistanceOhm, centre);

  // ===== Página 2 =====
  // C.6 · Dispositivos generales de mando y protección
  const poles = supplyType === "singlePhase" ? "2" : "4";
  if (board.mainBreakerA !== null) {
    cell(`T2_F${row.c6}_CT2`, poles, centre);
    cell(`T2_F${row.c6}_CT3`, board.mainBreakerA, centre);
    cell(`T2_F${row.c6}_CT4`, board.mainBreakingKa, centre);
  }
  // Diferencial general: el que está aguas arriba de los demás o, si solo hay uno, ese
  const generalRcd = board.mainRcd.present ? board.mainRcd : board.rcds.length === 1 ? board.rcds[0] : null;
  if (generalRcd) {
    cell(`T2_F${row.c6}_CT5`, poles, centre);
    cell(`T2_F${row.c6}_CT6`, generalRcd.ratedA, centre);
    cell(`T2_F${row.c6}_CT7`, generalRcd.sensitivityMa, centre);
  }
  if (board.mainRcd.present || board.rcds.length > 1) {
    const sensitivities = [...new Set(board.rcds.map((rcd) => rcd.sensitivityMa).filter((value): value is number => value !== null))];
    cell(`T2_F${row.c6}_CT8`, sensitivities.map((value) => num(value)).join(" / "), centre);
  }
  if (dossier.circuits.length > 0) cell(`T2_F${row.c6}_CT9`, "1");

  // C.8 · Sobretensiones
  put("C8_DESC", board.surge);
  put("C8_NIV", board.surgeOtherLevels);

  // C.9 · Tipos de canalización: una fila por cada pareja distinta de cable y sistema
  const conduitTypes: Array<{ cable: string; system: string }> = [];
  for (const circuit of dossier.circuits) {
    const cable = [circuit.cable.trim(), materialCode(circuit)].filter(Boolean).join(", ");
    const system = BT19_METHODS[circuit.method].name;
    if (!conduitTypes.some((entry) => entry.cable === cable && entry.system === system)) conduitTypes.push({ cable, system });
  }
  conduitTypes.slice(0, 6).forEach((entry, index) => {
    cell(`TC9_F${index + 1}_C2`, entry.cable);
    cell(`TC9_F${index + 1}_C3`, entry.system);
  });
  if (conduitTypes.length > 6) overflow.push({ field: "TC9_F6_C2", text: `Hay ${conduitTypes.length} tipos de canalización y el impreso solo tiene 6 filas.` });

  // C.10 · Locales con bañera o ducha
  if (dossier.bathroom.present) {
    dossier.bathroom.volumes.slice(0, 4).forEach((volume, index) => {
      cell(`TC10_F${index + 1}_C2`, volume.mechanisms);
      cell(`TC10_F${index + 1}_C3`, volume.devices);
    });
    cross("C10_LBR#0", dossier.bathroom.equipotential);
    cross("C10_LBR#1", !dossier.bathroom.equipotential);
    put("C_PCA", dossier.bathroom.accessibleParts);
  }

  // C.11 · Locales de características especiales
  const specialTexts = new Map<FieldName, string[]>();
  for (const item of dossier.specialPremises) {
    cross(SPECIAL_CHECK[item.type], true);
    const field = SPECIAL_TEXT[item.type];
    const list = specialTexts.get(field) ?? [];
    const description = item.description.trim();
    if (description) list.push(`${SPECIAL_NAMES[item.type]}: ${description}`);
    specialTexts.set(field, list);
  }
  for (const [field, list] of specialTexts) put(field, list.join(". "));

  // ===== Página 3 =====
  // C.12 · Piscinas y fuentes
  if (dossier.pool.present) {
    cross("C12_CV1", dossier.pool.kind === "pool");
    cross("C12_CV2", dossier.pool.kind === "fountain");
    dossier.pool.volumes.slice(0, 3).forEach((volume, index) => {
      cell(`TC12_F${index + 1}_C2`, volume.mechanisms);
      cell(`TC12_F${index + 1}_C3`, volume.devices);
    });
    put("C_CES", dossier.pool.equipotential);
    put("C_PCA2", dossier.pool.accessibleParts);
  }

  // C.13 · Otras instalaciones (la recarga del vehículo eléctrico también se anota aquí)
  const others = [...dossier.otherInstallations];
  if (dossier.ev.present && !others.some((other) => other.type === "evCharging")) {
    const schemes = dossier.ev.schemes.length > 0 ? `Esquema ${dossier.ev.schemes.join(", ")} de la ITC-BT-52` : "";
    others.push({ type: "evCharging", description: schemes, powerKw: dossier.ev.powerKw });
  }
  for (const other of others) {
    const position = OTHER_ORDER.indexOf(other.type) + 1;
    cross(`C13_CV${position}` as FieldName, true);
    if (position === 1) {
      // El alumbrado exterior tiene tres casillas; la descripción va en la del tipo de lámpara
      put("C_TLAMP", other.description);
      put("C_POTP", other.powerKw, centre);
    } else {
      cell(`C_TIP${position}`, other.description);
      cell(`C_POTP${position}`, other.powerKw, centre);
    }
  }

  // ===== Página 4 =====
  // D · Receptores: una fila por circuito. El impreso tiene 8 filas.
  const receiverRows = ["TD_F8", "TD_F9", "TD_F10", "TD_F1", "TD_F2", "TD_F3", "TD_F4", "TD_F5"];
  const circuits = result.circuits;
  const receiversFit = circuits.length <= receiverRows.length;
  const shownReceivers = receiversFit ? circuits : circuits.slice(0, receiverRows.length - 1);
  shownReceivers.forEach((entry, index) => {
    const { circuit } = entry;
    const points = circuit.points !== null ? ` (${circuit.points} ${circuit.use === "lighting" ? "puntos" : "tomas"})` : "";
    cell(`${receiverRows[index]}_C1`, circuit.code, centre);
    cell(`${receiverRows[index]}_C2`, `${circuit.name.trim()}${points}`);
    cell(`${receiverRows[index]}_C3`, kw(circuit.powerW), centre);
  });
  if (!receiversFit) {
    const rest = circuits.slice(receiverRows.length - 1);
    const restPower = rest.reduce((sum, entry) => sum + (entry.circuit.powerW ?? 0), 0);
    const last = receiverRows[receiverRows.length - 1];
    cell(`${last}_C1`, "Resto", centre);
    cell(`${last}_C2`, `Otros ${rest.length} circuitos, detallados en la hoja de cálculos adjunta`);
    cell(`${last}_C3`, kw(restPower), centre);
  }

  // E.1 · Instalaciones de enlace
  if (link.lga.present && result.lga) {
    cell("TE1_F1_C1", kw(link.lga.powerW), centre);
    cell("TE1-F1_C2", link.lga.lengthM, centre);
    cell("TE1_F1_C3", sectionText(link.lga, link.lga.lineType), centre);
    cell("TE1_F1_C4", num(result.lga.ampacityA, 1), centre);
    cell("TE1_F1_C5", dropText(result.lga), centre);
  }
  if (hasDi) {
    cell(`TE1_CT${row.e1Count}`, "1", centre);
    cell(`TE1_F${row.e1}_C1`, kw(result.diPowerW), centre);
    cell(`TE1_F${row.e1}_C2`, link.di.lengthM, centre);
    cell(`TE1_F${row.e1}_C3`, sectionText(link.di, supplyType), centre);
    cell(`TE1_F${row.e1}_C4`, num(result.di.ampacityA, 1), centre);
    cell(`TE1_F${row.e1}_C5`, dropText(result.di), centre);
  }

  // E.2 · Líneas y circuitos interiores. El impreso tiene 9 filas: si hay más
  // circuitos, primero los de mayor caída de tensión (notas 8 y 9 del impreso).
  const interiorRows = 9;
  let interior = circuits;
  let circuitsOnlyInAnnex = 0;
  if (circuits.length > interiorRows) {
    const byDrop = [...circuits].sort((a, b) => (b.line.dropPercent ?? -1) - (a.line.dropPercent ?? -1));
    const chosen = new Set(byDrop.slice(0, interiorRows - 1).map((entry) => entry.circuit.id));
    for (const id of [result.worstLightingId, result.worstPowerId]) if (id) chosen.add(id);
    interior = circuits.filter((entry) => chosen.has(entry.circuit.id)).slice(0, interiorRows - 1);
    circuitsOnlyInAnnex = circuits.length - interior.length;
  }
  interior.forEach((entry, index) => {
    const { circuit, line } = entry;
    const rowName = `TE2_F${index + 1}`;
    cell(`${rowName}_C1`, [circuit.code.trim(), circuit.name.trim()].filter(Boolean).join(" "));
    cell(`${rowName}_C2`, kw(circuit.powerW), centre);
    cell(`${rowName}_C3`, circuit.lengthM, centre);
    cell(`${rowName}_C4`, circuit.protectionA, centre);
    cell(`${rowName}_C5`, sectionText(circuit, circuit.lineType), centre);
    cell(`${rowName}_C6`, num(line.ampacityA, 1), centre);
    cell(`${rowName}_C7`, dropText(line), centre);
  });
  if (circuitsOnlyInAnnex > 0) {
    cell(`TE2_F${interiorRows}_C1`, `Resto: ${circuitsOnlyInAnnex} circuitos`);
    cell(`TE2_F${interiorRows}_C4`, "Ver la hoja de cálculos adjunta");
  }

  // ===== Página 5 =====
  // F · Esquema unifilar (o diagrama de bloques si no cabe en el recuadro)
  const unifilarField = FIELDS.F_CT1;
  const unifilarBox = { x: unifilarField.x + 2, y: unifilarField.y + 2, width: unifilarField.w - 4, height: unifilarField.h - 4 };
  let blockDiagram = false;
  if (dossier.circuits.length > 0) {
    if (compactUnifilarFits(dossier, unifilarBox)) {
      pages[4].push(...drawUnifilar(dossier, result, unifilarBox, { compact: true }));
    } else {
      blockDiagram = true;
      pages[4].push(...drawBlockDiagram(dossier, unifilarBox));
    }
  }

  // G · Recarga del vehículo eléctrico
  if (dossier.ev.present) {
    put("G_prc", dossier.ev.powerKw, centre);
    for (const scheme of dossier.ev.schemes) cross(EV_CHECK[scheme], true);
  }

  // H e I · Croquis del trazado y plano de emplazamiento (texto; los dibujos van en hoja aparte)
  put("H_CT1", dossier.layoutNote, { size: 8 });
  put("I_CT1", dossier.locationNote, { size: 8 });

  // ===== Página 6 =====
  // J · Categoría y especialidad del instalador
  cross("I_CV_IBTB1", installer.category === "IBTB");
  if (installer.category === "IBTE") {
    for (const speciality of installer.specialities) {
      if (speciality >= 1 && speciality <= 9) cross(`I_CV_IBTE${speciality}` as FieldName, true);
    }
  }

  // K · Quién firma la memoria. Siempre con el reglamento vigente (RD 842/2002).
  const [year, month, day] = dossier.signature.date.split("-");
  const monthName = MONTHS[Number(month) - 1] ?? "";
  const dayText = day ? String(Number(day)) : "";
  if (designer.signs) {
    put("J_CT1V", designer.collegiateNumber, centre);
    put("J_CT2V", designer.college);
    put("J_CT1C", designer.collegiateNumber, centre);
    put("J_CT2C", designer.college);
    cross("CasillaVerificación1_v", true);
    cross("CasillaVerificación3_c", true);
    put("FI_LLOC_1", dossier.signature.place, centre);
    put("FI_DIA_1", dayText, centre);
    put("FI_MES_1", monthName, centre);
    put("FI_ANY_1", year ?? "", centre);
  } else {
    cross("CasillaVerificación5_v", true);
    cross("CasillaVerificación7_c", true);
    put("FI_LLOC", dossier.signature.place, centre);
    put("FI_DIA", dayText, centre);
    put("FI_MES", monthName, centre);
    put("FI_ANY", year ?? "", centre);
  }

  const docPages: DocPage[] = pages.map((items, index) => ({
    label: `Memoria técnica de diseño, página ${index + 1} de ${pages.length}`,
    width: A4.width,
    height: A4.height,
    template: { pdf: MTD_VALENCIA_FILES.pdf, pageIndex: index, image: MTD_VALENCIA_FILES.image(index + 1) },
    items,
  }));

  return {
    file: { title: "Memoria técnica de diseño (Comunitat Valenciana)", fileName: "memoria-tecnica-de-diseno", pages: docPages },
    overflow,
    blockDiagram,
    circuitsOnlyInAnnex,
  };
}
