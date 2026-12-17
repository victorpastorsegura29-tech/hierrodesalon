// Memoria técnica de diseño de la Comunidad de Madrid: escribe los datos del
// expediente sobre el impreso oficial (ver origen.ts), cada uno dentro de su
// casilla.
//
// El impreso tiene seis páginas: 1) datos administrativos, características
// generales y quién firma; 2) previsión de cargas (ITC-BT-10); 3) resumen de
// la LGA, el punto de medida, las derivaciones y los dispositivos generales;
// 4) tabla de las instalaciones de enlace (apaisada); 5) tabla de los
// circuitos interiores; 6) memoria descriptiva y documentación adjunta.
//
// Las casillas del impreso se llaman «Texto1», «Texto2»...: aquí se nombran
// una a una (páginas 1, 2, 3 y 6) o se recorren como filas y columnas de
// tabla (páginas 4 y 5).

import { protectiveConductorSection } from "@/lib/calc/seccion-cable";
import { formatCompact } from "@/lib/formato";
import type { LineType } from "@/lib/normativa/rebt";
import { isDwelling, type CircuitResult, type DossierResult, type LineResult } from "../../calculo";
import { INK, fieldCross, fieldText, text, type DocFile, type DocPage, type FieldTextOptions, type FormField, type OverflowNote, type PageItem } from "../../pagina";
import { sanitizeText, wrapText } from "../../texto";
import type { Circuit, Dossier, LinkLine } from "../../tipos";
import { admissiblePowerW, bt20Code, cableRatedKv, conductorsText, insulationText, kw, kw2, material, num, phases } from "../comunes";
import { descriptiveText } from "../descripcion";

export { bt20Code, cableRatedKv };
import { KIND_NAMES } from "../hojas";
import { MTD_MADRID_FIELDS } from "./mtd-campos";
import { MTD_MADRID_FILES, MTD_MADRID_SOURCE } from "./origen";

type FieldName = keyof typeof MTD_MADRID_FIELDS;

const FIELDS: Record<string, FormField> = MTD_MADRID_FIELDS;

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

// ---------------------------------------------------------------------------
// Casillas sueltas (páginas 1, 2, 3 y 6), con el nombre que tienen en el impreso
// ---------------------------------------------------------------------------

/** Página 1: datos administrativos, características generales y firmante. */
const P1 = {
  holderId: "Texto2",
  holderName: "Texto3",
  holderAddress: "Texto6",
  holderTown: "Texto7",
  holderPostalCode: "Texto8",
  siteAddress: "Texto9",
  siteTown: "Texto10",
  sitePostalCode: "Texto11",
  siteUse: "Texto12",
  voltage: "Texto13",
  grade: "Texto15",
  /** Nota (1): N nueva, A ampliación o reforma, CN cambio de nombre, CT cambio de tensión. */
  work: "Texto17",
  installationUse: "Texto18",
  surface: "Texto20",
  /** Acometida: tipo (aérea, subterránea, interior). */
  serviceType: "Texto22",
  cgpType: "Texto25",
  cgpBaseA: "Texto26",
  cgpFuseA: "Texto27",
  lgaSection: "Texto28",
  lgaMaterial: "Texto29",
  diSection: "Texto30",
  diMaterial: "Texto31",
  meterSwitchA: "Texto32",
  diCount: "Texto34",
  /** Nota (6): en cuarto de centralización, en interior, en fachada. */
  meterPlace: "Texto37",
  mainBreakerA: "Texto38",
  rcdRatedA: "Texto39",
  rcdSensitivityMa: "Texto40",
  earthRods: "Texto41",
  earthPlates: "Texto42",
  earthMesh: "Texto43",
  bondSection: "Texto46",
  protectiveSection: "Texto47",
  byInstaller: "Casilla de verificación69",
  installerName: "Texto35",
  installerNumber: "Texto49",
  installerAddress: "Texto50",
  installerTown: "Texto52",
  installerPhone: "Texto53",
  installerEmail: "Texto56",
  byDesigner: "Casilla de verificación70",
  designerName: "Texto57",
  designerNumber: "Texto58",
  designerCollege: "Texto66",
  signerName: "Texto70",
  signPlace: "Texto71",
  signDay: "Texto72",
  signMonth: "Texto73",
  signYear: "Texto74",
} as const satisfies Record<string, FieldName>;

/** Página 2: previsión de cargas. Filas de cada bloque: [tipo o instalación, ...columnas]. */
const P2 = {
  basicDwelling: { type: "Texto79", power: "Texto80", count: "Texto81" },
  highDwelling: { type: "Texto91", power: "Texto92", count: "Texto93" },
  dwellingAverage: "Texto130",
  dwellingSimultaneity: "Texto131",
  dwellingTotal: "Texto132",
  dwellingsA: "Texto112",
  servicesOther: "Texto118",
  servicesTotal: "Texto119",
  servicesB: "Texto120",
  garageNatural: { x: "Texto121", y: "Texto122", z: "Texto123", total: "Texto124" },
  garageForced: { x: "Texto125", y: "Texto126", z: "Texto127", total: "Texto128" },
  garageC: "Texto129",
  shop: { type: "Texto136", count: "Texto137", x: "Texto138", y: "Texto139", z: "Texto140", total: "Texto141" },
  office: { type: "Texto154", count: "Texto155", x: "Texto156", y: "Texto157", z: "Texto158", total: "Texto159" },
  industry: { type: "Texto172", count: "Texto173", x: "Texto174", y: "Texto175", z: "Texto176", total: "Texto177" },
  premisesD: "Texto190",
  other: { name: "Texto191", total: "Texto195" },
  otherE: "Texto211",
  totalLga: "Texto212",
} as const;

/** Página 3: resumen de datos técnicos (solo la primera fila de cada tabla). */
const P3 = {
  lga: { power: "Texto234", admissible: "Texto235", phases: "Texto236", section: "Texto237", material: "Texto238", insulation: "Texto239", length: "Texto240", dropV: "Texto241", protection: "Texto242" },
  supplies: { singlePhase: "Texto252", threeUpTo15: "Texto253", threeUpTo43: "Texto254", threeAbove: "Texto255" },
  metersCount: "Texto257",
  meterSwitch: { phases: "Texto265", ratedA: "Texto266" },
  place: { modular: "Texto268", panel: "Texto269", indoorModule: "Texto270", facadeCpm: "Texto271", other: "Texto272" },
  di: { type: "Texto273", count: "Texto274", power: "Texto275", admissible: "Texto276", phases: "Texto277", section: "Texto278", material: "Texto279", insulation: "Texto280", dropV: "Texto281", fuse: "Texto282" },
  devices: { type: "Texto313", phases: "Texto314", section: "Texto315", breakerPoles: "Texto318", breakerA: "Texto319", breakingKa: "Texto320", rcdPoles: "Texto321", rcdA: "Texto322", rcdMa: "Texto323" },
} as const;

/** Página 6: memoria descriptiva (23 renglones) y documentación que se adjunta. */
const P6_LINES = Array.from({ length: 23 }, (_, index) => `Texto${1590 + index}`);
const P6 = {
  unifilar: "Casilla de verificación1613",
  plans: "Casilla de verificación1614",
  layout: "Casilla de verificación1615",
  others: "Casilla de verificación1616",
  othersText: "Texto1617",
} as const;

/** Casilla «Tipo vivienda» de cada bloque de la página 5, en el orden de los bloques. */
const P5_DWELLING_TYPE = { basic: "Texto898", high: "Texto1109" } as const;

// ---------------------------------------------------------------------------
// Tablas de las páginas 4 y 5: filas por altura y columnas por orden
// ---------------------------------------------------------------------------

export interface TableRow {
  /** Casilla de la columna de la izquierda (denominación o circuito), si la fila la tiene. */
  label: string | null;
  /** Casillas de datos, de izquierda a derecha. */
  cells: string[];
}

/**
 * Agrupa en filas las casillas de una página que están a la derecha de `minX`:
 * las que tienen el centro a la misma altura forman una fila. Las `columns`
 * de la derecha son los datos; si queda una más a la izquierda, es la etiqueta.
 */
export function tableRows(page: number, minX: number, columns: number): TableRow[] {
  const fields = Object.entries(FIELDS)
    .filter(([, field]) => field.page === page && field.kind === "text" && field.x >= minX)
    .map(([name, field]) => ({ name, x: field.x, cy: field.y + field.h / 2 }))
    .sort((a, b) => a.cy - b.cy);
  const rows: Array<{ cy: number; fields: Array<{ name: string; x: number }> }> = [];
  for (const field of fields) {
    const last = rows[rows.length - 1];
    if (last && Math.abs(last.cy - field.cy) < 4) last.fields.push(field);
    else rows.push({ cy: field.cy, fields: [field] });
  }
  return rows.map((row) => {
    const ordered = row.fields.sort((a, b) => a.x - b.x).map((field) => field.name);
    const cells = ordered.slice(-columns);
    const label = ordered.length > columns ? ordered[ordered.length - columns - 1] : null;
    return { label, cells };
  });
}

/** Página 4: 31 filas y 17 columnas. */
export const P4_LAYOUT = {
  minX: 40,
  columns: 17,
  rows: 31,
  row: { service: 0, lga: 1, basic: 3, high: 9, services: 15, garage: 17, premises: 19, other: 25 },
} as const;

/** Página 5: 54 filas y 12 columnas (la casilla «Tipo vivienda» de cada bloque queda fuera). */
export const P5_LAYOUT = {
  minX: 150,
  columns: 12,
  rows: 54,
  block: {
    basic: { first: 0, size: 5 },
    high: { first: 15, size: 12 },
    services: { first: 39, size: 10 },
    industrial: { first: 49, size: 5 },
  },
} as const;

/** Filas de servicios generales de la página 5, en su orden, con las palabras que las reconocen. */
const SERVICE_ROWS: ReadonlyArray<RegExp> = [
  /ascensor/i,
  /elevador|montacarga|plataforma/i,
  /calor|fr[ií]o|clima|calefac|aerotermia/i,
  /presi[oó]n|bombeo|grupo de agua/i,
  /portal/i,
  /escalera/i,
  /com[uú]n|zonas? comunes|garaje|trastero/i,
  /piscina/i,
  /telecomunicaci|riti|rits|\bict\b/i,
];

// ---------------------------------------------------------------------------
// Textos
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Relleno del impreso
// ---------------------------------------------------------------------------

/** Resultado de rellenar el impreso. */
export interface MtdMadridResult {
  file: DocFile;
  /** Datos que no han cabido enteros en su casilla. */
  overflow: OverflowNote[];
  /** Circuitos que no tienen fila en la tabla de la página 5 y van solo en la hoja de cálculos. */
  circuitsOnlyInAnnex: number;
  /** Nombre en el esquema de esos circuitos. */
  annexCodes: string[];
  /** Filas «Circuito 1...5» de la página 5: qué circuito va en cada una (no tienen casilla para el nombre). */
  industrialRows: string[];
  /** `true` si la memoria descriptiva no cabe en sus 23 renglones. */
  descriptionCut: boolean;
}

/** Rellena el impreso de la Comunidad de Madrid de la memoria técnica de diseño. */
export function buildMtdMadrid(dossier: Dossier, result: DossierResult): MtdMadridResult {
  const pages: PageItem[][] = Array.from({ length: MTD_MADRID_SOURCE.pages }, () => []);
  const overflow: OverflowNote[] = [];

  const put = (name: string, value: string | number | null, options?: FieldTextOptions) => {
    const field = FIELDS[name];
    if (!field) throw new Error(`El impreso no tiene la casilla ${name}`);
    const textValue = typeof value === "number" ? num(value) : (value ?? "");
    if (!textValue.trim()) return;
    // Mismo tamaño de letra en todo el impreso: sus casillas traen tamaños muy distintos
    const drawn = fieldText(field, textValue, { size: 8, ...options });
    pages[field.page - 1].push(...drawn.items);
    if (drawn.truncated) overflow.push({ field: name, text: textValue });
  };
  const cross = (name: string, on: boolean) => {
    if (!on) return;
    const field = FIELDS[name];
    if (!field) throw new Error(`El impreso no tiene la casilla ${name}`);
    pages[field.page - 1].push(...fieldCross(field));
  };

  const { holder, site, supply, link, board, installer, designer } = dossier;
  const supplyType = supply.lineType;
  const dwelling = isDwelling(dossier.kind);
  const centre: FieldTextOptions = { align: "center" };
  const right: FieldTextOptions = { align: "right" };
  const installedKw = result.installedPowerW > 0 ? kw(result.installedPowerW) : "";
  const hasDi = link.di.sectionMm2 !== null;
  const generalRcd = board.mainRcd.present ? board.mainRcd : board.rcds.length === 1 ? board.rcds[0] : null;
  const poles = supplyType === "singlePhase" ? "2" : "4";
  const office = /oficina|despacho/i.test(site.use);

  // ===== Página 1 =====
  // Titular: el impreso separa nombre y apellidos; el expediente los tiene
  // juntos, así que van enteros en «Nombre/Razón social»
  put(P1.holderId, holder.idNumber);
  put(P1.holderName, holder.name);
  put(P1.holderAddress, holder.address);
  put(P1.holderTown, [holder.town, holder.province && holder.province !== holder.town ? `(${holder.province})` : ""].filter(Boolean).join(" "));
  put(P1.holderPostalCode, holder.postalCode);
  put(P1.siteAddress, site.address);
  put(P1.siteTown, site.town);
  put(P1.sitePostalCode, site.postalCode);
  put(P1.siteUse, site.use);

  put(P1.voltage, supplyType === "singlePhase" ? "230" : "3×230/400", right);
  if (dwelling) put(P1.grade, supply.grade === "basic" ? "Básica" : "Elevada", centre);
  put(P1.work, dossier.work === "new" ? "N" : "A", centre);
  put(P1.installationUse, KIND_NAMES[dossier.kind]);
  put(P1.surface, site.surfaceM2, right);

  if (link.cgp.present) {
    put(P1.serviceType, link.cgp.feed === "overhead" ? "Aérea" : link.cgp.feed === "underground" ? "Subterránea" : "", centre);
    put(P1.cgpType, link.cgp.scheme, centre);
    put(P1.cgpBaseA, link.cgp.ratedA, right);
    put(P1.cgpFuseA, link.cgp.fuseA, right);
  }
  if (link.lga.present && link.lga.sectionMm2 !== null) {
    put(P1.lgaSection, num(link.lga.sectionMm2), right);
    put(P1.lgaMaterial, material(link.lga), centre);
  }
  if (hasDi) {
    put(P1.diSection, num(link.di.sectionMm2), right);
    put(P1.diMaterial, material(link.di), centre);
    put(P1.diCount, "1", centre);
  }
  if (link.meters.inScope) {
    const centralised = link.meters.placement === "concentratedRoom" || link.meters.placement === "concentratedCabinet";
    if (centralised) put(P1.meterSwitchA, link.meters.mainSwitchA, right);
    const place =
      link.meters.placement === "concentratedRoom"
        ? "En cuarto de centralización"
        : link.meters.placement === "cpm"
          ? "En fachada (CPM)"
          : link.meters.placement === "other"
            ? link.meters.otherPlace
            : "";
    put(P1.meterPlace, place);
  }
  put(P1.mainBreakerA, board.mainBreakerA, right);
  if (generalRcd) {
    put(P1.rcdRatedA, generalRcd.ratedA, centre);
    put(P1.rcdSensitivityMa, generalRcd.sensitivityMa, centre);
  }

  // Puesta a tierra: se marca el tipo de electrodo (picas, placas o mallas) con
  // su número si se dice; la descripción entera va en la memoria descriptiva
  const electrode = link.earth.electrode.trim();
  const electrodeTypes: Array<{ pattern: RegExp; count: RegExp; field: string }> = [
    { pattern: /pica/i, count: /(\d+)\s*picas?/i, field: P1.earthRods },
    { pattern: /placa/i, count: /(\d+)\s*placas?/i, field: P1.earthPlates },
    { pattern: /malla|anillo/i, count: /(\d+)\s*mallas?/i, field: P1.earthMesh },
  ];
  for (const type of electrodeTypes) {
    if (!type.pattern.test(electrode)) continue;
    put(type.field, type.count.exec(electrode)?.[1] ?? "Sí", centre);
  }
  const bondSection = /(\d+(?:[.,]\d+)?)\s*mm/i.exec(link.earth.bondConductor);
  put(P1.bondSection, bondSection ? bondSection[1].replace(".", ",") : link.earth.bondConductor, right);
  if (hasDi && link.di.sectionMm2 !== null) put(P1.protectiveSection, formatCompact(protectiveConductorSection(link.di.sectionMm2)), right);

  // Quién firma la memoria. Desde 2010 el carné individual ya no existe: en
  // «Nº de certificado de instalador» va el número de la empresa habilitada.
  if (designer.signs) {
    cross(P1.byDesigner, true);
    put(P1.designerName, designer.name);
    put(P1.designerNumber, designer.collegiateNumber, centre);
    put(P1.designerCollege, designer.college);
  } else {
    cross(P1.byInstaller, true);
    put(P1.installerName, installer.installerName);
    put(P1.installerNumber, installer.registration, centre);
    put(P1.installerAddress, installer.address);
    put(P1.installerTown, installer.town);
    put(P1.installerPhone, installer.phone, centre);
    put(P1.installerEmail, installer.email);
  }
  const [year, month, day] = dossier.signature.date.split("-");
  put(P1.signerName, designer.signs ? designer.name : installer.installerName, centre);
  put(P1.signPlace, dossier.signature.place, centre);
  put(P1.signDay, day ? String(Number(day)) : "", centre);
  put(P1.signMonth, MONTHS[Number(month) - 1] ?? "", centre);
  put(P1.signYear, year ?? "", centre);

  // ===== Página 2 · Previsión de cargas (ITC-BT-10) =====
  // Un solo suministro: su potencia prevista va en la fila que le toca y en el total
  if (installedKw) {
    // Locales y garajes: la superficie y la potencia prevista del expediente.
    // X (W/m²) y Z (otros sistemas) se dejan en blanco: el expediente no dice
    // cómo se reparte la potencia y no se inventa el reparto.
    const surface = site.surfaceM2 !== null && site.surfaceM2 > 0 ? site.surfaceM2 : null;
    if (dwelling) {
      const row = supply.grade === "basic" ? P2.basicDwelling : P2.highDwelling;
      put(row.type, "A", centre);
      put(row.power, installedKw, right);
      put(row.count, "1", centre);
      put(P2.dwellingAverage, installedKw, right);
      put(P2.dwellingSimultaneity, "1", centre);
      put(P2.dwellingTotal, installedKw, right);
      put(P2.dwellingsA, installedKw, right);
    } else if (dossier.kind === "commonServices") {
      put(P2.servicesOther, installedKw, right);
      put(P2.servicesTotal, installedKw, right);
      put(P2.servicesB, installedKw, right);
    } else if (dossier.kind === "garageNatural" || dossier.kind === "garageForced") {
      const row = dossier.kind === "garageNatural" ? P2.garageNatural : P2.garageForced;
      put(row.y, surface, right);
      put(row.total, installedKw, right);
      put(P2.garageC, installedKw, right);
    } else if (dossier.kind === "premises" || dossier.kind === "publicPremises" || dossier.kind === "industry") {
      const row = dossier.kind === "industry" ? P2.industry : office ? P2.office : P2.shop;
      put(row.type, "A", centre);
      put(row.count, "1", centre);
      put(row.y, surface, right);
      put(row.total, installedKw, right);
      put(P2.premisesD, installedKw, right);
    } else {
      put(P2.other.name, site.use || KIND_NAMES[dossier.kind]);
      put(P2.other.total, installedKw, right);
      put(P2.otherE, installedKw, right);
    }
    put(P2.totalLga, `${installedKw} kW`, right);
  }

  // ===== Página 3 · Resumen de datos técnicos =====
  if (link.lga.present && result.lga && link.lga.sectionMm2 !== null) {
    put(P3.lga.power, kw(link.lga.powerW), right);
    put(P3.lga.admissible, kw2(admissiblePowerW(link.lga, result.lga)), right);
    put(P3.lga.phases, phases(link.lga.lineType), right);
    put(P3.lga.section, num(link.lga.sectionMm2), centre);
    put(P3.lga.material, material(link.lga), centre);
    put(P3.lga.insulation, insulationText(link.lga), centre);
    put(P3.lga.length, link.lga.lengthM, right);
    put(P3.lga.dropV, num(result.lga.dropV, 2), right);
    put(P3.lga.protection, link.lga.protectionA, right);
  }

  // Punto de medida: número de suministros según tensión y potencia
  const supplyRow =
    supplyType === "singlePhase"
      ? P3.supplies.singlePhase
      : result.installedPowerW < 15_000
        ? P3.supplies.threeUpTo15
        : result.installedPowerW <= 43_600
          ? P3.supplies.threeUpTo43
          : P3.supplies.threeAbove;
  put(supplyRow, "1", centre);
  if (link.meters.inScope) {
    const centralised = link.meters.placement === "concentratedRoom" || link.meters.placement === "concentratedCabinet";
    if (centralised) {
      put(P3.metersCount, link.meters.totalMeters, centre);
      if (link.meters.mainSwitchA !== null) {
        put(P3.meterSwitch.phases, "4", right);
        put(P3.meterSwitch.ratedA, link.meters.mainSwitchA, right);
      }
    }
    if (link.meters.placement === "individual") put(P3.place.indoorModule, "X", centre);
    if (link.meters.placement === "cpm") put(P3.place.facadeCpm, "X", centre);
    if (link.meters.placement === "other") put(P3.place.other, "X", centre);
  }

  const diType = dwelling
    ? "Vivienda"
    : dossier.kind === "premises" || dossier.kind === "publicPremises"
      ? office
        ? "Oficina"
        : "Local"
      : dossier.kind === "industry"
        ? "Industria"
        : dossier.kind === "commonServices"
          ? "S. generales"
          : dossier.kind === "garageNatural" || dossier.kind === "garageForced"
            ? "Garaje"
            : "Otros";
  if (hasDi) {
    put(P3.di.type, diType);
    put(P3.di.count, "1", centre);
    put(P3.di.power, kw(result.diPowerW), right);
    put(P3.di.admissible, kw2(result.maxAdmissiblePowerW), right);
    put(P3.di.phases, phases(supplyType), right);
    put(P3.di.section, num(link.di.sectionMm2), centre);
    put(P3.di.material, material(link.di), centre);
    put(P3.di.insulation, insulationText(link.di), centre);
    put(P3.di.dropV, num(result.di.dropV, 2), right);
    put(P3.di.fuse, link.di.protectionA, right);

    put(P3.devices.type, diType);
    put(P3.devices.phases, phases(supplyType), right);
    put(P3.devices.section, num(link.di.sectionMm2), centre);
  }
  if (board.mainBreakerA !== null) {
    put(P3.devices.breakerPoles, poles, right);
    put(P3.devices.breakerA, board.mainBreakerA, right);
    put(P3.devices.breakingKa, board.mainBreakingKa, right);
  }
  if (generalRcd) {
    put(P3.devices.rcdPoles, poles, right);
    put(P3.devices.rcdA, generalRcd.ratedA, right);
    put(P3.devices.rcdMa, generalRcd.sensitivityMa, right);
  }

  // ===== Página 4 · Instalaciones de enlace (tabla apaisada) =====
  const p4 = tableRows(4, P4_LAYOUT.minX, P4_LAYOUT.columns);
  const linkRow = (row: TableRow, line: LinkLine, lineType: LineType, lineResult: LineResult, extra: { power: number | null; admissible: number | null; installed: string; breakerA?: number | null; rcdA?: number | null }) => {
    const [power, voltage, current, conductors, mat, ratedKv, method, , conduit, tubes, length, dropV, admissible, installed, fuse, breaker, rcd] = row.cells;
    put(power, kw(extra.power), centre);
    put(voltage, num(lineResult.voltageV), centre);
    put(current, num(lineResult.designCurrentA, 1), centre);
    put(conductors, conductorsText(line, lineType), centre);
    put(mat, material(line), centre);
    put(ratedKv, cableRatedKv(line.cable), centre);
    put(method, bt20Code(line), centre);
    put(conduit, line.conduitMm, centre);
    put(tubes, line.conduitMm !== null ? "1" : "", centre);
    put(length, line.lengthM, centre);
    put(dropV, num(lineResult.dropV, 2), centre);
    put(admissible, kw2(extra.admissible), centre);
    put(installed, extra.installed, centre);
    put(fuse, line.protectionA, centre);
    put(breaker, extra.breakerA ?? null, centre);
    put(rcd, extra.rcdA ?? null, centre);
  };
  if (link.lga.present && result.lga && link.lga.sectionMm2 !== null) {
    linkRow(p4[P4_LAYOUT.row.lga], link.lga, link.lga.lineType, result.lga, { power: link.lga.powerW, admissible: admissiblePowerW(link.lga, result.lga), installed: "" });
  }
  if (hasDi) {
    const rowIndex = dwelling
      ? supply.grade === "basic"
        ? P4_LAYOUT.row.basic
        : P4_LAYOUT.row.high
      : dossier.kind === "commonServices"
        ? P4_LAYOUT.row.services
        : dossier.kind === "garageNatural" || dossier.kind === "garageForced"
          ? P4_LAYOUT.row.garage
          : dossier.kind === "premises" || dossier.kind === "publicPremises" || dossier.kind === "industry"
            ? P4_LAYOUT.row.premises
            : P4_LAYOUT.row.other;
    const row = p4[rowIndex];
    if (row.label) put(row.label, rowIndex === P4_LAYOUT.row.other ? site.use || KIND_NAMES[dossier.kind] : "A", centre);
    linkRow(row, link.di, supplyType, result.di, {
      power: result.diPowerW,
      admissible: result.maxAdmissiblePowerW,
      installed: installedKw,
      breakerA: board.mainBreakerA,
      rcdA: generalRcd?.ratedA ?? null,
    });
  }

  // ===== Página 5 · Circuitos interiores =====
  const p5 = tableRows(5, P5_LAYOUT.minX, P5_LAYOUT.columns);
  const circuitRow = (row: TableRow, entry: CircuitResult) => {
    const { circuit, line } = entry;
    const [power, voltage, current, conductors, mat, ratedKv, , length, dropV, admissible, installed, protection] = row.cells;
    put(power, kw(circuit.powerW), centre);
    put(voltage, num(line.voltageV), centre);
    put(current, num(line.designCurrentA, 1), centre);
    put(conductors, conductorsText(circuit, circuit.lineType), centre);
    put(mat, material(circuit), centre);
    put(ratedKv, cableRatedKv(circuit.cable), centre);
    put(length, circuit.lengthM, centre);
    put(dropV, num(line.dropV, 2), centre);
    put(admissible, kw2(admissiblePowerW(circuit, line)), centre);
    put(installed, kw(circuit.powerW), centre);
    put(protection, circuit.protectionA, centre);
  };
  const circuits = result.circuits;
  const placedIds = new Set<string>();
  let industrialRows: string[] = [];
  if (dwelling) {
    // Cada circuito en la fila de su número (C1...C5 en básica, C1...C12 en
    // elevada): primero por su nombre en el esquema y, si no, por el circuito
    // de la ITC-BT-25 al que equivale
    const block = supply.grade === "basic" ? P5_LAYOUT.block.basic : P5_LAYOUT.block.high;
    put(supply.grade === "basic" ? P5_DWELLING_TYPE.basic : P5_DWELLING_TYPE.high, "A", centre);
    const taken = new Map<number, CircuitResult>();
    const number = (code: string | null) => {
      const match = code ? /^C\s*(\d+)$/i.exec(code.trim()) : null;
      return match ? Number(match[1]) : null;
    };
    for (const pick of [(circuit: Circuit) => number(circuit.code), (circuit: Circuit) => number(circuit.dwellingCode)]) {
      for (const entry of circuits) {
        if ([...taken.values()].includes(entry)) continue;
        const n = pick(entry.circuit);
        if (n !== null && n >= 1 && n <= block.size && !taken.has(n)) taken.set(n, entry);
      }
    }
    for (const [n, entry] of taken) {
      circuitRow(p5[block.first + n - 1], entry);
      placedIds.add(entry.circuit.id);
    }
  } else if (dossier.kind === "commonServices") {
    // Servicios generales: cada circuito en la fila que dice su nombre; los demás, en «Otros» (uno)
    const block = P5_LAYOUT.block.services;
    const used = new Set<number>();
    const rest: CircuitResult[] = [];
    for (const entry of circuits) {
      const index = SERVICE_ROWS.findIndex((pattern, position) => !used.has(position) && pattern.test(entry.circuit.name));
      if (index >= 0) {
        used.add(index);
        circuitRow(p5[block.first + index], entry);
        placedIds.add(entry.circuit.id);
      } else {
        rest.push(entry);
      }
    }
    if (rest.length > 0) {
      circuitRow(p5[block.first + block.size - 1], rest[0]);
      placedIds.add(rest[0].circuit.id);
    }
  } else {
    // El resto de instalaciones usan las cinco filas «Circuito 1...5»
    const block = P5_LAYOUT.block.industrial;
    const shown = circuits.slice(0, block.size);
    shown.forEach((entry, index) => {
      circuitRow(p5[block.first + index], entry);
      placedIds.add(entry.circuit.id);
    });
    industrialRows = shown.map((entry) => entry.circuit.code.trim() || entry.circuit.name.trim());
  }
  const annexCodes = circuits.filter((entry) => !placedIds.has(entry.circuit.id)).map((entry) => entry.circuit.code.trim() || entry.circuit.name.trim());
  const circuitsOnlyInAnnex = annexCodes.length;

  // ===== Página 6 · Memoria descriptiva y documentación =====
  const firstLine = FIELDS[P6_LINES[0]];
  const size = 8;
  const lines = descriptiveText(dossier, result).flatMap((sentence) => wrapText(sanitizeText(sentence), firstLine.w - 6, size));
  const descriptionCut = lines.length > P6_LINES.length;
  const shown = descriptionCut ? [...lines.slice(0, P6_LINES.length - 1), "(Sigue en la hoja de cálculos y en el esquema unifilar adjuntos.)"] : lines;
  shown.forEach((line, index) => {
    const field = FIELDS[P6_LINES[index]];
    pages[5].push(text(field.x + 3, field.y + field.h - 3, line, size, { color: INK }));
  });
  cross(P6.unifilar, true);
  cross(P6.others, true);
  put(P6.othersText, "Cálculos justificativos");

  const docPages: DocPage[] = pages.map((items, index) => {
    const landscape = (MTD_MADRID_SOURCE.landscapePages as readonly number[]).includes(index + 1);
    const { width, height } = MTD_MADRID_SOURCE.pageSize;
    return {
      label: `Memoria técnica de diseño, página ${index + 1} de ${pages.length}`,
      width: landscape ? height : width,
      height: landscape ? width : height,
      template: { pdf: MTD_MADRID_FILES.pdf, pageIndex: index, image: MTD_MADRID_FILES.image(index + 1) },
      items,
    };
  });

  return {
    file: { title: "Memoria técnica de diseño (Comunidad de Madrid)", fileName: "memoria-tecnica-de-diseno", pages: docPages },
    overflow,
    circuitsOnlyInAnnex,
    annexCodes,
    industrialRows,
    descriptionCut,
  };
}
