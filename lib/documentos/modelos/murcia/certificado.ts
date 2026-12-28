// Certificado de instalación eléctrica de baja tensión de la Región de Murcia
// (modelo de septiembre de 2020 del procedimiento 0019): escribe los datos del
// expediente sobre el modelo de la CARM (ver origen.ts), cada uno en su
// renglón de puntos o en su casilla.
//
// El modelo tiene dos hojas: 1) instalador y empresa, instalación (memoria o
// proyecto, grupo, titular y emplazamiento), lo que certifica, CUPS,
// tensión, potencia, resistencias de tierra y de aislamiento, lugar y fecha;
// 2) relación de viviendas, oficinas y locales, y equipos de generación y de
// almacenamiento. Firma y sello van a mano.

import { isDwelling, type DossierResult } from "../../calculo";
import { fieldCross, fieldText, INK, text, type DocFile, type FieldTextOptions, type FormField, type OverflowNote, type PageItem } from "../../pagina";
import type { DocumentationResult } from "../../requisitos";
import type { Dossier } from "../../tipos";
import { kw, num, splitAddress } from "../comunes";
import { KIND_NAMES } from "../hojas";
import { CERT_MURCIA_FILES, CERT_MURCIA_SOURCE } from "./origen";

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

type Rect = readonly [number, number, number, number];
const box = (page: number, [x, y, w, h]: Rect, size = 8): FormField => ({ page, x, y, w, h, kind: "text", size });
/** Renglón de puntos: la palabra de puntos del PDF, un poco más alta para que la letra apoye en ellos. */
const dots = (x: number, y: number, w: number, size = 8): FormField => box(1, [x, y - 1, w, 11], size);
const check = (x: number, y: number, side = 9): FormField => ({ page: 1, x, y, w: side, h: side, kind: "check" });
/** Celda de la relación de viviendas y locales (hoja 2). */
const cell = (x0: number, x1: number, y: number): FormField => box(2, [x0 + 1, y + 0.6, x1 - x0 - 2, 10], 7.5);

/** x de las 20 rayitas del CUPS. */
const CUPS_X = [202.6, 211.0, 224.8, 233.2, 241.5, 249.8, 263.7, 272.0, 280.4, 288.7, 302.6, 310.9, 319.2, 327.6, 341.4, 349.8, 358.1, 366.4, 380.3, 388.6] as const;

/**
 * Casillas medidas en el PDF que sale de LibreOffice (el .doc no es un
 * formulario): los renglones de puntos, los cuadraditos y las celdas. Puntos
 * desde la esquina superior izquierda de la hoja.
 */
export const CERT_MURCIA_CELLS = {
  // Instalador habilitado y empresa instaladora
  installerName: dots(124.1, 106.6, 268.7),
  installerCategory: dots(210.7, 118.1, 60.9, 7.5),
  company: dots(201.9, 141.1, 235.4),
  companyId: dots(85.2, 152.6, 73.9),
  companyCategory: dots(256.8, 152.6, 55.4, 7.5),
  companyRegistration: dots(135.2, 164.1, 119.1),
  // Responsable de la ejecución relativa a un proyecto o a una memoria
  byProject: check(507.1, 186.8),
  byMtd: check(136.9, 198.3),
  denomination: dots(229.0, 210.1, 277.0),
  group: dots(238.9, 244.6, 24.9, 7.5),
  type: dots(174.0, 256.1, 334.8),
  holderName: dots(139.6, 279.1, 246.5),
  holderId: dots(418.8, 279.1, 88.6),
  siteAddress: dots(234.0, 290.6, 275.3),
  siteLocality: dots(133.5, 302.1, 124.7),
  siteMunicipality: dots(308.7, 302.1, 92.8),
  sitePostalCode: dots(470.9, 302.1, 38.3),
  // Certifica: proyecto o memoria, fecha, quién la redactó y en calidad de qué
  certProject: check(500.0, 352.4),
  certMtd: check(137.7, 363.9),
  documentDate: dots(393.6, 364.2, 96.9),
  author: dots(114.3, 375.7, 394.8),
  authorTechnician: check(153.0, 386.9),
  authorInstaller: check(311.4, 386.9),
  authorCategory: dots(133.5, 398.7, 77.6, 7.5),
  // Características básicas
  activity: dots(210.9, 559.7, 269.7),
  singlePhase: check(233.1, 570.9, 7.9),
  threePhase: check(325.4, 570.9, 7.9),
  newCheck: check(106.7, 581.3),
  newKw: dots(388.2, 581.5, 92),
  extensionCheck: check(106.7, 592.8),
  extensionKw: dots(422.1, 593.0, 58),
  earthOhm: dots(205.4, 627.5, 276),
  insulation: dots(230.9, 639.0, 251),
  // En ..., a ... de ... de 20..
  place: dots(100.1, 708.0, 138.5),
  day: dots(249.7, 708.0, 41.6),
  month: dots(308.0, 708.0, 88.6),
  year: dots(424.4, 708.0, 16.5),
  // Hoja 2 · Relación de viviendas, oficinas y locales: primera fila
  unitCups: cell(76.1, 191.3, 170.6),
  unitId: cell(191.3, 256.1, 170.6),
  unitGrade: cell(256.1, 327.8, 170.6),
  unitKw: cell(327.8, 400.1, 170.6),
  unitVoltage: cell(463.1, 517.1, 170.6),
} as const;

export interface CertificateMurciaResult {
  file: DocFile;
  overflow: OverflowNote[];
}

/** Rellena el certificado de instalación de la Región de Murcia. */
export function buildCertificateMurcia(dossier: Dossier, result: DossierResult, documentation: DocumentationResult): CertificateMurciaResult {
  const pages: PageItem[][] = Array.from({ length: CERT_MURCIA_SOURCE.pages }, () => []);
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
  const right: FieldTextOptions = { align: "right" };
  const C = CERT_MURCIA_CELLS;
  const { holder, site, supply, installer, designer, verification } = dossier;
  const powerW = supply.plannedPowerW ?? (result.installedPowerW > 0 ? result.installedPowerW : null);
  const category = installer.category === "IBTE" ? "Especialista" : "Básica";
  const use = site.use.trim() || KIND_NAMES[dossier.kind];
  const project = documentation.document === "project";

  // Instalador habilitado y empresa instaladora
  put(C.installerName, "Instalador habilitado", installer.installerName);
  put(C.installerCategory, "Categoría del instalador", category, centre);
  put(C.company, "Empresa instaladora", installer.company);
  put(C.companyId, "NIF de la empresa", installer.companyId, centre);
  put(C.companyCategory, "Categoría de la empresa", category, centre);
  put(C.companyRegistration, "N.º de inscripción de la empresa", installer.registration, centre);

  // Instalación: proyecto o memoria, denominación, grupo y tipo, titular y emplazamiento
  cross(project ? C.byProject : C.byMtd, true);
  put(C.denomination, "Denominación de la instalación", use);
  const groups = [...new Set(documentation.findings.map((finding) => finding.group))];
  put(C.group, "Grupo de la ITC-BT-04", groups.join(", "), centre);
  put(C.type, "Tipo de instalación", KIND_NAMES[dossier.kind]);
  put(C.holderName, "Titular final", holder.name);
  put(C.holderId, "NIF del titular", holder.idNumber, centre);
  put(C.siteAddress, "Emplazamiento", site.address);
  put(C.siteLocality, "Localidad", site.town);
  put(C.siteMunicipality, "Municipio", site.town);
  put(C.sitePostalCode, "Código postal", site.postalCode, centre);

  // Certifica: hecha conforme a la memoria (o al proyecto), con su fecha y su autor
  const [year, month, day] = dossier.signature.date.split("-");
  const longDate = year && month && day ? `${Number(day)} de ${MONTHS[Number(month) - 1] ?? ""} de ${year}` : "";
  cross(project ? C.certProject : C.certMtd, true);
  // Un proyecto lo redacta un técnico titulado, con su propia fecha (ITC-BT-04, apdo. 2.1): si no se conoce, en blanco
  if (!project) put(C.documentDate, "Fecha de la memoria", longDate, centre);
  if (designer.signs) {
    put(C.author, "Redactada por", designer.name);
    cross(C.authorTechnician, true);
  } else if (!project) {
    put(C.author, "Redactada por", installer.installerName);
    cross(C.authorInstaller, true);
    put(C.authorCategory, "Categoría del autor", category, centre);
  }

  // CUPS: un carácter en cada rayita
  const cups = supply.cups.replace(/\s+/g, "").toUpperCase();
  [...cups.slice(0, CUPS_X.length)].forEach((char, index) => {
    pages[0].push(text(CUPS_X[index] + 2.8, 556, char, 8.5, { color: INK, align: "center" }));
  });
  if (cups.length > CUPS_X.length) overflow.push({ field: "CUPS", text: supply.cups });

  // Características básicas
  put(C.activity, "Tipo de local o actividad", use);
  cross(supply.lineType === "singlePhase" ? C.singlePhase : C.threePhase, true);
  const powerKw = kw(powerW);
  if (dossier.work === "new") {
    cross(C.newCheck, true);
    put(C.newKw, "Potencia instalada o prevista", powerKw, right);
  } else {
    cross(C.extensionCheck, true);
    put(C.extensionKw, "Potencia instalada o prevista", powerKw, right);
  }
  put(C.earthOhm, "Resistencia de tierra", verification.earthResistanceOhm, right);
  // «Ω» va impreso: la resistencia de aislamiento se escribe en megaohmios
  put(C.insulation, "Resistencia de aislamiento", verification.insulationMohm !== null ? `${num(verification.insulationMohm)} M` : "", right);

  // En ..., a ... de ... de 20..
  put(C.place, "Lugar", dossier.signature.place, centre);
  put(C.day, "Día", day ? String(Number(day)) : "", centre);
  put(C.month, "Mes", MONTHS[Number(month) - 1] ?? "", centre);
  put(C.year, "Año", year ? year.slice(2) : "", { align: "left" });

  // Hoja 2 · Relación de viviendas, oficinas y locales: la de este certificado
  if (isDwelling(dossier.kind) || dossier.kind === "premises" || dossier.kind === "publicPremises") {
    const parts = splitAddress(site.address);
    put(C.unitCups, "CUPS de la vivienda o local", cups, { align: "center", size: 6.5 });
    put(C.unitId, "Identificación del local o vivienda", [parts.floor, parts.door].filter(Boolean).join(" ") || use, centre);
    if (isDwelling(dossier.kind)) put(C.unitGrade, "Grado de electrificación", supply.grade === "basic" ? "B" : "E", centre);
    put(C.unitKw, "Potencia eléctrica", powerKw, centre);
    put(C.unitVoltage, "Tensión", supply.lineType === "singlePhase" ? "230" : "230/400", centre);
  }

  const { width, height } = CERT_MURCIA_SOURCE.pageSize;
  return {
    file: {
      title: "Certificado de instalación (Región de Murcia)",
      fileName: "certificado-de-instalacion",
      pages: pages.map((items, index) => ({
        label: `Certificado de instalación, hoja ${index + 1} de ${pages.length}`,
        width,
        height,
        template: { pdf: CERT_MURCIA_FILES.pdf, pageIndex: index, image: CERT_MURCIA_FILES.image(index + 1) },
        items,
      })),
    },
    overflow,
  };
}

