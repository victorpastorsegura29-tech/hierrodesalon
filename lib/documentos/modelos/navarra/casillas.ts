// Casillas del impreso navarro con nombre: el formulario del Gobierno de
// Navarra llama a sus casillas «Texto17», «Cuadro combinado44»... y algunos
// nombres no corresponden a lo que hay al lado (la casilla «Unidad funcional
// de mando SN» está en «N.º de electrodos», por ejemplo). Aquí se dice qué es
// cada una mirando dónde cae sobre el dibujo del impreso (ver mtd-campos.ts,
// generado del propio PDF). Las tablas de cálculo de las hojas 3 y 4 tienen
// casillas sin nombre útil: se arman por su posición, fila a fila.

import type { FormField } from "../../pagina";
import { MTD_NAVARRA_FIELDS as F } from "./mtd-campos";

/** Hoja 1: emplazamiento, instalación, características eléctricas, enlace, tierra, empresas y firma. */
export const P1 = {
  // Emplazamiento
  address: F["Dirección"],
  town: F.Localidad,
  postalCode: F.CP,
  cups: F.CUPS,
  // Instalación (desplegables del impreso)
  work: F["Cuadro combinado4"],
  establishment: F["Cuadro combinado7"],
  category: F["Cuadro combinado5"],
  buildingClass: F["Cuadro combinado8"],
  // La casilla del impreso pasa por encima de su «(Carpintería, textil, bar,…)»: se escribe hasta donde empieza
  use: { ...F.Texto14, w: 120 },
  grade: F["Cuadro combinado13"],
  // Características eléctricas principales
  supplyAt: F["Cuadro combinado15"],
  earthingSystem: F["Cuadro combinado16"],
  cgpFuseBuildingA: F.Texto17,
  mainSwitchBuildingA: F.Texto18,
  cgpFuseA: F.Texto19,
  mainBreakerA: F.Texto42,
  mainRcdA: F.Texto21,
  mainRcdMa: F.Texto39,
  rcd1A: F.Texto22,
  rcd1Ma: F.Texto23,
  rcd2A: F.Texto24,
  rcd2Ma: F.Texto25,
  lgaCable: F.Texto28,
  lgaConductors: F.Texto29,
  diCable: F.Texto31,
  diConductors: F.Texto30,
  maxAdmissibleKw: F.Texto33,
  surge: F["Cuadro combinado34"],
  surgeCategory: F["Cuadro combinado35"],
  surgeSituation: F["Cuadro combinado37"],
  voltage: F["Cuadro combinado38"],
  earthResistance: F.Texto40,
  // Características complementarias
  serviceType: F["Cuadro combinado43@1.1"],
  linkScheme: F["Cuadro combinado44"],
  cpmType: F["Tipo caja de protección y medida"],
  cgpType: F.Texto45,
  lgaDropPercent: F.Texto46,
  lgaSystem: F["Cuadro combinado47"],
  diSystem: F["Cuadro combinado48"],
  diDropPercent: F["Caída de tensión"],
  metersPlace: F["Cuadro combinado49"],
  metersLayout: F["Cuadro combinado50"],
  metersIp: F.Texto52,
  metersIk: F.Texto53,
  metersCount: F["N contadores"],
  metersConcentrated: F["Cuadro combinado51"],
  extinguisher: F["Cuadro combinado41"],
  electrodes: F["Unidad funcional  de mando SN"],
  electrodeSize: F["de telecomunicaciones SN"],
  electrodeType: F["Cuadro combinado61"],
  earthConductorType: F.Tipo,
  earthConductorSection: F["Sección"],
  equipotentialSection: F.Texto54,
  distributor: F["EMPRESA SUMINISTRADORA"],
  // Empresa instaladora e instalador habilitado
  company: F["NombreRazón social"],
  companyId: F.NIFCIF,
  companyRegistration: F.RII,
  installerFirstName: F.Nombre,
  installerSurnames: F.Apellidos,
  installerId: F.DNI,
  // «En ____ . a __ de ______ de 20__»
  place: F.Texto57,
  day: F.Texto58,
  month: F.Texto59,
  year: F["En  a de de 20"],
} as const;

/** Hoja 2: memoria (un recuadro). */
export const P2 = { memory: F.Texto60 } as const;

/** Separación de las rayas de las tablas de cálculo de las hojas 3 y 4, en puntos. */
const GRID_STEP = 12.5;
const GRID_ROWS = 18;

/** Fila de la «Tabla resumen de cálculo» (hojas 3 y 4), con sus diez columnas en orden. */
export interface CalcRow {
  name: FormField;
  powerW: FormField;
  voltageV: FormField;
  lengthM: FormField;
  conductors: FormField;
  currentA: FormField;
  ampacityA: FormField;
  dropPercent: FormField;
  totalDropPercent: FormField;
  protectionA: FormField;
}

/**
 * Filas de una tabla de cálculo: las casillas de la hoja `page` entre `top` y
 * `bottom` (en puntos desde arriba), agrupadas por altura y ordenadas de
 * izquierda a derecha. Las casillas del formulario no siguen bien las rayas
 * impresas (se van desviando fila a fila), así que de ellas solo se toman las
 * columnas: la altura de cada fila es la de las rayas del impreso, que
 * empiezan en `gridTop` y van cada 12,5 puntos (medidas en el PDF). Las dos
 * tablas impresas tienen 18 filas (en la hoja 4 el formulario trae 19 filas
 * de casillas: la última cae fuera de la tabla y no se usa). Falla al cargar
 * si alguna fila no tiene diez columnas.
 */
function calcRows(page: number, top: number, bottom: number, gridTop: number): CalcRow[] {
  const cells = Object.values(F as Record<string, FormField>).filter((field) => field.page === page && field.kind === "text" && field.y >= top && field.y <= bottom && field.h < 14);
  const rows: FormField[][] = [];
  for (const cell of [...cells].sort((a, b) => a.y - b.y)) {
    const row = rows.find((candidate) => Math.abs(candidate[0].y - cell.y) < 2);
    if (row) row.push(cell);
    else rows.push([cell]);
  }
  return rows.slice(0, GRID_ROWS).map((row, index) => {
    if (row.length !== 10) throw new Error(`Hoja ${page} del impreso navarro: la fila ${index + 1} de cálculo tiene ${row.length} casillas`);
    const y = gridTop + index * GRID_STEP + 0.6;
    const [name, powerW, voltageV, lengthM, conductors, currentA, ampacityA, dropPercent, totalDropPercent, protectionA] = [...row]
      .sort((a, b) => a.x - b.x)
      .map((cell) => ({ ...cell, y, h: GRID_STEP - 1.2 }));
    return { name, powerW, voltageV, lengthM, conductors, currentA, ampacityA, dropPercent, totalDropPercent, protectionA };
  });
}

/** Hoja 3: previsión de carga de viviendas, servicios generales y garajes, y tabla resumen de cálculo. */
export const P3 = {
  grade: F["Cuadro combinado62"],
  plannedW: F.Texto63,
  /** Casillas C1 a C12 de «Circuitos». */
  circuits: [F.C1, F.C2, F.C3, F.C4, F.C5, F.C6, F.C7, F.C8, F.C9, F.C10, F.C11, F.C12],
  servicesW: F.Texto72,
  liftsW: F.Texto73,
  stairLightingW: F.Texto74,
  otherServicesW: F.Texto75,
  premisesW: F.Texto76,
  garagesW: F.Texto77,
  plannedKw: F.Texto78,
  table: calcRows(3, 400, 630, 407.8),
  otherCalculations: F.Texto79,
} as const;

/** Hoja 4: previsión de cargas de industrias, agrarias o de servicios, y tabla resumen de cálculo. */
export const P4 = {
  receivers: Array.from({ length: 14 }, (_, index) => {
    const fields = F as Record<string, FormField>;
    const n = index + 1;
    return { number: fields[`NRow${n}`], name: fields[`RECEPTORESRow${n}`], voltageV: fields[`VoltiosRow${n}`], powerKw: fields[`POTENCIA NOMINAL kWRow${n}`] };
  }),
  lightingKw: F.Texto81,
  powerKw: F.Texto82,
  installedKw: F["Potencia total instalada  kW"],
  simultaneity: F["Factor simultaneidad"],
  plannedKw: F.Texto80,
  table: calcRows(4, 490, 720, 496.6),
  otherCalculations: F.Texto4,
} as const;

/** Hoja 5: presupuesto y lugar y fecha. */
export const P5 = {
  place: F.Texto86,
  day: F.Texto87,
  month: F.Texto88,
  year: F.Texto89,
} as const;
