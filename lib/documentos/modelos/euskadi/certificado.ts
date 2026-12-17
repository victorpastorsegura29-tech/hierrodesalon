// Certificado de instalación eléctrica en baja tensión del País Vasco: escribe
// los datos del expediente sobre el modelo oficial del Gobierno Vasco (ver
// origen.ts), cada uno dentro de su casilla.
//
// Es una sola hoja: titular, empresa distribuidora, empresa instaladora,
// características de la instalación, suministro normal y complementario,
// instalaciones agrupadas (edificios completos), resistencia de tierra,
// superficie, puntos de recarga, plazas de garaje, la declaración de
// certificación, observaciones y firma. El sello y la firma los pone el
// instalador a mano.

import { formatCompact } from "@/lib/formato";
import type { DossierResult } from "../../calculo";
import { fieldCross, fieldText, type DocFile, type FieldTextOptions, type FormField, type OverflowNote, type PageItem } from "../../pagina";
import type { Dossier } from "../../tipos";
import { splitAddress } from "../comunes";
import { KIND_NAMES } from "../hojas";
import { CERT_EUSKADI_FIELDS as F } from "./cert-campos";
import { euskadiUseCode } from "./mtd";
import { CERT_EUSKADI_FILES, CERT_EUSKADI_SOURCE } from "./origen";

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

/** Casillas del impreso con un nombre que se entienda (el PDF las llama como el rótulo de al lado). */
export const CERT_CELLS = {
  holderName: F["APELLIDOS Y NOMBRE O RAZÓN SOCIAL"],
  holderId: F["CIF"],
  holderAddress: F["DOMICILIO calle o plaza y número"],
  holderPhone: F["TELÉFONO"],
  holderLocality: F["LOCALIDAD"],
  holderMunicipality: F["MUNICIPIO"],
  holderTerritory: F["TERRITORIO HISTÓRICO"],
  holderPostalCode: F["CP"],
  distributor: F["EMPRESA SUMINISTRADORA"],
  company: F["APELLIDOS Y NOMBRE O RAZÓN SOCIAL EMPRESA"],
  /** N.º de empresa: «__/EIBT/__», delante y detrás de «/EIBT/». */
  companyPrefix: F["Texto2"],
  companySuffix: F["N de EMPRESA"],
  installerName: F["NOMBRE DEL INSTALADOR"],
  street: F["EMPLAZAMIENTO calle o plaza"],
  number: F["Portal"],
  floor: F["Piso"],
  door: F["Puerta"],
  siteLocality: F["LOCALIDAD_2"],
  siteMunicipality: F["MUNICIPIO_2"],
  sitePostalCode: F["CP_2"],
  siteTerritory: F["TERRITORIO HISTÓRICO_2"],
  useCode: F["CODIGO Y TIPO DE INSTALACIÓN según tablaRow1"],
  useName: F["CODIGO Y TIPO DE INSTALACIÓN según tablaRow1_2"],
  threePhase: F["400230"],
  singlePhase: F["230"],
  installedKw: F["POTENCIA INSTALADA kW"],
  earthOhm: F["fill_58"],
  publicSurface: F["SUPERFICIE para pública"],
  parkingSpaces: F["N PLAZAS DE GARAJE"],
  /** El hueco antes de «CERTIFICA haber ejecutado esta instalación...»: quién certifica. */
  certifies: F["instalación de acuerdo con las prescripciones del Reglamento Electrotécnico para Baja Tensión y las instrucciones técnicas y demás"],
  remarks: F["OBSERVACIONES Ver documento adjunto"],
  place: F["En"],
  day: F["Texto1"],
  month: F["de"],
  year: F["de_2"],
} satisfies Record<string, FormField>;

export interface CertificateEuskadiResult {
  file: DocFile;
  overflow: OverflowNote[];
}

/** Rellena el modelo vasco del certificado de instalación eléctrica en baja tensión. */
export function buildCertificateEuskadi(dossier: Dossier, result: DossierResult): CertificateEuskadiResult {
  const items: PageItem[] = [];
  const overflow: OverflowNote[] = [];
  const put = (field: FormField, label: string, value: string | number | null, options?: FieldTextOptions) => {
    const textValue = typeof value === "number" ? formatCompact(value) : (value ?? "");
    if (!textValue.trim()) return;
    const drawn = fieldText(field, textValue, { size: 8.5, ...options });
    items.push(...drawn.items);
    if (drawn.truncated) overflow.push({ field: label, text: textValue });
  };
  const centre: FieldTextOptions = { align: "center" };
  const right: FieldTextOptions = { align: "right" };
  const { holder, site, supply, installer, verification } = dossier;

  // Titular (el nombre o la razón social entero: los apellidos no se separan)
  put(CERT_CELLS.holderName, "Titular", holder.name);
  put(CERT_CELLS.holderId, "NIF del titular", holder.idNumber, centre);
  put(CERT_CELLS.holderAddress, "Domicilio del titular", holder.address);
  put(CERT_CELLS.holderPhone, "Teléfono del titular", holder.phone, centre);
  put(CERT_CELLS.holderLocality, "Localidad del titular", holder.town);
  put(CERT_CELLS.holderMunicipality, "Municipio del titular", holder.town);
  put(CERT_CELLS.holderTerritory, "Territorio histórico del titular", holder.province);
  put(CERT_CELLS.holderPostalCode, "Código postal del titular", holder.postalCode, centre);

  put(CERT_CELLS.distributor, "Empresa suministradora", supply.distributor);

  // Empresa instaladora: el número «48/EIBT/1234» se parte alrededor de «/EIBT/», que ya está impreso
  put(CERT_CELLS.company, "Empresa instaladora", installer.company);
  const registration = /^\s*(\w{1,3})\s*\/\s*EIBT\s*\/\s*(\w+)\s*$/i.exec(installer.registration);
  put(CERT_CELLS.companyPrefix, "N.º de empresa", registration ? registration[1] : "", centre);
  put(CERT_CELLS.companySuffix, "N.º de empresa", registration ? registration[2] : installer.registration, centre);
  put(CERT_CELLS.installerName, "Instalador", installer.installerName);

  // Características de la instalación
  const address = splitAddress(site.address);
  put(CERT_CELLS.street, "Emplazamiento", address.street);
  put(CERT_CELLS.number, "Portal", address.number, centre);
  put(CERT_CELLS.floor, "Piso", address.floor, centre);
  put(CERT_CELLS.door, "Puerta", address.door, centre);
  put(CERT_CELLS.siteLocality, "Localidad", site.town);
  put(CERT_CELLS.siteMunicipality, "Municipio", site.town);
  put(CERT_CELLS.sitePostalCode, "Código postal", site.postalCode, centre);
  put(CERT_CELLS.siteTerritory, "Territorio histórico", site.province);
  put(CERT_CELLS.useCode, "Código de la instalación", euskadiUseCode(dossier), centre);
  put(CERT_CELLS.useName, "Tipo de instalación", site.use.trim() || KIND_NAMES[dossier.kind]);
  items.push(...fieldCross(supply.lineType === "singlePhase" ? CERT_CELLS.singlePhase : CERT_CELLS.threePhase));

  // Suministro normal
  put(CERT_CELLS.installedKw, "Potencia instalada", result.installedPowerW > 0 ? formatCompact(result.installedPowerW / 1000, 3) : "", right);

  // Resistencia de la tierra medida, superficie (solo pública concurrencia) y plazas (solo garajes)
  put(CERT_CELLS.earthOhm, "Resistencia de tierra", verification.earthResistanceOhm, centre);
  if (dossier.kind === "publicPremises") put(CERT_CELLS.publicSurface, "Superficie", site.surfaceM2, centre);
  if (dossier.kind === "garageForced" || dossier.kind === "garageNatural") put(CERT_CELLS.parkingSpaces, "Plazas de garaje", site.parkingSpaces, centre);

  // Quién certifica: la empresa instaladora (o el instalador, si no hay empresa)
  put(CERT_CELLS.certifies, "Quién certifica", installer.company.trim() || installer.installerName, { size: 10 });

  // Observaciones: las medidas que el impreso no pide en casillas y las notas del instalador
  const remarks = [
    verification.insulationMohm !== null ? `Resistencia de aislamiento medida: ${formatCompact(verification.insulationMohm)} MΩ.` : "",
    verification.inspectionReference.trim() ? `Inspección inicial: ${verification.inspectionReference.trim()}.` : "",
    verification.notes.trim(),
  ].filter(Boolean);
  put(CERT_CELLS.remarks, "Observaciones", remarks.join(" "));

  // Lugar y fecha
  const [year, month, day] = dossier.signature.date.split("-");
  put(CERT_CELLS.place, "Lugar", dossier.signature.place, centre);
  put(CERT_CELLS.day, "Día", day ? String(Number(day)) : "", centre);
  put(CERT_CELLS.month, "Mes", MONTHS[Number(month) - 1] ?? "", centre);
  put(CERT_CELLS.year, "Año", year ?? "", centre);

  const size = CERT_EUSKADI_SOURCE.pageSize;
  return {
    file: {
      title: "Certificado de instalación eléctrica (País Vasco)",
      fileName: "certificado-de-instalacion",
      pages: [{ label: "Certificado de instalación eléctrica en baja tensión", width: size.width, height: size.height, items, template: { pdf: CERT_EUSKADI_FILES.pdf, pageIndex: 0, image: CERT_EUSKADI_FILES.image(1) } }],
    },
    overflow,
  };
}
