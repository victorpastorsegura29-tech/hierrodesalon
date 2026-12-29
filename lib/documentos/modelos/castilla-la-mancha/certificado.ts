// Certificado de instalación eléctrica de baja tensión de Castilla-La Mancha:
// escribe los datos del expediente sobre el modelo de la Junta (ver
// origen.ts), cada uno dentro de su casilla.
//
// El modelo tiene dos hojas: 1) titular, emplazamiento, datos de la
// instalación, examen (verificación), documentación que se adjunta, empresa
// instaladora, instalador, organismo de control y distribuidora, declaración y
// firma; 2) instrucciones para rellenarlo, con la lista de usos. Firma y sello
// van a mano.

import { formatCompact } from "@/lib/formato";
import type { DossierResult } from "../../calculo";
import { fieldCross, fieldText, WHITE, type DocFile, type FieldTextOptions, type FormField, type OverflowNote, type PageItem } from "../../pagina";
import type { DocumentationResult } from "../../requisitos";
import type { Dossier, InstallationKind } from "../../tipos";
import { cantabriaAddress } from "../cantabria/mtd";
import { industryWithRisk } from "../comunes";
import { KIND_NAMES } from "../hojas";
import { PARTICLES, splitPersonName } from "../navarra/mtd";
import { CERT_CLM_FILES, CERT_CLM_SOURCE } from "./origen";

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

const box = (x: number, y: number, w: number, h: number): FormField => ({ page: 1, x, y, w, h, kind: "text" });
const check = (x: number, y: number, size: number): FormField => ({ page: 1, x, y, w: size, h: size, kind: "check" });

/**
 * Casillas de la hoja 1, medidas en las líneas del PDF que sale de
 * LibreOffice (el .docx no es un formulario). Donde el impreso trae la unidad
 * dentro de la casilla («W», «V», «mm²», «Ω»), la casilla de aquí acaba justo
 * antes de la unidad.
 */
export const CERT_CLM_CELLS = {
  // 01 Titular
  holderName: box(43.5, 106.3, 165.2, 12.5),
  holderSurname1: box(222.7, 106.3, 104.8, 12.5),
  holderSurname2: box(348.5, 106.3, 101, 12.5),
  holderId: box(461.2, 106.3, 82.9, 12.5),
  // 02 Emplazamiento
  streetType: box(45.6, 152, 46.1, 24.1),
  street: box(91.7, 152, 176.3, 24.1),
  number: box(268, 152, 35.5, 24.1),
  floor: box(427, 152, 35.4, 24.1),
  door: box(462.4, 152, 37.7, 24.1),
  postalCode: box(475.7, 187, 68.4, 12.3),
  municipality: box(43.3, 210.2, 270.9, 12.5),
  province: box(314.2, 210.2, 230.5, 12.5),
  cadastralRef: box(44.5, 232.5, 130.9, 14.1),
  cups: box(389.8, 232.5, 154.3, 14.1),
  // 03 Datos de la instalación
  workNew: check(100.2, 271, 9),
  workExtension: check(157.4, 271, 9),
  workModification: check(221.4, 271, 9),
  use: box(43.4, 293.5, 500.6, 12.6),
  powerW: box(60, 317.1, 31, 14.1),
  voltageV: box(151.5, 317.1, 31, 14.1),
  sectionMm2: box(243, 317.1, 31, 14.1),
  efficiencyYes: check(82.5, 343, 9),
  efficiencyNo: check(136.4, 343, 9),
  lightingW: box(449.5, 341.2, 31.5, 14.5),
  selfConsumptionYes: check(190.6, 392.4, 6.7),
  selfConsumptionNo: check(237.7, 392.4, 6.7),
  selfConsumptionW: box(315, 390.5, 29, 10),
  // 04 Examen de la instalación
  insulationConductors: box(47, 461.5, 31, 14.1),
  insulationEarth: box(209.5, 461.5, 31, 14.1),
  earthOhm: box(349.5, 461.5, 31, 14.1),
  // 05 Documentación que se adjunta
  project: check(53.9, 499.7, 7.9),
  mtd: check(352.9, 499.7, 7.9),
  worksManagement: check(53.9, 511.2, 7.9),
  inspection: check(53.9, 522.8, 7.9),
  // 06 Empresa instaladora, instalador, organismo de control y distribuidora
  company: box(43.4, 583.9, 165.3, 13.1),
  companyRegistration: box(446.5, 583.9, 98.1, 13.1),
  installerName: box(43.4, 616.5, 165.3, 12.5),
  installerSurname1: box(222.9, 616.5, 97.7, 12.5),
  installerSurname2: box(334.7, 616.5, 97.8, 12.5),
  installerId: box(446.5, 616.5, 98.1, 12.5),
  distributor: box(43.4, 661.7, 389.1, 12.5),
  /** «En ____, a»: el renglón se escribe entero desde detrás de «En», tapando la «, a» impresa (como queda en Word al rellenarlo). */
  dateLine: box(50.5, 758.6, 480, 10),
} satisfies Record<string, FormField>;

/** Dónde está la «, a» impresa del renglón de la fecha (se tapa y se vuelve a escribir detrás del lugar). */
const DATE_COMMA = { x: 66.5, y: 759.3, w: 10, h: 8.6 };

/**
 * Número de la lista «Uso al que se destina la instalación» de las
 * instrucciones (hoja 2), solo cuando encaja sin duda con la clase y la
 * potencia; si no, el uso va con palabras. La lista es de las instalaciones
 * que no requieren proyecto, y los riesgos especiales tienen otra fila.
 */
function clmUse(dossier: Dossier, installedW: number, project: boolean): { number: number; name: string } | null {
  const uses: Partial<Record<InstallationKind, { number: number; name: string; maxW: number }>> = {
    detachedDwelling: { number: 1, name: "Viviendas unifamiliares", maxW: 50_000 },
    temporaryWorks: { number: 9, name: "Instalaciones de carácter temporal para alimentación de maquinaria de obras en construcción", maxW: 50_000 },
    outdoorLighting: { number: 14, name: "Instalaciones de alumbrado exterior", maxW: 5_000 },
    industry: { number: 33, name: "Industria en general", maxW: 20_000 },
  };
  if (project || industryWithRisk(dossier)) return null;
  if (dossier.kind === "garageNatural" && dossier.site.parkingSpaces !== null && dossier.site.parkingSpaces <= 5) return { number: 5, name: "Garajes con ventilación natural de hasta 5 plazas" };
  const use = uses[dossier.kind];
  return use && installedW > 0 && installedW <= use.maxW ? { number: use.number, name: use.name } : null;
}

/** «María José García de la Fuente» → nombre, primer apellido y segundo apellido. */
export function splitFullName(fullName: string): { firstName: string; surname1: string; surname2: string } {
  const { firstName, surnames } = splitPersonName(fullName);
  const words = surnames.split(/\s+/).filter(Boolean);
  let start = words.length - 1;
  while (start > 0 && PARTICLES.has(words[start - 1].toLowerCase())) start--;
  if (start <= 0) return { firstName, surname1: words.join(" "), surname2: "" };
  return { firstName, surname1: words.slice(0, start).join(" "), surname2: words.slice(start).join(" ") };
}

/** `true` si el NIF es de una persona jurídica (CIF: empieza por letra de sociedad, entidad...). */
export function isLegalEntityId(id: string): boolean {
  return /^[ABCDEFGHJNPQRSUVW]\d{7}[0-9A-J]$/i.test(id.replace(/[\s.-]/g, ""));
}

export interface CertificateClmResult {
  file: DocFile;
  overflow: OverflowNote[];
  /** Número de la lista de usos de las instrucciones, o `null` si el uso va solo con palabras. */
  useNumber: number | null;
}

/** Rellena el modelo de certificado de instalación eléctrica de Castilla-La Mancha. */
export function buildCertificateClm(dossier: Dossier, result: DossierResult, documentation: DocumentationResult): CertificateClmResult {
  const items: PageItem[] = [];
  const overflow: OverflowNote[] = [];
  const put = (field: FormField, label: string, value: string | number | null, options?: FieldTextOptions) => {
    const textValue = typeof value === "number" ? formatCompact(value) : (value ?? "");
    if (!textValue.trim()) return;
    const drawn = fieldText(field, textValue, { size: 8, ...options });
    items.push(...drawn.items);
    if (drawn.truncated) overflow.push({ field: label, text: textValue });
  };
  const cross = (field: FormField, on: boolean) => {
    if (on) items.push(...fieldCross(field));
  };
  const centre: FieldTextOptions = { align: "center" };
  const right: FieldTextOptions = { align: "right" };
  const { holder, site, supply, link, installer, verification } = dossier;
  const C = CERT_CLM_CELLS;

  // 01 Titular: una sociedad va entera en «Nombre o razón social»; una persona, con los apellidos aparte
  if (isLegalEntityId(holder.idNumber)) {
    put(C.holderName, "Titular", holder.name);
  } else {
    const name = splitFullName(holder.name);
    put(C.holderName, "Nombre del titular", name.firstName);
    put(C.holderSurname1, "Primer apellido del titular", name.surname1);
    put(C.holderSurname2, "Segundo apellido del titular", name.surname2);
  }
  put(C.holderId, "NIF del titular", holder.idNumber, centre);

  // 02 Emplazamiento
  const address = cantabriaAddress(site.address);
  put(C.streetType, "Tipo de vía", address.streetType, centre);
  put(C.street, "Nombre de la vía", address.street);
  put(C.number, "Número", address.number, centre);
  put(C.floor, "Planta", address.floor, centre);
  put(C.door, "Puerta", address.door, centre);
  put(C.postalCode, "Código postal", site.postalCode, centre);
  put(C.municipality, "Municipio", site.town);
  put(C.province, "Provincia", site.province);
  put(C.cadastralRef, "Referencia catastral", site.cadastralRef, centre);
  put(C.cups, "CUPS", supply.cups, centre);

  // 03 Datos de la instalación
  cross(C.workNew, dossier.work === "new");
  cross(C.workExtension, dossier.work === "extension");
  cross(C.workModification, dossier.work === "modification");
  const installedW = Math.round(result.installedPowerW);
  const use = clmUse(dossier, installedW, documentation.document === "project");
  const useWords = site.use.trim() || KIND_NAMES[dossier.kind];
  put(C.use, "Uso al que se destina", use ? `${use.number}. ${use.name}${site.use.trim() ? ` (${site.use.trim()})` : ""}` : useWords);
  put(C.powerW, "Potencia instalada", installedW > 0 ? installedW : null, right);
  put(C.voltageV, "Tensión", supply.lineType === "singlePhase" ? "230" : "400", right);
  const feeder = link.lga.present ? link.lga : link.di;
  put(C.sectionMm2, "Sección de la LGA o DI", feeder.sectionMm2, right);
  // 03.1 Eficiencia energética en alumbrado exterior: solo las instalaciones de alumbrado exterior
  const outdoor = dossier.kind === "outdoorLighting";
  cross(outdoor ? C.efficiencyYes : C.efficiencyNo, true);
  if (outdoor) put(C.lightingW, "Potencia de luminarias y auxiliares", installedW > 0 ? installedW : null, right);
  // 03.3 Autoconsumo: si hay inversor
  const selfConsumption = supply.inverterKw !== null && supply.inverterKw > 0;
  cross(selfConsumption ? C.selfConsumptionYes : C.selfConsumptionNo, true);
  if (selfConsumption && supply.inverterKw !== null) put(C.selfConsumptionW, "Potencia de autoconsumo", Math.round(supply.inverterKw * 1000), right);

  // 04 Examen: la casilla está en Ω; la medida de aislamiento, en MΩ («150 M» + «Ω» impreso)
  if (verification.insulationMohm !== null) put(C.insulationEarth, "Aislamiento con tierra", `${formatCompact(verification.insulationMohm)} M`, right);
  put(C.earthOhm, "Resistencia de tierra", verification.earthResistanceOhm, right);

  // 05 Documentación que se adjunta
  const project = documentation.document === "project";
  cross(C.project, project);
  cross(C.worksManagement, project);
  cross(C.mtd, !project);
  cross(C.inspection, documentation.inspection.required || verification.inspectionReference.trim() !== "");

  // 06 Empresa instaladora (razón social entera), instalador y distribuidora
  put(C.company, "Empresa instaladora", installer.company);
  put(C.companyRegistration, "N.º de Registro Integrado Industrial", installer.registration, centre);
  const installerName = splitFullName(installer.installerName);
  put(C.installerName, "Nombre del instalador", installerName.firstName);
  put(C.installerSurname1, "Primer apellido del instalador", installerName.surname1);
  put(C.installerSurname2, "Segundo apellido del instalador", installerName.surname2);
  put(C.installerId, "NIF del instalador", installer.installerId, centre);
  put(C.distributor, "Empresa distribuidora", supply.distributor);

  // Lugar y fecha: «En Toledo, a 14 de diciembre de 2026»
  const [year, month, day] = dossier.signature.date.split("-");
  const place = dossier.signature.place.trim();
  if (place || day) {
    items.push({ kind: "rect", ...DATE_COMMA, fill: WHITE });
    put(C.dateLine, "Lugar y fecha", `${place}, a ${day ? Number(day) : "___"} de ${MONTHS[Number(month) - 1] ?? "________"} de ${year ?? "____"}`);
  }

  const { width, height } = CERT_CLM_SOURCE.pageSize;
  return {
    file: {
      title: "Certificado de instalación eléctrica (Castilla-La Mancha)",
      fileName: "certificado-de-instalacion",
      pages: Array.from({ length: CERT_CLM_SOURCE.pages }, (_, index) => ({
        label: `Certificado de instalación eléctrica, hoja ${index + 1} de ${CERT_CLM_SOURCE.pages}`,
        width,
        height,
        items: index === 0 ? items : [],
        template: { pdf: CERT_CLM_FILES.pdf, pageIndex: index, image: CERT_CLM_FILES.image(index + 1) },
      })),
    },
    overflow,
    useNumber: use?.number ?? null,
  };
}
