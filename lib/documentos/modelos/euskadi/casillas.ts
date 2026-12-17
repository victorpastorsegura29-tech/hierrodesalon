// Casillas del impreso vasco con nombre: el formulario del Gobierno Vasco
// llama a sus casillas «t4», «t5»... «c20» (ver mtd-campos.ts, generado del
// propio PDF). Aquí se dice qué es cada una, mirando dónde cae sobre el dibujo
// del impreso. En el cuadro de cálculo de la hoja 3 las casillas van seguidas,
// fila a fila: por eso las filas se arman por número.

import type { FormField } from "../../pagina";
import { MTD_EUSKADI_FIELDS as F } from "./mtd-campos";

/** Casilla «tN» del impreso. Falla al cargar si no existe, para no escribir nunca fuera de sitio. */
function t(number: number): FormField {
  const field = (F as Record<string, FormField>)[`t${number}`];
  if (!field) throw new Error(`El impreso vasco no tiene la casilla t${number}`);
  return field;
}

/** Hoja 1: titular, características generales, enlace, protecciones, tierra y firma. */
export const P1 = {
  holderId: F.t4,
  holderName: F.t5,
  surname1: F.t6,
  surname2: F.t7,
  address: F.t8,
  locality: F.t9,
  municipality: F.t10,
  postalCode: F.t11,
  territory: F.t12,
  phone: F.t13,
  voltage: F.t14,
  plannedW: F.t15,
  workCode: F.t16,
  useCode: F.t17,
  use: F.t18,
  surface: F.t19,
  // Acometida (la da la distribuidora)
  connectionPoint: F.t20,
  serviceType: F.t21,
  serviceSection: F.t22,
  serviceMaterial: F.t23,
  // CGP o caja de seguridad
  cgpType: F.t24,
  cgpBaseA: F.t25,
  cgpFuseA: F.t26,
  // LGA o derivación individual
  lineType: F.t27,
  lineSection: F.t28,
  lineMaterial: F.t29,
  // Módulo de medida
  meterType: F.t30,
  meterPlace: F.t31,
  // Protección magnetotérmica y diferencial
  mainBreakerA: F.t32,
  breakingKa: F.t33,
  rcdA: F.t34,
  rcdMa: F.t35,
  // Puesta a tierra
  earthType: F.t36,
  electrodes: F.t37,
  bondSection: F.t38,
  mainEarthSection: F.t39,
  budget: F.t40,
  // Firma: instalador autorizado (izquierda) o técnico titulado (derecha)
  installerName: F.t41,
  installerPlace: F.t42,
  installerDay: F.t43,
  installerMonth: F.t44,
  installerYear: F.t45,
  techName: F.t46,
  techPlace: F.t47,
  techDay: F.t48,
  techMonth: F.t49,
  techYear: F.t50,
} as const;

/** Nueve filas de receptores de alumbrado y nueve de fuerza: denominación y potencia. */
const receivers = (first: number) => Array.from({ length: 9 }, (_, index) => ({ name: t(first + index * 4), powerW: t(first + 1 + index * 4) }));

/** Hoja 2: previsión de cargas, número de instalaciones y quién hace la memoria. */
export const P2 = {
  lighting: receivers(51),
  power: receivers(53),
  totalW: F.t88,
  /** Filas de viviendas: grado (B o E), número, superficie unitaria y demanda por vivienda. */
  dwellings: [
    { grade: F.t89, count: F.t90, surface: F.t91, demandW: F.t92 },
    { grade: F.t93, count: F.t94, surface: F.t96, demandW: F.t97 },
  ],
  dwellingsW: F.t98,
  liftsW: F.t99,
  stairLightingW: F.t100,
  otherServicesW: F.t101,
  commonServicesW: F.t102,
  premisesSurface: F.t103,
  premisesSpecific: F.t104,
  premisesW: F.t105,
  buildingW: F.t106,
  installations: F.t119,
  byInstaller: F.c20,
  installerName: F.t120,
  cardNumber: F.t121,
  cardSuffix: F.t122,
  company: F.t123,
  companyNumber: F.t124,
  companySuffix: F.t125,
  basic: F.c21,
  specialist: F.c22,
  specialities: F.t126,
  byTechnician: F.c23,
  techName: F.t127,
  techDegree: F.t128,
  collegiateNumber: F.t129,
  college: F.t130,
} as const;

/** Una fila del cuadro de cálculo: diez casillas seguidas a partir de `first`, con el nombre delante si lo tiene. */
function calcRow(first: number, named: boolean) {
  const start = named ? first + 1 : first;
  const cells = {
    powerW: t(start),
    voltageV: t(start + 1),
    currentA: t(start + 2),
    conductors: t(start + 3),
    insulationV: t(start + 4),
    installation: t(start + 5),
    ampacityA: t(start + 6),
    protectionA: t(start + 7),
    lengthM: t(start + 8),
    dropV: t(start + 9),
  };
  return named ? { name: t(first), ...cells } : cells;
}

/** Hoja 3: cuadro resumen de cálculo de circuitos. */
export const P3 = {
  service: calcRow(131, false),
  /** «Línea general de alimentación o derivación individual». */
  feeder: calcRow(141, false),
  /** Instalaciones industriales, agrarias o de servicios: «Circuito 1», «Circuito 2» y cuatro filas con nombre. */
  services: [calcRow(151, false), calcRow(161, false), calcRow(171, true), calcRow(182, true), calcRow(193, true), calcRow(204, true)],
  /** Viviendas: derivaciones a servicios generales y a planta, y cuatro con nombre. */
  derivations: [calcRow(215, false), calcRow(225, false), calcRow(235, true), calcRow(246, true), calcRow(257, true), calcRow(268, true)],
  /** Viviendas tipo: seis filas con nombre. */
  dwellingCircuits: [calcRow(279, true), calcRow(290, true), calcRow(301, true), calcRow(312, true), calcRow(323, true), calcRow(334, true)],
  /** Servicios comunes: alumbrado de portal, escaleras y garaje; fuerza de ascensor y dos con nombre. */
  common: [calcRow(345, false), calcRow(355, false), calcRow(365, false), calcRow(375, false), calcRow(385, true), calcRow(396, true)],
  /** Abreviaturas propias D, E y F de la nota (4) («tipo de instalación»). */
  customCodes: [F.t407, F.t408, F.t409],
} as const;

/** Hoja 4: croquis del emplazamiento (solo si no está bien identificado) y memoria descriptiva. */
export const P4 = { location: F.t410, memory: F.t411 } as const;
