// Valores para el acta de pruebas (verificaciones previas a la puesta en
// servicio). Lo del REBT está comprobado y se reutiliza desde su archivo:
//  - resistencia de aislamiento mínima: ITC-BT-19, apdo. 2.9, tabla 3 (itc-bt-19.ts);
//  - tensión de contacto límite 24/50 V y RA · IΔn ≤ U: ITC-BT-18 apdo. 9 e
//    ITC-BT-24 apdo. 4.1.2 (rebt.ts).
// Los del diferencial NO salen del REBT sino de las normas de producto
// UNE-EN 61008-1 y UNE-EN 61009-1, que son de pago y no se han podido leer.
// Repasado el 16-dic-2026 en fuentes secundarias, que coinciden: fichas de
// fabricante según IEC/EN 61008-1 (1 × IΔn < 300 ms, 5 × IΔn < 40 ms) y la
// guía de Schneider Electric (no debe saltar con 0,5 × IΔn o menos y sí con
// IΔn en el tiempo de su tabla 1). Siguen con VERIFICAR hasta leer la norma.
// Solo valen para diferenciales de tipo general: los selectivos (S) llevan
// retardo y tienen otros tiempos, que aquí no se comprueban.

/**
 * Tiempo máximo de disparo de un diferencial de tipo general (no selectivo)
 * con la corriente diferencial asignada (1 × IΔn), en ms.
 * VERIFICAR: valor habitual de la UNE-EN 61008-1 / 61009-1 (no leída).
 */
export const RCD_MAX_TRIP_TIME_MS = 300; // VERIFICAR

/**
 * El diferencial no debe disparar con esta fracción de IΔn o menos (corriente
 * de no funcionamiento IΔno) y debe disparar como mucho a 1 × IΔn.
 * VERIFICAR: valores habituales de la UNE-EN 61008-1 / 61009-1 (no leída).
 */
export const RCD_TRIP_CURRENT_RANGE = { minRatio: 0.5, maxRatio: 1 } as const; // VERIFICAR

/** Sensibilidades habituales de los diferenciales, en mA (solo sugerencias del formulario). */
export const RCD_COMMON_SENSITIVITIES_MA = [10, 30, 300] as const;
