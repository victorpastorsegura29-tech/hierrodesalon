// Certificado de instalación de Navarra (Fc7.09.009.BT): escribe los datos del
// expediente sobre el modelo del Gobierno de Navarra (ver origen.ts), cada uno
// dentro de su casilla.
//
// El modelo es una hoja de Excel de 2 hojas al imprimir: 1) emplazamiento,
// enganche, instalación, línea de distribución o acometida, CGP y LGA,
// derivación individual, alumbrado exterior, inspección inicial, empresa
// instaladora, instalador habilitado y firma; 2) instalaciones generadoras,
// autoconsumo, puntos de recarga y observaciones. Muchas casillas son
// desplegables: se escribe uno de sus valores (hoja oculta «Datos») o se dejan
// en blanco si no se puede saber con seguridad.

import { formatCompact } from "@/lib/formato";
import { isDwelling, type DossierResult } from "../../calculo";
import { fieldCross, fieldText, type DocFile, type FieldTextOptions, type FormField, type OverflowNote, type PageItem } from "../../pagina";
import type { DocumentationResult } from "../../requisitos";
import type { Dossier, InstallationKind } from "../../tipos";
import { kw2, num } from "../comunes";
import { splitPersonName } from "./mtd";
import { CERT_NAVARRA_FILES, CERT_NAVARRA_SOURCE } from "./origen";

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

type Rect = readonly [number, number, number, number];
const box = (page: number, [x, y, w, h]: Rect): FormField => ({ page, x, y, w, h, kind: "text", size: 7.5 });
/** Celda de valor entre dos rayas verticales, en una fila de 12,1 puntos. */
const cell = (page: number, x0: number, x1: number, y: number, h = 12.1): FormField => box(page, [x0 + 1.5, y + 1.6, x1 - x0 - 3, h - 2]);
/** Cuadradito de marcar del impreso (6,2 puntos de lado por dentro). */
const check = (page: number, x: number, y: number): FormField => ({ page, x, y, w: 6.2, h: 6.2, kind: "check" });

/**
 * Casillas medidas en las rayas del PDF que sale de LibreOffice (el .xlsm no
 * es un formulario PDF). Puntos desde la esquina superior izquierda de la hoja.
 */
export const CERT_NAVARRA_CELLS = {
  // Emplazamiento de la instalación
  address: cell(1, 82.5, 261.6, 100.9),
  town: cell(1, 82.5, 194.6, 113.0),
  postalCode: cell(1, 221.1, 261.6, 113.0),
  cadastralRef: cell(1, 94.3, 261.6, 125.1),
  // Enganche e instalación (desplegables)
  connection: cell(1, 116.0, 267.2, 147.4),
  work: cell(1, 94.3, 172.9, 182.4),
  buildingClass: cell(1, 261.6, 367.6, 182.4),
  cups: cell(1, 400.2, 536.5, 182.4),
  classification: cell(1, 126.4, 172.9, 194.5),
  /** Grupo de la tabla I: a la izquierda, que en el centro de la celda va impreso «Según grupo Tabla I». */
  group: cell(1, 261.6, 293, 194.5),
  use: cell(1, 57.6, 281.3, 206.6),
  system: cell(1, 116.0, 281.3, 218.7),
  earthing: cell(1, 379.9, 421.3, 218.7),
  voltage: cell(1, 484.1, 536.5, 218.7),
  supplyType: cell(1, 116.0, 230.0, 230.8),
  // Caja general de protección y línea general de alimentación (hasta las unidades impresas)
  cgpA: cell(1, 54.3, 82, 327.5),
  lgaLength: cell(1, 221.1, 264, 327.5),
  lgaSection: cell(1, 317.2, 345.5, 327.5),
  // Derivación individual y receptora
  diLength: cell(1, 116.0, 147.5, 363.8),
  diSection: cell(1, 340.3, 410, 363.8),
  mainBreakerA: cell(1, 116.0, 178.6, 375.9),
  maxPowerKw: cell(1, 230.1, 284, 375.9),
  grade: cell(1, 116.0, 178.6, 388.0),
  circuits: cell(1, 284.2, 536.5, 388.0),
  // Alumbrado exterior
  outdoorItc: cell(1, 234.3, 536.5, 431.3),
  // Inspección inicial
  inspectionCheck: check(1, 24.5, 473.1),
  inspectionNumber: cell(1, 107.5, 367.6, 479.7),
  // Empresa instaladora
  company: cell(1, 134.8, 536.5, 516.0),
  companyId: cell(1, 134.8, 261.6, 528.1),
  companyRegistration: cell(1, 301.2, 536.5, 528.1),
  // Instalador habilitado
  installerFirstName: cell(1, 68.9, 155.5, 564.3, 12.2),
  installerSurnames: cell(1, 207.9, 441.6, 564.3, 12.2),
  installerId: cell(1, 475.6, 536.5, 564.3, 12.2),
  // «En ... a, ...»
  place: box(1, [50.5, 683, 104, 12]),
  date: box(1, [166.5, 683, 200, 12]),
  // Hoja 2 · Observaciones
  remarks: { ...box(2, [20, 456, 513, 64]), multiline: true },
} as const;

/** «Clase de edificio» del desplegable, solo donde la clase de instalación la dice sin dudas. */
const BUILDING_CLASS: Partial<Record<InstallationKind, string>> = {
  dwelling: "Principalmente viviendas",
  detachedDwelling: "Principalmente viviendas",
  commonServices: "Principalmente viviendas",
  industry: "Industrial",
};

/** «Uso» del desplegable que corresponde a la clase de instalación (si no hay uno claro, en blanco). */
const USES: Partial<Record<InstallationKind, string>> = {
  dwelling: "Vivienda",
  detachedDwelling: "Vivienda",
  premises: "Local comercial",
  publicPremises: "Pública concurrencia",
  commonServices: "Serv. Generales vivienda",
  garageNatural: "Garaje",
  garageForced: "Garaje",
  temporaryWorks: "Suministro de obras",
};

/** Grupos de la tabla I que tienen una sola opción en el desplegable («e-1», «f-1»...); los demás tienen subgrupos. */
const SINGLE_GROUPS = new Set(["a", "e", "f", "g", "h", "i", "k", "l", "m", "n"]);

export interface CertificateNavarraResult {
  file: DocFile;
  overflow: OverflowNote[];
  /** Grupo de la tabla I que se ha escrito, o null si queda en blanco (tiene subgrupos o no hay). */
  group: string | null;
}

/** Rellena el certificado de instalación Fc7.09.009.BT de Navarra. */
export function buildCertificateNavarra(dossier: Dossier, result: DossierResult, documentation: DocumentationResult): CertificateNavarraResult {
  const pages: PageItem[][] = Array.from({ length: CERT_NAVARRA_SOURCE.pages }, () => []);
  const overflow: OverflowNote[] = [];
  const put = (field: FormField, label: string, value: string | number | null, options?: FieldTextOptions) => {
    const textValue = typeof value === "number" ? num(value) : (value ?? "");
    if (!textValue.trim()) return;
    const drawn = fieldText(field, textValue, { size: field.size ?? 7.5, ...options });
    pages[field.page - 1].push(...drawn.items);
    if (drawn.truncated) overflow.push({ field: label, text: textValue });
  };
  const centre: FieldTextOptions = { align: "center" };
  const right: FieldTextOptions = { align: "right" };
  const C = CERT_NAVARRA_CELLS;
  const { site, supply, link, board, installer, verification } = dossier;

  // Emplazamiento
  put(C.address, "Dirección", site.address);
  put(C.town, "Localidad", site.town);
  put(C.postalCode, "Código postal", site.postalCode, centre);
  put(C.cadastralRef, "Referencia catastral", site.cadastralRef);

  // Enganche: normal, o de obras en las provisionales de obra
  put(C.connection, "Tipo de enganche", dossier.kind === "temporaryWorks" ? "Obras" : "Normal");

  // Instalación
  put(C.work, "Tipo de actuación", dossier.work === "new" ? "Nueva" : dossier.work === "extension" ? "Ampliación" : "Modificación");
  put(C.buildingClass, "Clase de edificio", BUILDING_CLASS[dossier.kind] ?? "");
  put(C.cups, "CUPS", supply.cups);
  // Clasificación: M (memoria técnica de diseño); con proyecto o alumbrado exterior hay más variantes y se deja en blanco
  put(C.classification, "Clasificación de la instalación", documentation.document === "mtd" && dossier.kind !== "outdoorLighting" ? "M" : "", centre);
  const letter = documentation.findings[0]?.group ?? null;
  const group = letter && SINGLE_GROUPS.has(letter) ? `${letter}-1` : null;
  put(C.group, "Grupo de la instalación", group ?? "", centre);
  put(C.use, "Uso", USES[dossier.kind] ?? "");
  const singlePhase = supply.lineType === "singlePhase";
  put(C.system, "Tipo de sistema", singlePhase ? "Monofásico" : "Trifásico");
  // Esquema TT: suministro desde la red de la distribuidora (ITC-BT-08)
  put(C.earthing, "Esquema de distribución", "TT", centre);
  put(C.voltage, "Tensión", singlePhase ? "230" : "230/400", centre);
  put(C.supplyType, "Tipo de suministro", "Normal");

  // Caja general de protección y LGA (solo si las ejecuta esta instalación)
  if (link.cgp.present) put(C.cgpA, "Intensidad de la CGP", link.cgp.ratedA, right);
  if (link.lga.present) {
    put(C.lgaLength, "LGA: longitud", link.lga.lengthM, right);
    put(C.lgaSection, "LGA: sección", link.lga.sectionMm2 !== null ? formatCompact(link.lga.sectionMm2) : "", right);
  }

  // Derivación individual y receptora
  put(C.diLength, "Derivación individual: longitud", link.di.lengthM, right);
  put(C.diSection, "Derivación individual: sección", link.di.sectionMm2 !== null ? formatCompact(link.di.sectionMm2) : "", right);
  put(C.mainBreakerA, "IGA", board.mainBreakerA, centre);
  // (1) Potencia máxima prevista conforme al IGA instalado
  put(C.maxPowerKw, "Potencia máxima", kw2(result.maxAdmissiblePowerW), right);
  if (isDwelling(dossier.kind)) put(C.grade, "Grado de electrificación", supply.grade === "basic" ? "Básica" : "Elevada", centre);
  put(C.circuits, "N.º de circuitos", dossier.circuits.length > 0 ? dossier.circuits.length : null);

  // Alumbrado exterior
  if (dossier.kind === "outdoorLighting") put(C.outdoorItc, "Sujetas a la ITC-BT", "09-Alumbrado exterior");

  // Inspección inicial: marcada si la instalación la necesita o ya tiene certificado del organismo de control
  const inspection = documentation.inspection.required || verification.inspectionReference.trim() !== "";
  if (inspection) pages[0].push(...fieldCross(C.inspectionCheck));
  put(C.inspectionNumber, "N.º de certificado de inspección", verification.inspectionReference.trim());

  // Empresa instaladora e instalador habilitado
  put(C.company, "Empresa instaladora", installer.company);
  put(C.companyId, "NIF de la empresa", installer.companyId);
  put(C.companyRegistration, "R.I.I.", installer.registration);
  const person = splitPersonName(installer.installerName);
  put(C.installerFirstName, "Nombre del instalador", person.firstName);
  put(C.installerSurnames, "Apellidos del instalador", person.surnames);
  put(C.installerId, "DNI del instalador", installer.installerId, centre);

  // En ..., a ...
  const [year, month, day] = dossier.signature.date.split("-");
  put(C.place, "Lugar", dossier.signature.place, centre);
  if (year && month && day) put(C.date, "Fecha", `${Number(day)} de ${MONTHS[Number(month) - 1] ?? ""} de ${year}`);

  // Hoja 2 · Observaciones: las medidas de la verificación y las notas
  const remarks: string[] = [];
  if (verification.insulationMohm !== null) remarks.push(`Resistencia de aislamiento medida: ${num(verification.insulationMohm)} MΩ.`);
  if (verification.earthResistanceOhm !== null) remarks.push(`Resistencia de puesta a tierra medida: ${num(verification.earthResistanceOhm)} Ω.`);
  if (verification.notes.trim()) remarks.push(verification.notes.trim());
  put(C.remarks, "Observaciones", remarks.join("\n"), { size: 8 });

  const { width, height } = CERT_NAVARRA_SOURCE.pageSize;
  return {
    file: {
      title: "Certificado de instalación (Navarra)",
      fileName: "certificado-de-instalacion",
      pages: pages.map((items, index) => ({
        label: `Certificado de instalación, hoja ${index + 1} de ${pages.length}`,
        width,
        height,
        template: { pdf: CERT_NAVARRA_FILES.pdf, pageIndex: index, image: CERT_NAVARRA_FILES.image(index + 1) },
        items,
      })),
    },
    overflow,
    group,
  };
}
