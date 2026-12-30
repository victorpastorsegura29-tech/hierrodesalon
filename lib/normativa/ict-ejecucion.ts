// Ejecución de una ICT: lo que hay que dejar montado en los recintos y los
// papeles que acompañan a la obra, de principio a fin.
//
// Fuentes, leídas en boe.es el 26/12/2026:
//   · Real Decreto 346/2011, de 11 de marzo (texto consolidado): arts. 3 y 8 a 10
//     y Anexo III.
//   · Orden ITC/1644/2011, de 10 de junio (texto consolidado, con los cambios de
//     la Orden ECE/983/2019): arts. 2, 6 y 7.
//   · Real Decreto-ley 1/1998, de 27 de febrero (texto consolidado): art. 3.
//   · Real Decreto 244/2010, de 5 de marzo (texto consolidado): art. 2.
//   · Orden ITC/1142/2010, de 29 de abril (texto publicado): arts. 4 y 5.

// ---------------------------------------------------------------------------
// Recintos (RD 346/2011, Anexo III)
// ---------------------------------------------------------------------------

/** Cuadro de protección de cada recinto. Anexo III, apdo. 5.5.5. */
export const TELECOM_ROOM_PANEL = {
  /** Interruptor general automático: intensidad nominal mínima y poder de corte mínimo. */
  mainBreakerA: 25,
  breakingCapacityA: 4500,
  /** Interruptor diferencial: intensidad nominal mínima y sensibilidad. */
  rcd: { ratedA: 25, sensitivityMa: 30 },
  /** Magnetotérmico del alumbrado y de las bases de enchufe. */
  lightingBreakerA: 10,
  socketsBreakerA: 16,
  /** Solo en el recinto superior: magnetotérmico de los equipos de cabecera de RTV. */
  headendBreakerA: 16,
  /** Sitio de reserva en el cuadro, en tanto por ciento. */
  sparePercent: 50,
  protection: "IP 4X + IK 05",
} as const;

/** Bases de enchufe con toma de tierra de cada recinto. Anexo III, apdo. 5.5.5. */
export const TELECOM_ROOM_SOCKETS = { count: 2, ratedA: 16, sectionMm2: 2.5 } as const;

/** Nivel medio de iluminación de los recintos, en lux; además, un alumbrado de emergencia. Anexo III, apdo. 5.5.6. */
export const TELECOM_ROOM_LIGHTING_LUX = 300;

/** Renovaciones del aire del recinto por hora, con ventilación mecánica. Anexo III, apdo. 5.5.4. */
export const TELECOM_ROOM_AIR_CHANGES_PER_HOUR = 2;

/**
 * Hilo guía de todos los tubos, ocupados o no: alambre de acero galvanizado o
 * cuerda plástica, que sobresale en cada extremo. Anexo III, apdo. 6.2.1.
 */
export const GUIDE_WIRE = { steelMm: 2, ropeMm: 5, overhangMm: 200 } as const;

/**
 * Tierra local de los recintos: resistencia máxima del sistema general de
 * tierra y sección mínima del anillo y de su conexión. Anexo III, apdo. 7.1.
 */
export const TELECOM_EARTH = { maxResistanceOhm: 10, ringSectionMm2: 25 } as const;

// ---------------------------------------------------------------------------
// Papeles de la obra
// ---------------------------------------------------------------------------

/** Plazo de los operadores para responder a la consulta del proyectista, en días. RD 346/2011, art. 8.5. */
export const OPERATOR_CONSULTATION_DAYS = 30;

/** Plazo para presentar el acta de replanteo, en días naturales desde su firma. Orden ITC/1644/2011, art. 6.1. */
export const REPLANTEO_FILING_DAYS = 15;

/**
 * Cambios que obligan a un proyecto modificado (además de añadir servicios o
 * cambiar el número de recintos): variación del número de PAU y ocupación del
 * ancho de banda por canales nuevos, en tanto por ciento. Orden ITC/1644/2011, art. 6.2.
 */
export const MODIFIED_PROJECT = { pauChangePercent: 12, bandwidthPercent: 3 } as const;

/** La dirección de obra es obligatoria en edificios de más de estas viviendas. Orden ITC/1644/2011, art. 6.5.a. */
export const WORKS_DIRECTION_ABOVE_DWELLINGS = 20;

/**
 * Empresa instaladora de telecomunicación: cobertura mínima del seguro por
 * siniestro (RD 244/2010, art. 2.1.c), años que guarda el registro de sus
 * instalaciones y plazo máximo entre verificaciones de los equipos de medida
 * (Orden ITC/1142/2010, art. 5), y tipos del Registro que cubren una ICT
 * (Orden ITC/1142/2010, art. 4.3).
 */
export const INSTALLER_COMPANY = {
  insuranceEur: 300_000,
  recordsYears: 3,
  equipmentCheckYears: 1,
  registerTypes: ["A", "F"],
} as const;
