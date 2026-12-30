// ITC-BT-03, 04 y 05 · Empresas instaladoras, documentación de las
// instalaciones (proyecto o memoria técnica de diseño) e inspecciones.
//
// Leído el 14/12/2026 en el texto consolidado del REBT publicado en el BOE
// (https://boe.es/buscar/act.php?id=BOE-A-2002-18099), redacción en vigor
// desde el 01/07/2020. Comprobado.

// ---------------------------------------------------------------------------
// ITC-BT-04, apdo. 3.1 · Instalaciones nuevas que precisan proyecto
// ---------------------------------------------------------------------------

export type ProjectGroup =
  | "a"
  | "b"
  | "c"
  | "d"
  | "e"
  | "f"
  | "g"
  | "h"
  | "i"
  | "j"
  | "k"
  | "l"
  | "m"
  | "n"
  | "z"
  | "o";

/** Cuándo un grupo obliga a proyecto. */
export type ProjectLimit =
  /** Si la potencia prevista (P) supera este valor, en kW. */
  | { kind: "power"; aboveKw: number }
  /** Siempre, sea cual sea la potencia o la ocupación. */
  | { kind: "always" }
  /** Si tiene más plazas de aparcamiento que este número. */
  | { kind: "parkingSpaces"; above: number }
  /** Lo fija una disposición aparte del Ministerio. */
  | { kind: "byMinistry" };

export interface ProjectGroupRule {
  group: ProjectGroup;
  /** Texto de la tabla, resumido sin cambiar su sentido. */
  description: string;
  limit: ProjectLimit;
  /** Cómo lo escribe la tabla en la columna «Límites». */
  limitText: string;
}

/**
 * Tabla del apdo. 3.1 de la ITC-BT-04. P es la potencia prevista de la
 * instalación según la ITC-BT-10. Si una instalación entra en más de un
 * grupo se aplica el criterio más exigente (apdo. 3.3).
 * El grupo z (recarga del vehículo eléctrico) tiene tres casos: está aparte,
 * en `EV_PROJECT_LIMITS`.
 */
export const PROJECT_GROUPS: ReadonlyArray<ProjectGroupRule> = [
  { group: "a", description: "Industrias, en general", limit: { kind: "power", aboveKw: 20 }, limitText: "P > 20 kW" },
  {
    group: "b",
    description: "Locales húmedos, polvorientos o con riesgo de corrosión; bombas de extracción o elevación de agua",
    limit: { kind: "power", aboveKw: 10 },
    limitText: "P > 10 kW",
  },
  {
    group: "c",
    description: "Locales mojados; generadores y convertidores; conductores aislados para caldeo (salvo en viviendas)",
    limit: { kind: "power", aboveKw: 10 },
    limitText: "P > 10 kW",
  },
  {
    group: "d",
    description: "Temporales para maquinaria de obras en construcción o en locales o emplazamientos abiertos",
    limit: { kind: "power", aboveKw: 50 },
    limitText: "P > 50 kW",
  },
  {
    group: "e",
    description: "Edificios destinados principalmente a viviendas, locales comerciales y oficinas que no sean de pública concurrencia",
    limit: { kind: "power", aboveKw: 100 },
    limitText: "P > 100 kW por caja general de protección",
  },
  { group: "f", description: "Viviendas unifamiliares", limit: { kind: "power", aboveKw: 50 }, limitText: "P > 50 kW" },
  {
    group: "g",
    description: "Aparcamientos o estacionamientos que requieren ventilación forzada",
    limit: { kind: "always" },
    limitText: "Cualquiera que sea su ocupación",
  },
  {
    group: "h",
    description: "Aparcamientos o estacionamientos con ventilación natural",
    limit: { kind: "parkingSpaces", above: 5 },
    limitText: "De más de 5 plazas de estacionamiento",
  },
  { group: "i", description: "Locales de pública concurrencia", limit: { kind: "always" }, limitText: "Sin límite" },
  {
    group: "j",
    description:
      "Líneas de baja tensión con apoyos comunes con las de alta, máquinas de elevación y transporte, tensiones especiales, rótulos luminosos (salvo los de la ITC-BT-44), cercas eléctricas y redes de distribución",
    limit: { kind: "always" },
    limitText: "Sin límite de potencia",
  },
  { group: "k", description: "Alumbrado exterior", limit: { kind: "power", aboveKw: 5 }, limitText: "P > 5 kW" },
  {
    group: "l",
    description: "Locales con riesgo de incendio o explosión, excepto aparcamientos o estacionamientos",
    limit: { kind: "always" },
    limitText: "Sin límite",
  },
  { group: "m", description: "Quirófanos y salas de intervención", limit: { kind: "always" }, limitText: "Sin límite" },
  { group: "n", description: "Piscinas y fuentes", limit: { kind: "power", aboveKw: 5 }, limitText: "P > 5 kW" },
  {
    group: "o",
    description: "Las que determine el Ministerio mediante la oportuna disposición",
    limit: { kind: "byMinistry" },
    limitText: "Según corresponda",
  },
];

/**
 * Grupo z de la tabla del apdo. 3.1: infraestructuras para la recarga del
 * vehículo eléctrico. No hace falta proyecto para la recarga que se ejecute
 * en aparcamientos de los grupos g y h ya existentes en edificios de
 * viviendas, si la instalación nueva no entra en este grupo z.
 */
export const EV_PROJECT_LIMITS = {
  /** En general: P > 50 kW. */
  generalAboveKw: 50,
  /** Instalaciones de recarga situadas en el exterior: P > 10 kW. */
  outdoorAboveKw: 10,
  /** Con estaciones previstas para el modo de carga 4: siempre. */
  mode4Always: true,
} as const;

/**
 * Tipos de instalación cuyas AMPLIACIONES piden proyecto siempre, y también
 * las modificaciones de importancia de cualquiera de las del apdo. 3.1.
 * ITC-BT-04, apdo. 3.2 a). Los apdos. 3.2 b) y c): también si con la
 * ampliación se supera el límite de potencia del grupo, o el 50 % de la
 * potencia prevista en el proyecto anterior.
 */
export const EXTENSION_ALWAYS_PROJECT_GROUPS: ReadonlyArray<ProjectGroup> = ["b", "c", "g", "i", "j", "l", "m"];
export const EXTENSION_OVER_PREVIOUS_PROJECT_RATIO = 0.5;

/**
 * Modificación de importancia: la que afecta a más del 50 % de la potencia
 * instalada, y también la que afecta a líneas completas de procesos
 * productivos con nuevos circuitos y cuadros, aunque baje la potencia.
 * REBT, art. 2.2. Cuenta para la documentación y para la inspección inicial.
 */
export const MAJOR_MODIFICATION_TEXT =
  "la que afecta a más del 50 % de la potencia instalada, o a líneas completas de producción con circuitos y cuadros nuevos (REBT, art. 2.2)";

/** Datos que debe incluir, como mínimo, la memoria técnica de diseño. ITC-BT-04, apdo. 2.2. */
export const MTD_MINIMUM_CONTENT = [
  "Los datos referentes al propietario",
  "Identificación de la persona que firma la memoria y justificación de su competencia",
  "Emplazamiento de la instalación",
  "Uso al que se destina",
  "Relación nominal de los receptores que se prevea instalar y su potencia",
  "Cálculos justificativos de las características de la línea general de alimentación, derivaciones individuales y líneas secundarias, sus elementos de protección y sus puntos de utilización",
  "Pequeña memoria descriptiva",
  "Esquema unifilar de la instalación y características de los dispositivos de corte y protección adoptados, puntos de utilización y secciones de los conductores",
  "Croquis de su trazado",
] as const;

/** Lo que debe comprender, al menos, el certificado de instalación. ITC-BT-04, apdo. 5.4. */
export const CERTIFICATE_MINIMUM_CONTENT = [
  "Los datos referentes a las principales características de la instalación",
  "La potencia prevista de la instalación",
  "En su caso, la referencia del certificado del organismo de control que hubiera realizado, con resultado favorable, la inspección inicial",
  "Identificación de la empresa instaladora responsable de la instalación y del instalador en baja tensión que suscribe el certificado",
  "Declaración expresa de que la instalación ha sido ejecutada de acuerdo con las prescripciones del Reglamento electrotécnico para baja tensión (Real Decreto 842/2002) y, en su caso, con las especificaciones particulares aprobadas a la compañía eléctrica, así como con el proyecto o la memoria técnica de diseño",
] as const;

// ---------------------------------------------------------------------------
// ITC-BT-05, apdo. 4.1 · Inspección inicial por organismo de control
// ---------------------------------------------------------------------------

/**
 * Instalaciones que deben pasar inspección inicial de un organismo de control
 * antes de documentarse ante la comunidad autónoma. ITC-BT-05, apdo. 4.1.
 */
export const INITIAL_INSPECTION = {
  /** a) Industriales que precisen proyecto, con potencia instalada superior a este valor, en kW. */
  industrialWithProjectAboveKw: 100,
  /** b) Locales de pública concurrencia: siempre. */
  publicConcurrence: true,
  /** c) Locales con riesgo de incendio o explosión de clase I, salvo aparcamientos de menos de estas plazas. */
  fireRiskParkingFromSpaces: 25,
  /** d) Locales mojados con potencia instalada superior a este valor, en kW. */
  wetAboveKw: 25,
  /** e) Piscinas con potencia instalada superior a este valor, en kW. */
  poolAboveKw: 10,
  /** f) Quirófanos y salas de intervención: siempre. */
  operatingRooms: true,
  /** g) Alumbrado exterior con potencia instalada superior a este valor, en kW. */
  outdoorLightingAboveKw: 5,
  /** h) Recarga del vehículo eléctrico que requiera proyecto. */
  evWithProject: true,
} as const;

/** Inspecciones periódicas, en años. ITC-BT-05, apdo. 4.2. */
export const PERIODIC_INSPECTION_YEARS = {
  /** Las que precisaron inspección inicial. */
  withInitialInspection: 5,
  /** Las comunes de edificios de viviendas de más de 100 kW. */
  buildingCommonServices: 10,
  buildingCommonServicesAboveKw: 100,
} as const;

// ---------------------------------------------------------------------------
// ITC-BT-03, apdo. 3 · Categorías de las empresas instaladoras
// ---------------------------------------------------------------------------

/**
 * Modalidades de la categoría especialista (IBTE), en el orden del apdo. 3.2.
 * Los impresos de las comunidades las numeran del 1 al 9 en este mismo orden.
 */
export const INSTALLER_SPECIALITIES = [
  "Sistemas de automatización, gestión técnica de la energía y seguridad para viviendas y edificios",
  "Sistemas de control distribuido",
  "Sistemas de supervisión, control y adquisición de datos",
  "Control de procesos",
  "Líneas aéreas o subterráneas para distribución de energía",
  "Locales con riesgo de incendio o explosión",
  "Quirófanos y salas de intervención",
  "Lámparas de descarga en alta tensión, rótulos luminosos y similares",
  "Instalaciones generadoras de baja tensión",
] as const;
