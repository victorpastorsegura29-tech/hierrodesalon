// Lo que falta en el expediente para que la memoria técnica de diseño (MTD) y
// el certificado de instalación (boletín, CIE) salgan completos: los datos
// que piden los impresos y que no salen del plano (titular, dirección,
// empresa instaladora, derivación individual...) y las mediciones de las
// pruebas, que solo pide el certificado.
//
// Función pura: no mira si los valores cumplen (eso lo hace calculo.ts), solo
// si están puestos. Cada dato dice en qué apartado del formulario está y con
// qué etiqueta, para llevar a quien lo rellena hasta el campo.

import { provinceFromPostalCode } from "./codigo-postal";
import type { FormSection } from "./calculo";
import type { Dossier } from "./tipos";

/** Documento que necesita el dato: la memoria (MTD) o el certificado (CIE). */
export type PaperworkDoc = "mtd" | "cie";

export interface MissingItem {
  /** Clave fija del dato: «holder.idNumber», «verification.insulation»... */
  key: string;
  /** Apartado del formulario en el que se escribe. */
  section: FormSection;
  /** Etiqueta del campo en ese apartado, para ponerle el foco; `null` si no hay un campo concreto. */
  field: string | null;
  /** Qué falta, en pocas palabras: «NIF del titular». */
  label: string;
  /** Documentos que lo piden. */
  docs: ReadonlyArray<PaperworkDoc>;
  /** Es una medición de las pruebas (se apunta en el acta de pruebas). */
  measurement?: boolean;
}

const BOTH: ReadonlyArray<PaperworkDoc> = ["mtd", "cie"];
const MTD: ReadonlyArray<PaperworkDoc> = ["mtd"];
const CIE: ReadonlyArray<PaperworkDoc> = ["cie"];

const empty = (value: string) => value.trim() === "";

export interface MissingOptions {
  /** La instalación precisa inspección inicial de un organismo de control (ITC-BT-05, apdo. 4.1): el certificado lleva su referencia. */
  inspectionRequired?: boolean;
}

/** Datos que faltan, en el orden del formulario. */
export function missingData(dossier: Dossier, options: MissingOptions = {}): MissingItem[] {
  const items: MissingItem[] = [];
  const add = (key: string, section: FormSection, field: string | null, label: string, docs: ReadonlyArray<PaperworkDoc>, measurement = false) =>
    items.push({ key, section, field, label, docs, ...(measurement ? { measurement } : {}) });
  const { holder, site, supply, installer, link, board, verification, signature } = dossier;

  // 1 · Comunidad: el impreso tiene que ser el de donde está la instalación
  const province = provinceFromPostalCode(site.postalCode);
  if (province && province.region !== dossier.region) {
    add("region", "tipo", "Comunidad autónoma", `Impreso de ${province.community} (la instalación está en ${province.name})`, BOTH);
  }
  if (supply.plannedPowerW === null) add("supply.plannedPowerW", "tipo", "Potencia prevista", "Potencia prevista", BOTH);

  // 2 · Titular
  if (empty(holder.name)) add("holder.name", "titular", "Apellidos y nombre o razón social", "Nombre del titular", BOTH);
  if (empty(holder.idNumber)) add("holder.idNumber", "titular", "NIF o NIE", "NIF del titular", BOTH);
  if (empty(holder.address)) add("holder.address", "titular", "Domicilio", "Domicilio del titular", BOTH);

  // 3 · Emplazamiento y suministro
  if (empty(site.address)) add("site.address", "emplazamiento", "Emplazamiento (calle, plaza y número)", "Dirección de la instalación", BOTH);
  if (empty(site.postalCode)) add("site.postalCode", "emplazamiento", "Código postal", "Código postal", BOTH);
  if (empty(site.town)) add("site.town", "emplazamiento", "Localidad", "Localidad", BOTH);
  if (empty(site.province)) add("site.province", "emplazamiento", "Provincia", "Provincia", BOTH);
  if (empty(supply.distributor)) add("supply.distributor", "emplazamiento", "Empresa distribuidora", "Empresa distribuidora", BOTH);

  // 4 · Empresa instaladora
  if (empty(installer.company) && empty(installer.installerName)) add("installer.company", "instalador", "Empresa instaladora", "Empresa instaladora", BOTH);
  if (empty(installer.companyId)) add("installer.companyId", "instalador", "NIF de la empresa", "NIF de la empresa instaladora", BOTH);
  if (empty(installer.registration)) add("installer.registration", "instalador", "N.º de empresa instaladora", "N.º de empresa instaladora", BOTH);
  if (empty(installer.installerName)) add("installer.installerName", "instalador", "Instalador que firma", "Instalador que firma", BOTH);
  if (empty(installer.installerId)) add("installer.installerId", "instalador", "NIF del instalador", "NIF del instalador", CIE);

  // 5 · Derivación individual y tierra
  if (link.di.lengthM === null) add("di.lengthM", "enlace", "Longitud", "Longitud de la derivación individual", BOTH);
  if (link.di.sectionMm2 === null) add("di.sectionMm2", "enlace", "Sección de fase", "Sección de la derivación individual", BOTH);
  if (empty(link.earth.electrode)) add("earth.electrode", "enlace", "Electrodo", "Electrodo de la puesta a tierra", MTD);

  // 6 y 7 · Cuadro y circuitos
  if (board.mainBreakerA === null) add("board.mainBreakerA", "cuadro", "Interruptor general (IGA)", "Interruptor general", BOTH);
  if (dossier.circuits.length === 0) add("circuits", "circuitos", null, "Circuitos", BOTH);

  // 9 · Mediciones de las pruebas (solo el certificado)
  if (verification.insulationMohm === null) add("verification.insulation", "verificaciones", "Resistencia de aislamiento", "Resistencia de aislamiento", CIE, true);
  if (verification.earthResistanceOhm === null) add("verification.earth", "verificaciones", "Resistencia de tierra medida", "Resistencia de tierra medida", CIE, true);
  if (!verification.rcdTripOk) add("verification.rcd", "verificaciones", "Los diferenciales disparan correctamente", "Prueba de los diferenciales", CIE, true);
  if (!verification.continuityOk) add("verification.continuity", "verificaciones", "Hay continuidad de los conductores de protección", "Continuidad de los conductores de protección", CIE, true);
  if (options.inspectionRequired && empty(verification.inspectionReference)) {
    add("verification.inspection", "verificaciones", "Certificado de inspección inicial (si procede)", "Certificado de la inspección inicial", CIE);
  }

  // 10 · Firma
  if (empty(signature.place)) add("signature.place", "firma", "Lugar de la firma", "Lugar de la firma", BOTH);
  if (empty(signature.date)) add("signature.date", "firma", "Fecha", "Fecha de la firma", BOTH);

  return items;
}

/** Lo que le falta a un documento. */
export function missingFor(items: ReadonlyArray<MissingItem>, doc: PaperworkDoc): MissingItem[] {
  return items.filter((item) => item.docs.includes(doc));
}
