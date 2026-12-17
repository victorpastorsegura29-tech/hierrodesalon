// Certificado de instalación eléctrica no industrial en baja tensión de
// Cantabria (Mod. CI-BT, Anexo IV): escribe los datos del expediente sobre el
// modelo del Gobierno de Cantabria (ver origen.ts), cada uno dentro de su
// casilla.
//
// El modelo tiene dos hojas: 1) titular, emplazamiento y uso, objeto del
// certificado, características técnicas, clasificación (memoria o proyecto e
// inspección inicial) y empresa instaladora e instalador; 2) declaración de la
// empresa instaladora, fecha y firma, y la información sobre protección de
// datos. Firma y sellos van a mano.

import { protectiveConductorSection } from "@/lib/calc/seccion-cable";
import { formatCompact } from "@/lib/formato";
import { isDwelling, type DossierResult } from "../../calculo";
import { fieldCross, fieldText, type DocFile, type FieldTextOptions, type FormField, type OverflowNote, type PageItem } from "../../pagina";
import type { DocumentationResult } from "../../requisitos";
import type { Dossier } from "../../tipos";
import { cableRatedKv, electrodeKind } from "../comunes";
import { KIND_NAMES, METER_NAMES } from "../hojas";
import { cantabriaAddress } from "./mtd";
import { CERT_CANTABRIA_FILES, CERT_CANTABRIA_SOURCE } from "./origen";

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

type Rect = readonly [number, number, number, number];
const box = (page: number, [x, y, w, h]: Rect): FormField => ({ page, x, y, w, h, kind: "text" });
/** Casilla que sigue al rótulo dentro de la misma celda: desde `from` (fin del rótulo) hasta `to` (fin de la celda). */
const after = (page: number, from: number, to: number, y: number, h: number): FormField => box(page, [from + 3, y, to - from - 5, h]);
/** Cuadradito de marcar (6,7 puntos de lado). */
const check = (page: number, x: number, y: number): FormField => ({ page, x, y, w: 6.7, h: 6.7, kind: "check" });

const ADDRESS_COLUMNS = [43.1, 92.3, 240.5, 276.2, 311.7, 347.1, 384.3, 446.2, 552.3] as const;
const [streetType, street, number, floor, door, other, postalCode, locality] = ADDRESS_COLUMNS.slice(0, 8).map((x, index) => box(1, [x, 293.6, ADDRESS_COLUMNS[index + 1] - x, 17]));

/**
 * Casillas medidas en las rayas del PDF que sale de LibreOffice (el .docx no
 * es un formulario). Puntos desde la esquina superior izquierda de la hoja.
 */
export const CERT_CANTABRIA_CELLS = {
  // 1.- Titular
  holderId: box(1, [42.5, 220.8, 127.5, 17.2]),
  holderName: box(1, [170, 220.8, 382.8, 17.2]),
  // 2.- Identificación, emplazamiento y uso
  cupsCheck: check(1, 47.8, 270.6),
  cups: after(1, 82.5, 285.3, 265.4, 16.8),
  address: { streetType, street, number, floor, door, other, postalCode, locality },
  municipality: box(1, [43.1, 321.9, 233.1, 17]),
  province: box(1, [276.2, 321.9, 156.2, 17]),
  cadastralRef: box(1, [432.4, 321.9, 119.9, 17]),
  use: box(1, [43.1, 350.3, 381.9, 16.7]),
  surface: box(1, [425, 350.3, 127.3, 16.7]),
  fireRisk: check(1, 50, 383.7),
  wet: check(1, 151.8, 383.7),
  publicPremises: check(1, 251.4, 383.7),
  works: check(1, 353.3, 383.7),
  // 3.- Objeto del certificado
  newInstallation: check(1, 47.2, 445.4),
  otherWorkCheck: check(1, 47.2, 462.2),
  otherWork: after(1, 125, 552.9, 457.1, 17.2),
  // 4.- Características técnicas
  voltage: after(1, 89.6, 212.3, 501.7, 16.5),
  mainBreakerA: after(1, 300.3, 382.5, 501.7, 16.5),
  maxAdmissibleW: after(1, 500.7, 552.8, 501.7, 16.5),
  serviceType: after(1, 318.5, 552.8, 518.2, 17),
  diCable: after(1, 225.2, 318.5, 535.2, 17),
  diSection: after(1, 376.2, 410.5, 535.2, 17),
  diMaterial: after(1, 444.8, 552.8, 535.2, 17),
  meterType: after(1, 162.6, 343.5, 552.2, 17),
  meterPlace: after(1, 382.2, 552.8, 552.2, 17),
  earthType: after(1, 155.5, 552.8, 569.2, 17),
  earthOhm: after(1, 181.6, 212.3, 586.2, 17),
  bondSection: after(1, 322.9, 382.5, 586.2, 17),
  protectiveSection: after(1, 511.3, 552.8, 586.2, 17),
  dwellings: after(1, 150.7, 261.7, 603.2, 17),
  basic: check(1, 372.8, 608.6),
  elevated: check(1, 465.1, 608.6),
  // 5.- Clasificación de la instalación
  mtd: check(1, 47.2, 653.3),
  project: check(1, 304.6, 653.3),
  inspectionNumber: after(1, 331.4, 447.5, 676, 15.1),
  // 6.- Empresa instaladora habilitada e instalador
  companyId: box(1, [42.5, 729.7, 99, 17]),
  company: box(1, [141.5, 729.7, 314.9, 17]),
  companyRegistration: box(1, [456.4, 729.7, 96.4, 17]),
  installerId: box(1, [42.5, 758.1, 102, 17.4]),
  installerName: box(1, [144.5, 758.1, 306.2, 17.4]),
  // 7.- Certificación (hoja 2): «... así como con el □ Proyecto / □ Memoria Técnica de Diseño»
  declarationProject: check(2, 389.5, 78.8),
  declarationMtd: check(2, 438.4, 78.8),
  // 8.- Fecha y firma: «En ......, a .... de ........ de ....»
  place: box(2, [54.6, 143.2, 153.4, 10]),
  day: box(2, [216.9, 143.2, 28.8, 10]),
  month: box(2, [259.1, 143.2, 104.2, 10]),
  year: box(2, [376.9, 143.2, 37.8, 10]),
} as const;

export interface CertificateCantabriaResult {
  file: DocFile;
  overflow: OverflowNote[];
}

/** Rellena el modelo CI-BT (anexo IV) de Cantabria. */
export function buildCertificateCantabria(dossier: Dossier, result: DossierResult, documentation: DocumentationResult): CertificateCantabriaResult {
  const pages: PageItem[][] = Array.from({ length: CERT_CANTABRIA_SOURCE.pages }, () => []);
  const overflow: OverflowNote[] = [];
  const put = (field: FormField, label: string, value: string | number | null, options?: FieldTextOptions) => {
    const textValue = typeof value === "number" ? formatCompact(value) : (value ?? "");
    if (!textValue.trim()) return;
    const drawn = fieldText(field, textValue, { size: 8, ...options });
    pages[field.page - 1].push(...drawn.items);
    if (drawn.truncated) overflow.push({ field: label, text: textValue });
  };
  const cross = (field: FormField, on: boolean) => {
    if (on) pages[field.page - 1].push(...fieldCross(field));
  };
  const centre: FieldTextOptions = { align: "center" };
  const { holder, site, supply, link, board, installer, verification } = dossier;
  const C = CERT_CANTABRIA_CELLS;

  // 1.- Titular
  put(C.holderId, "NIF del titular", holder.idNumber, centre);
  put(C.holderName, "Titular", holder.name);

  // 2.- Identificación, emplazamiento y uso
  cross(C.cupsCheck, supply.cups.trim() !== "");
  put(C.cups, "CUPS", supply.cups);
  const address = cantabriaAddress(site.address);
  put(C.address.streetType, "Tipo de vía", address.streetType, { size: 7 });
  put(C.address.street, "Vía", address.street);
  put(C.address.number, "Número", address.number, centre);
  put(C.address.floor, "Piso", address.floor, centre);
  put(C.address.door, "Puerta", address.door, centre);
  put(C.address.postalCode, "Código postal", site.postalCode, centre);
  put(C.address.locality, "Localidad", site.town);
  put(C.municipality, "Municipio", site.town);
  put(C.province, "Provincia", site.province);
  put(C.cadastralRef, "Referencia catastral", site.cadastralRef, { size: 7 });
  put(C.use, "Uso", site.use.trim() || KIND_NAMES[dossier.kind]);
  put(C.surface, "Superficie útil", site.surfaceM2, centre);
  cross(C.fireRisk, dossier.fireRisk);
  cross(C.wet, dossier.specialPremises.some((premises) => premises.type === "wet" || premises.type === "humid"));
  cross(C.publicPremises, dossier.kind === "publicPremises");
  cross(C.works, dossier.kind === "temporaryWorks");

  // 3.- Objeto: nueva; una ampliación o una modificación van con palabras en «Otras»
  // (si es un aumento de potencia o una modificación de importancia, se marca a mano)
  cross(C.newInstallation, dossier.work === "new");
  if (dossier.work !== "new") {
    cross(C.otherWorkCheck, true);
    put(C.otherWork, "Objeto del certificado", dossier.work === "extension" ? "Ampliación" : "Modificación");
  }

  // 4.- Características técnicas
  put(C.voltage, "Tensión", supply.lineType === "singlePhase" ? "230" : "400", centre);
  put(C.mainBreakerA, "IGA", board.mainBreakerA, centre);
  put(C.maxAdmissibleW, "Potencia máxima admisible", result.maxAdmissiblePowerW !== null ? Math.round(result.maxAdmissiblePowerW) : null, { align: "center", size: 7 });
  if (link.cgp.present && link.cgp.feed) put(C.serviceType, "Tipo de acometida", link.cgp.feed === "underground" ? "Subterránea" : "Aérea", centre);
  const rated = cableRatedKv(link.di.cable);
  const insulation = rated === "0,6/1" ? "0,6/1 kV" : rated ? "450/750 V" : "";
  put(C.diCable, "Derivación individual: conductor", [link.di.cable.trim(), insulation && !link.di.cable.includes(insulation) ? insulation : ""].filter(Boolean).join(" "), { size: 7 });
  put(C.diSection, "Derivación individual: sección", link.di.sectionMm2, centre);
  if (link.di.sectionMm2 !== null) put(C.diMaterial, "Derivación individual: material", link.di.material === "copper" ? "Cobre" : "Aluminio", centre);
  if (link.meters.inScope) {
    put(C.meterType, "Módulo de medida", METER_NAMES[link.meters.placement], { size: 7 });
    put(C.meterPlace, "Situación de la medida", { concentratedRoom: "En cuarto de contadores", concentratedCabinet: "En armario", cpm: "En fachada", individual: "", other: "" }[link.meters.placement], centre);
  }
  const earth = electrodeKind(link.earth.electrode);
  const earthType = earth.type || (/anillo/i.test(link.earth.electrode) ? "Anillo" : /conductor|cable/i.test(link.earth.electrode) ? "Conductor enterrado" : "");
  put(C.earthType, "Tipo de toma de tierra", [earth.count ? `${earth.count}` : "", earthType].filter(Boolean).join(" "), centre);
  // El certificado da la resistencia medida en la verificación
  put(C.earthOhm, "Resistencia de tierra", verification.earthResistanceOhm, centre);
  const bondSection = /(\d+(?:[.,]\d+)?)\s*mm/i.exec(link.earth.bondConductor);
  put(C.bondSection, "Línea de enlace con tierra", bondSection ? bondSection[1].replace(".", ",") : "", centre);
  put(C.protectiveSection, "Conductor de protección", link.di.sectionMm2 !== null ? formatCompact(protectiveConductorSection(link.di.sectionMm2)) : "", centre);
  if (isDwelling(dossier.kind)) {
    put(C.dwellings, "N.º de viviendas", "1", centre);
    cross(supply.grade === "basic" ? C.basic : C.elevated, true);
  }

  // 5.- Clasificación: memoria o proyecto, y el n.º del certificado de inspección inicial si lo hay
  const project = documentation.document === "project";
  cross(project ? C.project : C.mtd, true);
  put(C.inspectionNumber, "N.º de certificado de inspección", verification.inspectionReference.trim(), centre);

  // 6.- Empresa instaladora e instalador
  put(C.companyId, "CIF de la empresa", installer.companyId, centre);
  put(C.company, "Empresa instaladora", installer.company);
  put(C.companyRegistration, "N.º REI", installer.registration, centre);
  put(C.installerId, "NIF del instalador", installer.installerId, centre);
  put(C.installerName, "Instalador", installer.installerName);

  // 7.- Certificación y 8.- Fecha
  cross(project ? C.declarationProject : C.declarationMtd, true);
  const [year, month, day] = dossier.signature.date.split("-");
  put(C.place, "Lugar", dossier.signature.place, centre);
  put(C.day, "Día", day ? String(Number(day)) : "", centre);
  put(C.month, "Mes", MONTHS[Number(month) - 1] ?? "", centre);
  put(C.year, "Año", year ?? "", centre);

  const { width, height } = CERT_CANTABRIA_SOURCE.pageSize;
  return {
    file: {
      title: "Certificado de instalación eléctrica (Cantabria)",
      fileName: "certificado-de-instalacion",
      pages: pages.map((items, index) => ({
        label: `Certificado de instalación eléctrica, hoja ${index + 1} de ${pages.length}`,
        width,
        height,
        items,
        template: { pdf: CERT_CANTABRIA_FILES.pdf, pageIndex: index, image: CERT_CANTABRIA_FILES.image(index + 1) },
      })),
    },
    overflow,
  };
}
