// Casillas de la memoria extremeña con nombre: el formulario de la Junta las
// llama «TextField1», «RadioButtonList»... repetidas (ver mtd-campos.ts,
// generado del propio PDF). Aquí se dice qué es cada una, mirando dónde cae
// sobre el dibujo del impreso.

import type { FormField } from "../../pagina";
import { MTD_EXTREMADURA_FIELDS as F } from "./mtd-campos";

type Name = keyof typeof F;

/**
 * Filas de una tabla: las casillas de una zona de la hoja, de arriba abajo y
 * de izquierda a derecha. En el formulario no están ni alineadas ni en orden.
 */
function tableRows(page: number, top: number, bottom: number, columns: number): FormField[][] {
  const fields = (Object.values(F) as FormField[])
    .filter((field) => field.page === page && field.kind === "text" && field.y >= top && field.y + field.h <= bottom)
    .sort((a, b) => a.y + a.h / 2 - (b.y + b.h / 2));
  const rows: FormField[][] = [];
  for (let index = 0; index < fields.length; index += columns) rows.push(fields.slice(index, index + columns).sort((a, b) => a.x - b.x));
  return rows;
}

const at = <K extends Name>(name: K) => F[name];

/** Hoja 1: titular, redactor, instalación y receptores. */
export const P1 = {
  holderName: at("TextField1@1.1"),
  holderId: at("TextField1@1.2"),
  holderAddress: at("TextField1@1.3"),
  holderPostalCode: at("TextField1@1.4"),
  holderTown: at("TextField1@1.5"),
  holderProvince: at("TextField1@1.6"),
  holderEmail: at("TextField1@1.7"),
  holderPhone: at("TextField1@1.8"),
  byInstaller: at("CheckBox1#1.1"),
  byDesigner: at("CheckBox1#1.2"),
  authorName: at("TextField1@1.10"),
  authorId: at("TextField1@1.9"),
  authorAddress: at("TextField1@1.11"),
  authorPhone: at("TextField1@1.12"),
  authorTown: at("TextField1@1.13"),
  authorEmail: at("TextField1@1.15"),
  authorNumber: at("TextField1@1.17"),
  authorCategory: at("TextField1@1.18"),
  siteAddress: at("TextField1@1.19"),
  siteTown: at("TextField1@1.21"),
  siteProvince: at("TextField1@1.20"),
  sitePostalCode: at("TextField1@1.22"),
  use: at("TextField1@1.25"),
  surface: at("TextField1@1.23"),
  capacity: at("TextField1@1.26"),
  installationType: at("TextField1@1.24"),
  workNew: at("RadioButtonList#1.1"),
  workExtension: at("RadioButtonList#2.1"),
  workModification: at("RadioButtonList#3.1"),
  /** 17 filas: unidades, alumbrado y su potencia; unidades, fuerza y su potencia. */
  receivers: tableRows(1, 499, 670, 6),
  totalLighting: at("TextField1@1.129"),
  totalPower: at("TextField1@1.130"),
  total: at("TextField1@1.131"),
} as const;

/** Hoja 2: vivienda unifamiliar y servicios generales de un edificio. */
export const P2 = {
  basic: at("RadioButtonList#1.2"),
  high: at("RadioButtonList#2.2"),
  powerKw: at("TextField1@2.1"),
  climateYes: at("RadioButtonList#1.4"),
  climateNo: at("RadioButtonList#2.4"),
  /** Servicios generales, en el orden del impreso (el alumbrado común no lleva unidades). */
  services: {
    heat: { count: at("TextField1@2.35"), total: at("TextField1@2.36") },
    cold: { count: at("TextField1@2.37"), total: at("TextField1@2.38") },
    lifts: { count: at("TextField1@2.39"), total: at("TextField1@2.40") },
    hoists: { count: at("TextField1@2.41"), total: at("TextField1@2.42") },
    lighting: { count: null, total: at("TextField1@2.43") },
    garage: { count: null, total: at("TextField1@2.46") },
    pumps: { count: at("TextField1@2.47"), total: at("TextField1@2.48") },
    others: { count: at("TextField1@2.49"), total: at("TextField1@2.51") },
  },
  servicesTotal: at("TextField1@2.52"),
} as const;

/** Hoja 3: memoria descriptiva (las ampliaciones de edificios no se rellenan). */
export const P3 = {
  distributor: at("TextField2"),
  connection: at("TextField1@3.16"),
  singlePhase: at("RadioButtonList#1.27"),
  threePhase: at("RadioButtonList#2.27"),
  voltage: at("TextField1@3.18"),
  powerKw: at("TextField1@3.19"),
  cgpBaseA: at("TextField1@3.21"),
  cgpFuseA: at("TextField1@3.22"),
  lgaSystem: at("TextField1@3.29"),
  lgaConductor: at("TextField1@3.26"),
  lgaSection: at("TextField1@3.27"),
  lgaInsulation: at("TextField1@3.28"),
  diSystem: at("TextField1@3.39"),
  diConductor: at("TextField1@3.34"),
  diRated: at("TextField1@3.35"),
  diSection: at("TextField1@3.36"),
  diInsulation: at("TextField1@3.37"),
  diFuseA: at("TextField1@3.38"),
  metersIndividual: at("CheckBox1#1.13"),
  metersTogether: at("CheckBox1#1.14"),
  metersApart: at("CheckBox1#1.15"),
  metersSwitchA: at("TextField1@3.40"),
  mainBreakerA: at("TextField1@3.43"),
  mainBreakingKa: at("TextField1@3.44"),
  surge: at("TextField1@3.41"),
  rcd10: at("RadioButtonList#1.29"),
  rcd30: at("RadioButtonList#2.29"),
  rcd300: at("RadioButtonList#3.2"),
  rcdOther: at("RadioButtonList#4"),
  rcdOtherText: at("TextField1@3.45"),
  breakers: at("RadioButtonList#1.28"),
  fuses: at("RadioButtonList#2.28"),
  indirectContacts: at("Texto1"),
  electrode: at("TextField1@3.48"),
  earthConductor: at("TextField1@3.46"),
  earthOhm: at("TextField1@3.47"),
} as const;

/** Hoja 4: aclaraciones. Hoja 5: cálculos. Hoja 6: unifilar. Hoja 7: croquis, lugar y fecha. */
export const P4 = { notes: at("TextField1@4") } as const;
export const P5 = {
  /** 22 filas de 15 columnas (ver CALC). */
  rows: tableRows(5, 97, 340, 15),
  remarks: at("Observaciones"),
} as const;
export const P6 = { unifilar: at("TextField1@6") } as const;
export const P7 = { layout: at("TextField1@7.1"), place: at("TextField1@7.2"), date: at("DateField1") } as const;

/** Columnas de la tabla de cálculos de la hoja 5. */
export const CALC = { name: 0, phases: 1, voltage: 2, powerW: 3, factor: 4, designW: 5, length: 6, current: 7, section: 8, drop: 9, limit: 10, density: 11, conduit: 12, breakerA: 13, rcdMa: 14 } as const;

/** «Página número _ de _» de cada hoja. */
export const PAGE_NUMBERS: ReadonlyArray<{ number: FormField; total: FormField }> = [
  { number: at("NumericField2@1"), total: at("NumericField1@1") },
  { number: at("NumericField2@2.9"), total: at("NumericField1@2.2") },
  { number: at("NumericField2@3"), total: at("NumericField1@3") },
  { number: at("NumericField2@4"), total: at("NumericField1@4") },
  { number: at("NumericField2@5"), total: at("NumericField1@5") },
  { number: at("NumericField2@6"), total: at("NumericField1@6") },
  { number: at("NumericField2@7"), total: at("NumericField1@7") },
];
