// Certificado de instalación de Ceuta (Imp. Mod. IEDBT): escribe los datos del
// expediente sobre el modelo del Servicio de Industria y Energía (ver
// origen.ts), cada uno dentro de su casilla. Las casillas están medidas sobre
// el dibujo, porque el PDF no es un formulario.

import type { DossierResult } from "../../calculo";
import type { FieldTextOptions } from "../../pagina";
import type { Dossier, Line } from "../../tipos";
import { insulationText, kw, kw2, streetAddress } from "../comunes";
import { KIND_NAMES } from "../hojas";
import { cableLevel, certificateFile, checkCell, formWriter, insulationKohm, materialName, rcdColumns, sectionTriple, signatureParts, textCell, verificationRemarks, type CertificateResult, type Rect } from "../impreso";
import { CERT_CEUTA_FILES, CERT_CEUTA_SOURCE } from "./origen";

const t = (rect: Rect) => textCell(1, rect);
const c = (rect: Rect) => checkCell(1, rect);

export const CERT_CEUTA_CELLS = {
  /** «Instalación eléctrica en B.T. (a rellenar por la empresa instaladora)»: no trae cuadradito; la cruz va a la derecha de su recuadro. */
  installation: c([383, 183, 11, 11]),
  holderName: t([53, 228, 199, 16]),
  holderId: t([254, 228, 51, 16]),
  holderPhone: t([307, 228, 65, 16]),
  holderEmail: t([374, 228, 184, 16]),
  holderAddress: t([53, 254, 265, 16]),
  holderPostalCode: t([320, 254, 38, 16]),
  holderTown: t([360, 254, 92, 16]),
  holderProvince: t([454, 254, 104, 16]),
  siteStreet: t([53, 291, 259, 15]),
  siteNumber: t([314, 291, 44, 15]),
  siteFloor: t([494, 291, 31, 15]),
  siteDoor: t([527, 291, 31, 15]),
  siteTown: t([98, 308, 173, 11]),
  siteProvince: t([315, 308, 168, 11]),
  sitePostalCode: t([505, 308, 53, 11]),
  installationType: t([130, 320, 75, 11]),
  use: t([293, 320, 79, 11]),
  surface: t([432, 320, 40, 11]),
  workNew: c([55.6, 334.4, 7.2, 7.3]),
  workExtension: c([144.2, 334.4, 7.3, 7.3]),
  workModification: c([208.6, 334.4, 7.2, 7.3]),
  maxPower: t([367, 332, 51, 10]),
  cgpRated: t([140, 366, 25, 10]),
  lgaYes: c([174, 367.8, 7.2, 7.2]),
  lgaNo: c([215, 367.8, 7.2, 7.2]),
  lgaPower: t([231, 386, 86, 10]),
  lga: { level: t([390, 365.5, 168, 9]), insulation: t([404, 374, 154, 9]), material: t([403, 382.5, 155, 9]), section: t([486, 391, 72, 9]) },
  diPower: t([268, 401, 50, 10]),
  di: { level: t([390, 409.5, 168, 9]), insulation: t([404, 418, 154, 9]), material: t([403, 426.5, 155, 9]), section: t([486, 435, 72, 9]) },
  singlePhase: c([59.8, 423.8, 7.2, 7.3]),
  threePhase: c([132, 423.8, 7.2, 7.3]),
  voltage: t([222, 424, 96, 14]),
  distributor: t([143, 444.5, 414, 10]),
  rcdRated: t([129, 466, 83, 10]),
  rcdSensitivity: t([119, 474.5, 93, 10]),
  breakers: c([216.5, 466.8, 7.2, 7.2]),
  fuses: c([389.8, 466.8, 7.2, 7.2]),
  earth: t([172, 484.8, 135, 9.5]),
  insulation: t([496, 484.8, 62, 9.5]),
  inspection: t([53, 567, 132, 15]),
  company: t([328, 567, 230, 15]),
  installerName: t([53, 593, 303, 15]),
  registration: t([455, 593, 103, 15]),
  basic: c([109.6, 612.8, 7.2, 7.2]),
  specialist: c([192.2, 612.8, 7.2, 7.2]),
  modality: t([356, 611, 202, 11]),
  remarks: { ...t([53, 634, 279, 15]), multiline: true },
  day: t([84, 715, 27, 13]),
  month: t([126, 715, 79, 13]),
  year: t([228, 715, 24, 13]),
} as const;
const F = CERT_CEUTA_CELLS;

/** Modalidades de especialista, en números romanos (ITC-BT-03, apdo. 3.2). */
const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX"] as const;

/** Rellena el certificado de instalación eléctrica de Ceuta. */
export function buildCertificateCeuta(dossier: Dossier, result: DossierResult): CertificateResult {
  const { pages, overflow, put, cross } = formWriter(CERT_CEUTA_SOURCE.pages, 8);
  const centre: FieldTextOptions = { align: "center" };
  const { holder, site, supply, link, board, installer, verification } = dossier;

  cross(F.installation, true);

  // Titular
  put(F.holderName, "Titular", holder.name);
  put(F.holderId, "NIF del titular", holder.idNumber);
  put(F.holderPhone, "Teléfono del titular", holder.phone);
  put(F.holderEmail, "Correo del titular", holder.email);
  put(F.holderAddress, "Domicilio del titular", holder.address);
  put(F.holderPostalCode, "Código postal del titular", holder.postalCode);
  put(F.holderTown, "Municipio del titular", holder.town);
  put(F.holderProvince, "Provincia del titular", holder.province);

  // Datos de la instalación
  const address = streetAddress(site.address);
  put(F.siteStreet, "Emplazamiento", [address.streetType, address.street].filter(Boolean).join(" "));
  put(F.siteNumber, "Número", address.number, centre);
  put(F.siteFloor, "Piso", address.floor, centre);
  put(F.siteDoor, "Puerta", address.door, centre);
  put(F.siteTown, "Localidad", site.town);
  put(F.siteProvince, "Provincia", site.province);
  put(F.sitePostalCode, "Código postal", site.postalCode);
  const kindName = dossier.kind === "garageForced" || dossier.kind === "garageNatural" ? "Garaje" : KIND_NAMES[dossier.kind];
  put(F.installationType, "Tipo de instalación", kindName);
  put(F.use, "Uso", dossier.site.use.trim() || kindName);
  put(F.surface, "Superficie", site.surfaceM2);
  cross(F.workNew, dossier.work === "new");
  cross(F.workExtension, dossier.work === "extension");
  cross(F.workModification, dossier.work === "modification");
  const maxKw = kw2(result.maxAdmissiblePowerW);
  put(F.maxPower, "Potencia máxima admisible", maxKw ? `${maxKw} kW` : "");

  // Características generales
  if (link.cgp.present) put(F.cgpRated, "Caja general: intensidad nominal", link.cgp.ratedA);
  cross(link.lga.present ? F.lgaYes : F.lgaNo, true);
  const conductor = (fields: typeof F.lga, line: Line, label: string) => {
    if (line.sectionMm2 === null) return;
    put(fields.level, `${label}: nivel de aislamiento`, cableLevel(line.cable));
    put(fields.insulation, `${label}: material de aislamiento`, insulationText(line));
    put(fields.material, `${label}: material del conductor`, materialName(line));
    put(fields.section, `${label}: sección`, sectionTriple(line));
  };
  if (link.lga.present) {
    put(F.lgaPower, "Línea general: potencia", kw(link.lga.powerW));
    conductor(F.lga, link.lga, "Línea general");
  }
  put(F.diPower, "Derivación individual: potencia", kw(result.diPowerW));
  conductor(F.di, link.di, "Derivación individual");
  const singlePhase = supply.lineType === "singlePhase";
  cross(F.singlePhase, singlePhase);
  cross(F.threePhase, !singlePhase);
  put(F.voltage, "Tensión de suministro", singlePhase ? "230" : "3x230/400", centre);
  put(F.distributor, "Empresa distribuidora", supply.distributor);
  const rcds = rcdColumns(board);
  put(F.rcdRated, "Diferenciales: intensidad nominal", rcds.rated ? `${rcds.rated} A` : "");
  put(F.rcdSensitivity, "Diferenciales: sensibilidad", rcds.sensitivity);
  cross(F.breakers, board.mainBreakerA !== null || dossier.circuits.some((circuit) => circuit.protectionA !== null));
  // Los fusibles de la caja protegen la línea general: también cuentan si la caja ya estaba
  cross(F.fuses, ((link.cgp.present || link.lga.present) && link.cgp.fuseA !== null) || link.di.protectionA !== null);
  put(F.earth, "Resistencia de puesta a tierra", verification.earthResistanceOhm);
  put(F.insulation, "Resistencia de aislamiento", insulationKohm(dossier));

  // Verificación e inspección
  put(F.inspection, "Referencia de la inspección inicial", verification.inspectionReference);
  put(F.company, "Empresa instaladora", installer.company);
  put(F.installerName, "Titular del certificado de cualificación", installer.installerName);
  put(F.registration, "N.º de registro", installer.registration);
  const specialist = installer.category === "IBTE";
  cross(F.basic, !specialist);
  cross(F.specialist, specialist);
  if (specialist) put(F.modality, "Modalidad", installer.specialities.map((item) => ROMAN[item - 1]).filter(Boolean).join(", "));
  put(F.remarks, "Observaciones", verificationRemarks(dossier).join(" "), { size: 7 });

  // Fecha: el lugar, «Ceuta», viene impreso
  const signature = signatureParts(dossier);
  put(F.day, "Día", signature.day, centre);
  put(F.month, "Mes", signature.month, centre);
  put(F.year, "Año", signature.year.slice(2));

  return {
    file: certificateFile("Ceuta", pages, CERT_CEUTA_SOURCE.pageSize, CERT_CEUTA_FILES),
    overflow,
    blanks: `Es el modelo de la Ciudad que publica e-distribución: antes de presentarlo, confirma en el Servicio de Industria y Energía que sigue siendo el suyo. Quedan en blanco, para que los completes: el bloque, el portal y la escalera, los metros lineales, la potencia a contratar, el director de obra (solo con proyecto), el organismo de control, su n.º de notificación y la fecha de la inspección (si la hubo), tu n.º de certificado de cualificación, el CAU de autoconsumo, el n.º de proyecto y las casillas de la acometida cedida a la distribuidora. La casilla «El titular del certificado… certifica» la marcas tú al firmar. La resistencia de aislamiento va en kilohmios (kΩ): en el impreso, los símbolos Ω y kΩ salen como «?» y «K?», así viene el original. La firma y el sello van a mano.`,
  };
}
