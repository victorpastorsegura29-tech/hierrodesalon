// Certificado de instalación de la Comunidad de Madrid: escribe los datos del
// expediente sobre el modelo oficial de 2022 publicado en el BOCM (ver
// origen.ts), cada uno dentro de su casilla.
//
// El modelo se presenta desde un Excel con desplegables, que le pone el
// «identificador del CIE». Aquí se escribe uno de los valores de esas listas o,
// si no se puede saber con seguridad, se deja en blanco. La nota (*) pide
// rellenar todas las características técnicas, aunque sea con «N/A».

import { formatCompact } from "@/lib/formato";
import type { DossierResult } from "../../calculo";
import type { FieldTextOptions } from "../../pagina";
import type { DocumentationResult } from "../../requisitos";
import type { Dossier } from "../../tipos";
import { kw2, linkLineKind, num, streetAddress, surgeProtector } from "../comunes";
import { allRcds, certificateFile, distinct, formWriter, publicUse, signatureParts, textCell, siteUse, verificationRemarks, type CertificateResult, type Rect } from "../impreso";
import { PARTICLES, splitPersonName } from "../navarra/mtd";
import { CERT_MADRID_FILES, CERT_MADRID_SOURCE } from "./origen";

const cell = (...rect: Rect) => textCell(1, rect);

/** Casillas medidas en las rayas del modelo. Puntos desde la esquina superior izquierda. */
export const CERT_MADRID_CELLS = {
  // Titular
  holderId: cell(65.8, 172.3, 77.5, 10.3),
  surname1: cell(218.4, 172.3, 124.6, 10.3),
  surname2: cell(410.2, 172.3, 140.6, 10.3),
  holderName: cell(122.6, 183.4, 220.3, 10.1),
  holderEmail: cell(389, 183.4, 161.8, 10.1),
  holderStreetType: cell(122.6, 194.2, 40.3, 10.1),
  holderStreet: cell(218.4, 194.2, 275, 10.1),
  holderNumber: cell(516.2, 194.2, 34.6, 10.1),
  holderFloor: cell(218.4, 205, 16.8, 10.3),
  holderDoor: cell(263.3, 205, 19, 10.3),
  holderTown: cell(343.7, 205, 207.1, 10.3),
  holderProvince: cell(91, 216, 126.7, 10.1),
  holderPostalCode: cell(235.9, 216, 46.3, 10.1),
  holderPhone: cell(343.7, 216, 88.3, 10.1),
  holderMobile: cell(474.5, 216, 76.3, 10.1),
  representative: cell(163.7, 226.8, 310.1, 10.1),
  representativeId: cell(494.2, 226.8, 56.6, 10.1),
  // Emplazamiento
  siteStreetType: cell(91, 265.2, 52.3, 11.3),
  siteStreet: cell(191, 265.2, 264.2, 11.3),
  siteNumber: cell(474.5, 265.2, 19, 11.3),
  sitePostalCode: cell(516.2, 265.2, 34.6, 11.3),
  siteFloor: cell(218.4, 277.2, 16.8, 11.3),
  siteDoor: cell(263.3, 277.2, 19, 11.3),
  siteTown: cell(343.7, 277.2, 207.1, 11.3),
  meterPlace: cell(144, 289, 73.7, 11.3),
  // Características técnicas
  work: cell(91, 312.7, 99.4, 11.3),
  days: cell(263.3, 312.7, 19, 11.3),
  cups: cell(343.7, 312.7, 111.6, 11.3),
  surface: cell(516.2, 312.7, 34.6, 11.3),
  maxPowerKw: cell(122.6, 324.7, 40.3, 11),
  installationType: cell(263.3, 324.7, 210.5, 11),
  capacity: cell(516.2, 324.7, 34.6, 11),
  extendedKw: cell(122.6, 336.5, 40.3, 11.3),
  supplyType: cell(263.3, 336.5, 46.3, 11.3),
  voltage: cell(343.7, 336.5, 44.6, 11.3),
  section: cell(494.2, 336.5, 38.6, 11.3),
  originalKw: cell(122.6, 348.2, 40.3, 11.3),
  earthing: cell(494.2, 348.2, 56.6, 11.3),
  connection: cell(235.9, 360.2, 46.3, 10.6),
  serviceType: cell(343.7, 360.2, 65.8, 10.6),
  cgp: cell(505, 360.2, 45.8, 10.6),
  mainBreakerA: cell(263.3, 371.3, 46.3, 11.3),
  surge: cell(410.2, 371.3, 21.8, 11.3),
  rcd: cell(516.2, 371.3, 34.6, 11.3),
  distributor: cell(163.7, 383.3, 387.1, 9.6),
  remarks: { ...cell(45, 403.5, 504, 29.5), multiline: true },
  // Empresa instaladora
  companyId: cell(65.8, 445.9, 56.2, 9.8),
  company: cell(218.4, 445.9, 332.4, 9.8),
  category: cell(191, 456.5, 71.5, 9.4),
  registration: cell(456, 456.5, 94.8, 9.4),
  installerName: cell(144, 466.6, 265.4, 9.6),
  installerId: cell(474.5, 466.6, 76.3, 9.6),
  companyStreetType: cell(122.6, 476.9, 40.3, 10.8),
  companyStreet: cell(218.4, 476.9, 191, 10.8),
  companyNumber: cell(432.5, 476.9, 61, 10.8),
  companyTown: cell(91, 488.4, 99.4, 9.6),
  companyPhone: cell(343.7, 488.4, 65.8, 9.6),
  companyEmail: cell(456, 488.4, 94.8, 9.6),
  // Certificación, firma y medidas
  document: cell(310.3, 529, 145, 9.1),
  lightingCertificate: cell(43.7, 557.8, 21.8, 9.6),
  homeAutomation: cell(43.7, 571.2, 21.8, 9.8),
  place: cell(67, 580.8, 194, 11.4),
  earthOhm: cell(474.5, 672.5, 58.3, 9.6),
  insulationMohm: cell(474.5, 682.8, 58.3, 9.6),
} as const;

/** «Tipo instalación» de la lista del modelo, solo donde el expediente lo dice sin dudas. */
export function madridInstallationType(dossier: Dossier): string {
  switch (dossier.kind) {
    case "dwelling":
    case "detachedDwelling":
      return "VIVIENDA";
    case "premises":
      return "LOCAL/OFICINA (NO LPC)";
    case "commonServices":
      return "INSTALACIONES COMUNES";
    case "garageForced":
      return "GARAJE VENTILACIÓN FORZADA";
    case "garageNatural":
      return "GARAJE VENTILACIÓN NATURAL";
    case "temporaryWorks":
      return "TEMP. ALIMENTA MAQUINA OBRAS CONSTRUCCIÓN";
    case "industry":
      return "INDUSTRIAS Y OTROS ESTABLECIMIENTOS INDUSTRIALES";
    case "publicPremises": {
      const use = publicUse(dossier.site.use);
      if (use === "bar") return "LPC- BARES, RESTAURANTES O SIMILARES";
      if (use === "hotel") return "LPC- HOTELES";
      if (use === "hostel") return "LPC- HOSTALES";
      if (use === "nursery") return "LPC- GUARDERÍAS";
      return "";
    }
    case "outdoorLighting":
    case "other":
      return "";
  }
}

/** Una persona se parte en nombre y apellidos; una empresa (NIF que empieza por letra de sociedad) va entera. */
export function isCompanyId(idNumber: string): boolean {
  return /^[ABCDEFGHJNPQRSUVW]/i.test(idNumber.trim());
}

/** Primer apellido, con sus partículas delante («de la Fuente»), y el resto. */
export function splitSurnames(surnames: string): [first: string, second: string] {
  const words = surnames.trim().split(/\s+/).filter(Boolean);
  let end = 0;
  while (end < words.length - 1 && PARTICLES.has(words[end].toLowerCase())) end++;
  return [words.slice(0, end + 1).join(" "), words.slice(end + 1).join(" ")];
}

/** Rellena el certificado de instalación eléctrica de la Comunidad de Madrid. */
export function buildCertificateMadrid(dossier: Dossier, result: DossierResult, documentation: DocumentationResult): CertificateResult {
  const { pages, overflow, put } = formWriter(CERT_MADRID_SOURCE.pages, 7.5);
  const centre: FieldTextOptions = { align: "center" };
  const C = CERT_MADRID_CELLS;
  const { holder, site, supply, link, board, installer, verification } = dossier;

  // Titular
  put(C.holderId, "NIF del titular", holder.idNumber);
  const split = holder.idNumber.trim() !== "" && !isCompanyId(holder.idNumber);
  if (split) {
    const person = splitPersonName(holder.name);
    const [first, last] = splitSurnames(person.surnames);
    put(C.surname1, "Primer apellido del titular", first);
    put(C.surname2, "Segundo apellido del titular", last);
    put(C.holderName, "Nombre del titular", person.firstName);
  } else {
    put(C.holderName, "Titular", holder.name);
  }
  put(C.holderEmail, "Correo del titular", holder.email);
  const home = streetAddress(holder.address);
  put(C.holderStreetType, "Titular: tipo de vía", home.streetType);
  put(C.holderStreet, "Titular: vía", home.street);
  put(C.holderNumber, "Titular: número", home.number, centre);
  put(C.holderFloor, "Titular: piso", home.floor, centre);
  put(C.holderDoor, "Titular: puerta", home.door, centre);
  put(C.holderTown, "Titular: localidad", holder.town);
  put(C.holderProvince, "Titular: provincia", holder.province);
  put(C.holderPostalCode, "Titular: código postal", holder.postalCode, centre);
  // Los móviles empiezan por 6 o 7
  put(/^(\+34|0034)?\s*[67]/.test(holder.phone.trim()) ? C.holderMobile : C.holderPhone, "Teléfono del titular", holder.phone);
  put(C.representative, "Representante", dossier.representative.name);
  put(C.representativeId, "NIF del representante", dossier.representative.idNumber);

  // Emplazamiento
  const address = streetAddress(site.address);
  put(C.siteStreetType, "Tipo de vía", address.streetType);
  put(C.siteStreet, "Vía", address.street);
  put(C.siteNumber, "Número", address.number, centre);
  put(C.sitePostalCode, "Código postal", site.postalCode, centre);
  put(C.siteFloor, "Piso", address.floor, centre);
  put(C.siteDoor, "Puerta", address.door, centre);
  put(C.siteTown, "Localidad", site.town);
  const placement = link.meters.placement;
  const meterPlace = placement === "individual" || placement === "cpm" ? "Individual (CPM)" : placement === "concentratedRoom" ? "Local" : placement === "concentratedCabinet" ? "Armario" : "";
  if (link.meters.inScope) put(C.meterPlace, "Contador ubicado en", meterPlace);

  // Características técnicas
  const isNew = dossier.work === "new";
  put(C.work, "Actuación", isNew ? "Nueva" : dossier.work === "extension" ? "Ampliación con o sin modif." : "Modificación");
  if (dossier.kind !== "temporaryWorks") put(C.days, "Temporalidad", "N/A", centre);
  put(C.cups, "CUPS", supply.cups);
  put(C.surface, "Superficie", site.surfaceM2, centre);
  put(C.maxPowerKw, "Potencia máxima admisible", kw2(result.maxAdmissiblePowerW), centre);
  const type = madridInstallationType(dossier);
  put(C.installationType, "Tipo de instalación", type, { size: 7 });
  put(C.capacity, "Aforo", dossier.kind === "publicPremises" ? site.capacity : site.capacity.trim() || "N/A", centre);
  if (isNew) {
    put(C.extendedKw, "Potencia ampliada o modificada", "N/A", centre);
    put(C.originalKw, "Potencia original", "N/A", centre);
  }
  const singlePhase = supply.lineType === "singlePhase";
  put(C.supplyType, "Tipo de suministro", singlePhase ? "Monofásico" : "Trifásico", centre);
  put(C.voltage, "Tensión", singlePhase ? "230" : "400", centre);
  const feeder = link.lga.present ? link.lga : link.di;
  put(C.section, "Sección de la alimentación", feeder.sectionMm2 !== null ? formatCompact(feeder.sectionMm2) : "", centre);
  // Esquema TT y red de baja tensión: suministro desde la red de la distribuidora (ITC-BT-08)
  put(C.earthing, "Esquema de distribución", "TT", centre);
  put(C.connection, "Punto de conexión", "RBT", centre);
  const service = link.cgp.present && link.cgp.feed ? (link.cgp.feed === "overhead" ? "Aérea" : "Subterránea") : "";
  const feederKind = linkLineKind(feeder.system);
  put(C.serviceType, "Tipo de acometida", service || (feederKind === "Interior" ? "" : feederKind), centre);
  put(C.cgp, "C.G.P. (esquema)", link.cgp.present ? link.cgp.scheme : "N/A", centre);
  put(C.mainBreakerA, "Interruptor general", board.mainBreakerA, centre);
  put(C.surge, "Protección contra sobretensiones", surgeProtector(dossier) ? "SI" : "NO", centre);
  const rcds = allRcds(board);
  put(C.rcd, "Interruptor diferencial", rcds.length > 0 ? "SI" : "NO", centre);
  put(C.distributor, "Empresa distribuidora", supply.distributor);
  // Información adicional: el uso, los diferenciales y las notas
  const sensitivities = distinct(rcds.map((rcd) => rcd.sensitivityMa));
  const remarks = [`Uso: ${siteUse(dossier)}.`, ...(sensitivities ? [`Diferenciales: ${rcds.length} (${distinct(rcds.map((rcd) => rcd.ratedA))} A, ${sensitivities} mA).`] : []), ...verificationRemarks(dossier, { inspection: true })];
  put(C.remarks, "Información adicional", remarks.join(" "), { valign: "top" });

  // Empresa instaladora
  put(C.companyId, "NIF de la empresa", installer.companyId, centre);
  put(C.company, "Empresa instaladora", installer.company);
  put(C.category, "Categoría", installer.category === "IBTE" ? "Especialista" : "Básica", centre);
  put(C.registration, "N.º de Registro Integrado Industrial", installer.registration, centre);
  put(C.installerName, "Instalador", installer.installerName);
  put(C.installerId, "NIF del instalador", installer.installerId, centre);
  const office = streetAddress(installer.address);
  put(C.companyStreetType, "Empresa: tipo de vía", office.streetType);
  put(C.companyStreet, "Empresa: vía", office.street);
  put(C.companyNumber, "Empresa: número", [office.number, office.floor, office.door].filter(Boolean).join(" "), centre);
  put(C.companyTown, "Empresa: municipio", installer.town);
  put(C.companyPhone, "Empresa: teléfono", installer.phone, centre);
  put(C.companyEmail, "Empresa: correo", installer.email);

  // Certificación
  const project = documentation.document === "project";
  if (!project) put(C.document, "Documentada en", "MTD", centre);
  const outdoor = dossier.kind === "outdoorLighting" || dossier.otherInstallations.some((item) => item.type === "outdoorLighting");
  if (!outdoor) put(C.lightingCertificate, "Eficiencia del alumbrado exterior", "NO", centre);
  put(C.homeAutomation, "ITC-BT-51", dossier.otherInstallations.some((item) => item.type === "homeAutomation") ? "SI" : "NO", centre);
  const signature = signatureParts(dossier);
  put(C.place, "Lugar y fecha", [signature.place, signature.day ? `${signature.day} de ${signature.month} de ${signature.year}` : ""].filter((part) => part.trim()).join(", "));
  put(C.earthOhm, "Resistencia de tierra", verification.earthResistanceOhm, centre);
  put(C.insulationMohm, "Resistencia de aislamiento", num(verification.insulationMohm), centre);

  const missing = [
    ...(home.streetType || !holder.address.trim() ? [] : ["el tipo de vía del titular"]),
    ...(address.streetType || !site.address.trim() ? [] : ["el tipo de vía del emplazamiento"]),
    "el bloque y la escalera",
    ...(link.meters.inScope ? [] : ["dónde está el contador"]),
    ...(type ? [] : ["el tipo de instalación (elígelo en la lista)"]),
    ...(isNew ? [] : ["la potencia ampliada o modificada y la original"]),
    ...(dossier.kind === "temporaryWorks" ? ["los días de temporalidad"] : []),
    "el código postal y la provincia de la empresa",
    ...(project ? ["el proyecto en el que está documentada, con su visado y su fecha"] : []),
    ...(outdoor ? ["la certificación del alumbrado exterior (RD 1890/2008) y su potencia"] : []),
  ];
  return {
    file: certificateFile("Comunidad de Madrid", pages, CERT_MADRID_SOURCE.pageSize, CERT_MADRID_FILES),
    overflow,
    blanks: `Para presentarlo ante la EICI, copia los datos en la hoja de Excel de la Comunidad de Madrid (impreso 1134FO1): es la que le pone el «identificador del CIE». Quedan en blanco, para que los completes: ${missing.join(", ")}. Van puestos el esquema TT y la conexión a la red de baja tensión (RBT), que es lo normal con suministro de la distribuidora: revísalos.${split ? " El nombre del titular se parte en nombre y dos apellidos: corrígelo si no es así." : ""} El sello de la EICI y la firma van aparte.`,
  };
}
