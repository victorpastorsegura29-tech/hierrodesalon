// Certificado de instalación de Aragón (C0004, versión 3): escribe los datos
// del expediente sobre el modelo del Gobierno de Aragón (ver origen.ts), cada
// uno dentro de su casilla.
//
// El modelo es un documento de Word: las casillas están medidas en las rayas
// del PDF que sale de LibreOffice. Puntos desde la esquina superior izquierda.

import { formatCompact } from "@/lib/formato";
import type { DossierResult } from "../../calculo";
import type { FieldTextOptions } from "../../pagina";
import type { Dossier } from "../../tipos";
import { kw, rcdSensitivities, splitAddress } from "../comunes";
import { KIND_NAMES } from "../hojas";
import { certificateFile, checkCell, formWriter, insulationKohm, signatureParts, textCell, verificationRemarks, type CertificateResult, type Rect } from "../impreso";
import { aragonUse } from "./mtd";
import { CERT_ARAGON_FILES, CERT_ARAGON_SOURCE } from "./origen";

const cell = (...rect: Rect) => textCell(1, rect);
/** Cuadradito de marcar (6,5 puntos de lado por dentro). */
const check = (x: number, y: number) => checkCell(1, [x, y, 6.5, 6.5]);

export const CERT_ARAGON_CELLS = {
  // Titular
  holderId: cell(437, 119, 127.9, 11.5),
  holderName: cell(167.8, 133.2, 397.2, 11.5),
  email: cell(76.1, 147.1, 247.2, 11.5),
  phone: cell(401.3, 147.1, 163.7, 11.5),
  // Emplazamiento
  street: cell(111.1, 178.1, 289.9, 11.5),
  numberFloor: cell(437, 178.1, 127.9, 11.5),
  province: cell(83, 192, 133.9, 11.5),
  town: cell(259.9, 192, 305, 11.5),
  denomination: cell(113, 206.2, 288.5, 13.4),
  postalCode: cell(460.1, 206.2, 104.9, 13.4),
  // Objeto del certificado
  workNew: check(41.3, 250.1),
  workMajor: check(129.8, 250.1),
  workExtension: check(229.2, 250.1),
  workModification: check(321.4, 250.1),
  // Características técnicas (las casillas con unidad llegan hasta ella)
  use: cell(120.5, 296.2, 444.5, 11.5),
  installedKw: cell(302.6, 310.1, 48, 11.5),
  voltage: cell(76.1, 342, 31, 11.5),
  phases: cell(118.1, 342, 35, 11.5),
  neutral: cell(153.6, 342, 35, 11.5),
  section: cell(352.1, 356.2, 68, 11.5),
  mainBreakerA: cell(494.9, 356.2, 57, 11.5),
  insulationK: cell(170.2, 370.1, 41, 11.5),
  earthOhm: cell(337.9, 370.1, 50, 11.5),
  sensitivityMa: cell(501.1, 370.1, 43, 11.5),
  selfConsumption: check(41.3, 387.8),
  // Distribuidora
  distributor: cell(259.9, 426, 305, 11.5),
  // Empresa instaladora y firma
  remarks: { ...cell(100, 489.2, 466, 17.4), multiline: true },
  company: cell(174.7, 523.7, 226.3, 11.5),
  companyId: cell(472.6, 523.7, 94.3, 11.5),
  representative: cell(174.7, 537.6, 226.3, 11.5),
  representativeId: cell(472.6, 537.6, 94.3, 11.5),
  place: cell(48.5, 551.4, 104, 11.4),
  day: cell(167, 551.4, 22, 11.4),
  month: cell(209.5, 551.4, 71, 11.4),
  year: cell(309.5, 551.4, 22, 11.4),
  cadastralRef: cell(172.6, 736.1, 329, 10.3),
} as const;

/** Rellena el certificado de instalación C0004 de Aragón. */
export function buildCertificateAragon(dossier: Dossier, result: DossierResult): CertificateResult {
  const { pages, overflow, put, cross } = formWriter(CERT_ARAGON_SOURCE.pages, 8);
  const centre: FieldTextOptions = { align: "center" };
  const right: FieldTextOptions = { align: "right" };
  const C = CERT_ARAGON_CELLS;
  const { holder, site, supply, link, board, installer, verification } = dossier;

  // Titular
  put(C.holderId, "NIF del titular", holder.idNumber);
  put(C.holderName, "Titular", holder.name);
  put(C.email, "Correo del titular", holder.email);
  put(C.phone, "Teléfono del titular", holder.phone);

  // Emplazamiento y denominación
  const address = splitAddress(site.address);
  put(C.street, "Emplazamiento", address.street);
  put(C.numberFloor, "Número y piso", [address.number, [address.floor, address.door].filter(Boolean).join(" ")].filter(Boolean).join(", "));
  put(C.province, "Provincia", site.province);
  put(C.town, "Localidad", site.town);
  put(C.denomination, "Denominación", site.use.trim() || KIND_NAMES[dossier.kind]);
  put(C.postalCode, "Código postal", site.postalCode, centre);

  // Objeto: una modificación solo es de importancia si se ha dicho en el expediente
  const major = dossier.work === "modification" && dossier.existing.majorModification === true;
  cross(C.workNew, dossier.work === "new");
  cross(C.workExtension, dossier.work === "extension");
  cross(C.workMajor, major);
  cross(C.workModification, dossier.work === "modification" && !major);

  // Características técnicas
  put(C.use, "Uso de la instalación", aragonUse(dossier).text);
  put(C.installedKw, "Potencia instalada", result.installedPowerW > 0 ? kw(result.installedPowerW) : "", right);
  const singlePhase = supply.lineType === "singlePhase";
  put(C.voltage, "Tensión", singlePhase ? "230" : "400", right);
  put(C.phases, "Fases", singlePhase ? "1" : "3", centre);
  put(C.neutral, "Neutro", "Sí", centre);
  const feeder = link.lga.present ? link.lga : link.di;
  put(C.section, "Sección", feeder.sectionMm2 !== null ? formatCompact(feeder.sectionMm2) : "", right);
  put(C.mainBreakerA, "Interruptor general", board.mainBreakerA, right);
  put(C.insulationK, "Resistencia de aislamiento", insulationKohm(dossier), right);
  put(C.earthOhm, "Resistencia de tierra", verification.earthResistanceOhm, right);
  put(C.sensitivityMa, "Sensibilidad de los diferenciales", rcdSensitivities(board), right);
  cross(C.selfConsumption, (supply.inverterKw ?? 0) > 0);

  put(C.distributor, "Empresa distribuidora", supply.distributor);
  put(C.remarks, "Observaciones", verificationRemarks(dossier, { inspection: true }).join(" "));

  // Empresa instaladora: quien firma por ella es el instalador del expediente
  put(C.company, "Empresa instaladora", installer.company);
  put(C.companyId, "NIF de la empresa", installer.companyId);
  if (installer.companyId.trim() !== installer.installerId.trim()) {
    put(C.representative, "Representante", installer.installerName);
    put(C.representativeId, "NIF del representante", installer.installerId);
  }
  const signature = signatureParts(dossier);
  put(C.place, "Lugar", signature.place, centre);
  put(C.day, "Día", signature.day, centre);
  put(C.month, "Mes", signature.month, centre);
  put(C.year, "Año", signature.year.slice(2));
  put(C.cadastralRef, "Referencia catastral", site.cadastralRef);

  return {
    file: certificateFile("Aragón", pages, CERT_ARAGON_SOURCE.pageSize, CERT_ARAGON_FILES),
    overflow,
    blanks: `Quedan en blanco, para que los completes: ${dossier.work === "extension" ? "la potencia ampliada (nota 2, obligatoria en una ampliación), " : major ? "la potencia ampliada (nota 2, opcional en una modificación de importancia), " : ""}la potencia máxima admisible (nota 4, solo en instalaciones anteriores al REBT de 2002), las técnicas de seguridad equivalentes, el organismo de control (si hubo inspección inicial) y las coordenadas. En «Representante» va el instalador del expediente: cámbialo si por la empresa firma otra persona, y bórralo si eres autónomo. La sección es la de la ${link.lga.present ? "línea general de alimentación" : "derivación individual"}. La resistencia de aislamiento va en kilohmios (kΩ).`,
  };
}
