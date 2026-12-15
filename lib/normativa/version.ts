// Versión de los datos normativos. Cada cálculo guardado lleva esta versión,
// para saber con qué reglas se hizo.

/** Se sube cada vez que cambia un valor de /lib/normativa. */
// 0.4.0: valores del REBT e ICT contrastados con el texto oficial el 13/12/2026;
// corregidos los registros de toma de la ICT. Faltan las tablas UNE.
// 0.4.1: registros de toma según la Orden ECE/983/2019 (fibra y locales por estancia).
// 0.4.2: ITC-BT-52 (recarga de vehículo eléctrico) e ITC-BT-10 apdo. 5, leídas en boe.es el 15/12/2026.
export const NORMATIVE_VERSION = "0.4.2-revision-parcial";

/**
 * Fecha (AAAA-MM-DD) de la última revisión de los valores contra el texto
 * oficial. Mientras sea `null`, el pie de la web avisa de que los datos
 * están pendientes de revisión.
 */
export const NORMATIVE_REVIEWED_AT: string | null = null; // VERIFICAR: poner la fecha cuando se revisen todos los valores
