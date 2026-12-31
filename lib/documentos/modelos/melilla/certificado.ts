// Certificado de instalación de Melilla (R.D. 842/2002, ID 0319-08): escribe
// los datos del expediente sobre el modelo de la Ciudad Autónoma (ver
// origen.ts), cada uno dentro de su casilla.

import type { DossierResult } from "../../calculo";
import type { FieldTextOptions } from "../../pagina";
import type { Dossier } from "../../tipos";
import { kw2, num, streetAddress } from "../comunes";
import { certificateFile, checkCell, formWriter, sectionTriple, siteUse, textCell, verificationRemarks, type CertificateResult, type Rect } from "../impreso";
import { cupsTail, installationType, materialOption, workReason } from "./casillas";
import { CERT_MELILLA_FILES, CERT_MELILLA_SOURCE } from "./origen";

const t = (rect: Rect) => textCell(1, rect);
const c = (rect: Rect) => checkCell(1, rect);

export const CERT_MELILLA_CELLS = {
  holderName: t([33, 145, 439, 11]),
  holderId: t([474, 145, 83, 11]),
  holder: { type: t([33, 168, 57, 11]), street: t([92, 168, 317, 11]), number: t([411, 168, 30, 11]), floor: t([443, 168, 26, 11]), door: t([499, 168, 23, 11]) },
  holderTown: t([33, 190, 131, 12]),
  holderPhone: t([166, 190, 182, 12]),
  holderEmail: t([350, 190, 207, 12]),
  site: { type: t([33, 233, 57, 11]), street: t([92, 233, 317, 11]), number: t([411, 233, 30, 11]), floor: t([443, 233, 26, 11]), door: t([499, 233, 23, 11]) },
  cadastral: t([140, 250, 126, 13]),
  postalCode: t([520, 250, 37, 13]),
  installationType: t([119, 287.5, 98, 11]),
  use: { ...t([219, 298, 147, 19]), multiline: true },
  surface: t([368, 298, 73, 13]),
  capacity: t([443, 298, 114, 13]),
  reason: t([341, 320.5, 216, 11]),
  maxPower: t([91, 351.5, 138, 11]),
  voltage: t([471, 351.5, 86, 11]),
  phase: t([231, 366.5, 32, 11]),
  neutral: t([267, 366.5, 31, 11]),
  protective: t([303, 366.5, 40, 11]),
  material: t([458, 367, 99, 11]),
  cups: t([357, 385, 200, 11]),
  installerName: t([33, 456, 298, 12]),
  installerId: t([474, 456, 83, 12]),
  company: t([33, 479, 298, 12]),
  registration: t([333, 479, 139, 12]),
  companyId: t([474, 479, 83, 12]),
  companyAddress: t([33, 502, 298, 11]),
  companyTown: t([333, 502, 111, 11]),
  companyPhone: t([474, 502, 83, 11]),
  basic: c([43.7, 516.9, 6.7, 6.7]),
  specialist: c([178, 516.9, 6.7, 6.7]),
  inspection: t([294, 584, 263, 11]),
  earth: t([33, 607, 258, 11]),
  diLength: t([294, 607, 263, 11]),
  remarks: { ...t([33, 630, 524, 27]), multiline: true },
} as const;
const F = CERT_MELILLA_CELLS;

/** Rellena el certificado de instalación eléctrica de Melilla. */
export function buildCertificateMelilla(dossier: Dossier, result: DossierResult): CertificateResult {
  const { pages, overflow, put, cross } = formWriter(CERT_MELILLA_SOURCE.pages, 8);
  const centre: FieldTextOptions = { align: "center" };
  const { holder, site, supply, link, installer, verification } = dossier;
  const address = (fields: typeof F.holder, value: string, label: string) => {
    const parts = streetAddress(value);
    put(fields.type, `${label}: tipo de vía`, parts.streetType);
    put(fields.street, `${label}: vía`, parts.street);
    put(fields.number, `${label}: número`, parts.number, centre);
    put(fields.floor, `${label}: piso`, parts.floor, centre);
    put(fields.door, `${label}: puerta`, parts.door, centre);
  };

  // Titular y emplazamiento
  put(F.holderName, "Titular", holder.name);
  put(F.holderId, "NIF del titular", holder.idNumber);
  address(F.holder, holder.address, "Titular");
  put(F.holderTown, "Localidad del titular", holder.town);
  put(F.holderPhone, "Teléfono del titular", holder.phone);
  put(F.holderEmail, "Correo del titular", holder.email);
  address(F.site, site.address, "Emplazamiento");
  put(F.cadastral, "Referencia catastral", site.cadastralRef);
  put(F.postalCode, "Código postal", site.postalCode);

  // Características generales
  put(F.installationType, "Tipo de instalación", installationType(dossier));
  put(F.use, "Uso", siteUse(dossier), { valign: "top" });
  put(F.surface, "Superficie", site.surfaceM2);
  if (dossier.kind === "publicPremises") put(F.capacity, "Aforo", site.capacity);
  put(F.reason, "Motivo", workReason(dossier.work));
  put(F.maxPower, "Potencia máxima admisible", kw2(result.maxAdmissiblePowerW), centre);
  put(F.voltage, "Tensión de suministro", supply.lineType === "singlePhase" ? "230" : "230/400", centre);
  if (link.di.sectionMm2 !== null) {
    const [phase, neutral, protective] = sectionTriple(link.di).split("/");
    put(F.phase, "Derivación individual: fase", phase, centre);
    put(F.neutral, "Derivación individual: neutro", neutral, centre);
    put(F.protective, "Derivación individual: protección", protective, centre);
    put(F.material, "Derivación individual: material", materialOption(link.di));
  }
  put(F.cups, "CUPS", cupsTail(supply.cups));

  // Verificación e inspección
  put(F.installerName, "Instalador", installer.installerName);
  put(F.installerId, "NIF del instalador", installer.installerId);
  put(F.company, "Empresa instaladora", installer.company);
  put(F.registration, "N.º de empresa instaladora", installer.registration);
  put(F.companyId, "NIF de la empresa", installer.companyId);
  put(F.companyAddress, "Domicilio de la empresa", installer.address);
  put(F.companyTown, "Localidad de la empresa", installer.town);
  put(F.companyPhone, "Teléfono de la empresa", installer.phone);
  cross(F.basic, installer.category === "IBTB");
  cross(F.specialist, installer.category === "IBTE");
  put(F.inspection, "Inspección inicial", verification.inspectionReference);
  put(F.earth, "Resistencia de puesta a tierra", verification.earthResistanceOhm);
  put(F.diLength, "Longitud de la derivación individual", num(link.di.lengthM));
  put(F.remarks, "Observaciones", verificationRemarks(dossier, { insulation: true }).join(" "), { size: 7.5, valign: "top" });

  return {
    file: certificateFile("Melilla", pages, CERT_MELILLA_SOURCE.pageSize, CERT_MELILLA_FILES),
    overflow,
    blanks: `Quedan en blanco, para que los completes: la escalera y el local, las coordenadas, ${dossier.work === "new" ? "" : "la potencia ampliada o modificada y la original, "}la potencia para contratar con maxímetro y la no interrumpible, tu n.º de instalador, el código postal de la empresa, el director de obra (solo con proyecto), el organismo de control (si hubo inspección) y la casilla «Certificado no válido para contratación».${supply.cups.trim() && !cupsTail(supply.cups) ? " El CUPS del impreso empieza por ES0134 y el tuyo no: escríbelo tú." : ""} La resistencia de aislamiento medida va en «Observaciones». Se presenta con la «Comunicación de puesta en servicio BT», que es otro impreso de la Ciudad Autónoma. La firma es digital.`,
  };
}
