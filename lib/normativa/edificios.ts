// Valores normativos para edificios: línea general de alimentación (ITC-BT-14),
// derivaciones individuales (ITC-BT-15) y locales de pública concurrencia
// (ITC-BT-28) del Reglamento Electrotécnico para Baja Tensión (RD 842/2002).
//
// Comprobados el 2026-12-14 con dos fuentes que coinciden: la copia de la Guía
// Técnica de Aplicación del Ministerio (texto de cada ITC con sus comentarios)
// y el texto de las ITC publicado en normatia.com. El BOE consolidado no se ha
// podido leer entero (la página se corta antes de llegar a estas ITC).
//
// Las caídas de tensión de la LGA y de las derivaciones individuales están en
// `rebt.ts` (VOLTAGE_DROP_LIMITS), junto con las demás.

// ---------------------------------------------------------------------------
// ITC-BT-14 · Línea general de alimentación
// ---------------------------------------------------------------------------

/** Sección mínima de la LGA, en mm². ITC-BT-14, apdo. 3. */
export const LGA_MIN_SECTION_MM2 = { copper: 10, aluminium: 16 } as const;

/**
 * Sección del neutro y diámetro exterior del tubo de la LGA según la sección de
 * fase. ITC-BT-14, apdo. 3, tabla 1. La fila de 16 mm² es la del cobre: la del
 * aluminio, con otro neutro, está en `generalLineRow`.
 */
export const LGA_TABLE: ReadonlyArray<{ phaseMm2: number; neutralMm2: number; conduitMm: number }> = [
  { phaseMm2: 10, neutralMm2: 10, conduitMm: 75 },
  { phaseMm2: 16, neutralMm2: 10, conduitMm: 75 },
  { phaseMm2: 25, neutralMm2: 16, conduitMm: 110 },
  { phaseMm2: 35, neutralMm2: 16, conduitMm: 110 },
  { phaseMm2: 50, neutralMm2: 25, conduitMm: 125 },
  { phaseMm2: 70, neutralMm2: 35, conduitMm: 140 },
  { phaseMm2: 95, neutralMm2: 50, conduitMm: 140 },
  { phaseMm2: 120, neutralMm2: 70, conduitMm: 160 },
  { phaseMm2: 150, neutralMm2: 70, conduitMm: 160 },
  { phaseMm2: 185, neutralMm2: 95, conduitMm: 180 },
  { phaseMm2: 240, neutralMm2: 120, conduitMm: 200 },
];

/** Fila «16 (Al)» de la misma tabla. */
const LGA_ALUMINIUM_16 = { phaseMm2: 16, neutralMm2: 16, conduitMm: 75 } as const;

/** Neutro y tubo de la LGA para una sección de fase. `undefined` si se sale de la tabla. */
export function generalLineRow(phaseMm2: number, material: "copper" | "aluminium") {
  if (material === "aluminium" && phaseMm2 <= LGA_ALUMINIUM_16.phaseMm2) return LGA_ALUMINIUM_16;
  return LGA_TABLE.find((row) => row.phaseMm2 >= phaseMm2);
}

/** Tipo de cable de la LGA. ITC-BT-14, apdo. 3. */
export const LGA_CABLE = "Unipolares, de tensión asignada 0,6/1 kV, no propagadores del incendio y con emisión de humos y opacidad reducida";

// ---------------------------------------------------------------------------
// ITC-BT-15 · Derivaciones individuales
// ---------------------------------------------------------------------------

export const INDIVIDUAL_LINE = {
  /** Diámetro exterior mínimo del tubo, en mm. ITC-BT-15, apdo. 2. */
  minConduitMm: 32,
  /** Un tubo de reserva por cada 10 derivaciones individuales o fracción. ITC-BT-15, apdo. 2. */
  derivationsPerSpareConduit: 10,
  /** En locales sin la partición definida, un tubo como mínimo por cada 50 m². ITC-BT-15, apdo. 2. */
  premisesM2PerConduit: 50,
  /** Los tubos tienen que permitir ampliar la sección un 100 %. ITC-BT-15, apdo. 2. */
  enlargementPercent: 100,
  /** Sección mínima de fase, neutro y protección en cobre, en mm². ITC-BT-15, apdo. 3. */
  minSectionMm2: 6,
  /** Hilo de mando para la aplicación de diferentes tarifas: 1,5 mm², de color rojo. ITC-BT-15, apdo. 3. */
  controlWireMm2: 1.5,
  controlWireColor: "rojo",
} as const;

/** Tipo de cable de las derivaciones individuales. ITC-BT-15, apdo. 3. */
export const INDIVIDUAL_LINE_CABLE =
  "Unipolares de 450/750 V (0,6/1 kV si van enterrados o son multiconductores), no propagadores del incendio y con emisión de humos y opacidad reducida";

// ---------------------------------------------------------------------------
// ITC-BT-28 · Locales de pública concurrencia
// ---------------------------------------------------------------------------

// Comprobado otra vez el 2026-12-14 con el texto de la ITC-BT-28 en normatia.com
// (apartados 1, 3.4.2 y 4) y, en la revisión a fondo, con la copia del texto
// de la instrucción de la Guía del Ministerio (apartados 1, 3.3.1, 3.4.2 y 4).

/**
 * Ocupación prevista: una persona por cada 0,8 m² de superficie útil, sin contar
 * pasillos, repartidores, vestíbulos ni servicios. ITC-BT-28, apdo. 1.
 */
export const OCCUPANCY_M2_PER_PERSON = 0.8;

/**
 * Ocupación a partir de la cual un local es de pública concurrencia. ITC-BT-28,
 * apdo. 1: los establecimientos comerciales, las oficinas con presencia de
 * público y otros de la lista, con más de 50 personas; cualquier local que no
 * esté en la lista, con más de 100. (Los locales de espectáculos lo son siempre.)
 */
export const PUBLIC_CONCURRENCE_OCCUPANCY = {
  commercialAndOffices: 50,
  otherPremises: 100,
} as const;

/**
 * Locales que son de pública concurrencia sea cual sea su ocupación. ITC-BT-28,
 * apdo. 1: los de espectáculos y actividades recreativas (cines, teatros,
 * auditorios, estadios, pabellones deportivos, plazas de toros, hipódromos,
 * parques de atracciones y ferias fijas, salas de fiesta, discotecas,
 * salas de juegos de azar...) y, entre los de reunión, trabajo y usos
 * sanitarios, templos, museos, salas de conferencias y congresos, casinos,
 * hoteles, hostales, bares, cafeterías, restaurantes o similares, aeropuertos,
 * estaciones de viajeros, hospitales, ambulatorios, sanatorios, asilos y
 * guarderías. También las ferias fijas y las zonas comunes de las agrupaciones de comercios, que no
 * están en la lista: «calle Feria» o «centro comercial» en el rótulo de una tienda
 * no dicen que lo sea ella. Son las palabras con las que se reconocen en el rótulo del plano
 * (en minúsculas y sin acentos).
 */
export const PUBLIC_CONCURRENCE_ANY_OCCUPANCY_WORDS = [
  "cine",
  "teatro",
  "auditorio",
  "estadio",
  "pabellon deportivo",
  "plaza de toros",
  "hipodromo",
  "parque de atracciones",
  "recinto ferial",
  "sala de fiesta",
  "discoteca",
  "sala de juegos",
  "salon de juegos",
  "templo",
  "museo",
  "sala de conferencias",
  "sala de congresos",
  "palacio de congresos",
  "casino",
  "hotel",
  "hostal",
  "bar",
  "cafeteria",
  "restaurante",
  "aeropuerto",
  "estacion de viajeros",
  "estacion de autobuses",
  "estacion de tren",
  "hospital",
  "ambulatorio",
  "sanatorio",
  "asilo",
  "guarderia",
] as const;

/**
 * Los estacionamientos cerrados y cubiertos para más de este número de
 * vehículos son de pública concurrencia sea cual sea su ocupación (ITC-BT-28,
 * apdo. 1) y llevan alumbrado de seguridad, también en los pasillos y las
 * escaleras que van de ellos al exterior (apdo. 3.3.1, letra d).
 */
export const PUBLIC_CONCURRENCE_PARKING_VEHICLES = 5;

/**
 * En los locales o dependencias donde se reúne público, el alumbrado se reparte
 * en varias líneas de forma que el corte de una no apague más de la tercera
 * parte de las lámparas que alimentan. ITC-BT-28, apdo. 4, letra d).
 */
export const PUBLIC_LIGHTING_MAX_SHARE = 1 / 3;

/**
 * Alumbrado de emergencia con fuente central: cada línea protegida con un
 * interruptor automático de 10 A como máximo y con 12 puntos de luz como
 * máximo; si un local tiene varios puntos, van en dos líneas como mínimo.
 * ITC-BT-28, apdo. 3.4.2. (Con aparatos autónomos no hay esta regla: la
 * herramienta la usa igualmente como criterio para la línea de emergencia.)
 */
export const EMERGENCY_LINE = {
  maxBreakerA: 10,
  maxPoints: 12,
  minLinesWhenSeveral: 2,
} as const;

/** Cables en locales de pública concurrencia. ITC-BT-28, apdo. 4, letra f). */
export const PUBLIC_CONCURRENCE_CABLE = "No propagadores del incendio y con emisión de humos y opacidad reducida";
