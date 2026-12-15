// ITC-BT-05 del REBT: verificaciones e inspecciones.
// Comprobado el 15/12/2026 contra el texto consolidado del REBT en el BOE
// (https://boe.es/buscar/act.php?id=BOE-A-2002-18099), apartado 4 de la
// ITC-BT-05, con el 4.1 en la redacción del RD 1053/2014 (en vigor desde el
// 30/06/2015, añade la letra h de recarga de vehículo eléctrico).
//
// Regla del proyecto: los valores normativos viven aquí, con su referencia, y
// la lógica de la agenda (lib/agenda/) solo los consulta.

/**
 * Tipos de instalación que distingue la agenda. Los que tienen `initial`
 * corresponden a una letra del apartado 4.1 (inspección inicial por un
 * organismo de control); el resto no la necesitan por sí mismos.
 */
export const INSTALLATION_KINDS = {
  vivienda: {
    label: "Vivienda",
    initial: null,
  },
  "zonas-comunes": {
    label: "Zonas comunes de edificio de viviendas",
    initial: null,
  },
  "local-oficina": {
    label: "Local u oficina (sin pública concurrencia)",
    initial: null,
  },
  "publica-concurrencia": {
    label: "Local de pública concurrencia",
    // 4.1.b: siempre, sin umbral de potencia.
    initial: { letter: "b", minPowerKw: null, text: "Locales de pública concurrencia" },
  },
  industrial: {
    label: "Industrial con proyecto",
    // 4.1.a: instalaciones industriales que precisen proyecto, de más de 100 kW.
    initial: { letter: "a", minPowerKw: 100, text: "Instalaciones industriales que precisen proyecto, de más de 100 kW" },
  },
  aparcamiento: {
    label: "Garaje o aparcamiento",
    // 4.1.c: los aparcamientos son locales con riesgo de incendio o explosión
    // de clase I, pero quedan fuera los de menos de 25 plazas.
    initial: {
      letter: "c",
      minPowerKw: null,
      text: "Locales con riesgo de incendio o explosión de clase I, excepto aparcamientos de menos de 25 plazas",
    },
  },
  "riesgo-incendio": {
    label: "Otro local con riesgo de incendio o explosión (clase I)",
    initial: { letter: "c", minPowerKw: null, text: "Locales con riesgo de incendio o explosión de clase I" },
  },
  "local-mojado": {
    label: "Local mojado",
    // 4.1.d: de más de 25 kW.
    initial: { letter: "d", minPowerKw: 25, text: "Locales mojados de más de 25 kW" },
  },
  piscina: {
    label: "Piscina",
    // 4.1.e: de más de 10 kW.
    initial: { letter: "e", minPowerKw: 10, text: "Piscinas de más de 10 kW" },
  },
  quirofano: {
    label: "Quirófano o sala de intervención",
    // 4.1.f: siempre.
    initial: { letter: "f", minPowerKw: null, text: "Quirófanos y salas de intervención" },
  },
  "alumbrado-exterior": {
    label: "Alumbrado exterior",
    // 4.1.g: de más de 5 kW.
    initial: { letter: "g", minPowerKw: 5, text: "Alumbrado exterior de más de 5 kW" },
  },
  "recarga-ve-proyecto": {
    label: "Recarga de vehículo eléctrico con proyecto",
    // 4.1.h: estaciones de recarga que requieran proyecto.
    initial: { letter: "h", minPowerKw: null, text: "Estaciones de recarga de vehículo eléctrico que requieran proyecto" },
  },
  otra: {
    label: "Otra",
    initial: null,
  },
} as const;

export type InstallationKind = keyof typeof INSTALLATION_KINDS;

/** Aparcamientos: por debajo de estas plazas no hay inspección inicial (4.1.c). */
export const PARKING_MIN_SPACES = 25;

/**
 * Inspecciones periódicas (apartado 4.2): cada 5 años las que precisaron
 * inspección inicial; cada 10 años las zonas comunes de edificios de
 * viviendas de potencia total instalada superior a 100 kW.
 */
export const PERIODIC_INSPECTION_YEARS = 5;
export const COMMON_AREAS_INSPECTION_YEARS = 10;
export const COMMON_AREAS_MIN_POWER_KW = 100;

/**
 * Calificación "condicionada" en una instalación ya en servicio
 * (apartado 5.2.2.b): plazo máximo para corregir los defectos.
 */
export const CONDITIONAL_FIX_MONTHS = 6;

export const ITC_BT_05_REFERENCE = "REBT, ITC-BT-05, apdo. 4";
