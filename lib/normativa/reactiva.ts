// Compensación del factor de potencia y facturación de la energía reactiva.
//
// Leído el 23/12/2026:
//  - ITC-BT-43, apdo. 2.7, e ITC-BT-48, apdo. 2.3, en el texto consolidado del
//    REBT del BOE (https://boe.es/buscar/act.php?id=BOE-A-2002-18099). Comprobado.
//  - Circular 3/2020 de la CNMC, art. 9.5, en su texto consolidado
//    (https://boe.es/buscar/act.php?id=BOE-A-2020-1066). Comprobado.
//  - Resolución de 18 de diciembre de 2025 de la CNMC, anexo III, con los precios
//    de 2026 (https://boe.es/boe/dias/2025/12/22/pdfs/BOE-A-2025-26348.pdf).
//    Comprobado. Los de 2027 no estaban publicados ese día: actualizarlos aquí.

/** Las dos formas de compensar que admite la ITC-BT-43, apdo. 2.7. */
export const COMPENSATION_REFERENCE = "ITC-BT-43, apdo. 2.7";

/** Con la batería automática, el factor de potencia no puede variar más de esto sobre su valor medio. ITC-BT-43, apdo. 2.7. */
export const AUTOMATIC_COMPENSATION_MAX_VARIATION = 0.1;

/**
 * Condensadores. ITC-BT-48, apdo. 2.3: la aparamenta soporta en permanencia de
 * 1,5 a 1,8 veces la intensidad nominal, hay que protegerlos si pueden pasar de
 * 1,3 veces esa intensidad, y los que no indiquen temperatura máxima no valen
 * donde el ambiente llegue a 50 °C.
 */
export const CAPACITOR_RULES = {
  switchgearFactor: { min: 1.5, max: 1.8 },
  overloadFactor: 1.3,
  unmarkedMaxAmbientC: 50,
  reference: "ITC-BT-48, apdo. 2.3",
} as const;

/**
 * Energía reactiva en la factura. Se cobra en baja tensión con más de 15 kW
 * contratados en algún periodo, en los periodos 1 a 5, y solo por lo que pase
 * del 33 % de la activa (Circular 3/2020, art. 9.5). El precio depende del cos φ
 * del periodo, redondeado a dos decimales.
 */
export const REACTIVE_BILLING = {
  minContractedKw: 15,
  freeRatio: 0.33,
  freePowerFactor: 0.95,
  year: 2026,
  /** Precio en €/kVArh con cos φ igual o mayor que `minPowerFactor`, de mayor a menor. */
  prices: [
    { minPowerFactor: 0.95, eurPerKvarh: 0 },
    { minPowerFactor: 0.8, eurPerKvarh: 0.041554 },
    { minPowerFactor: 0, eurPerKvarh: 0.062332 },
  ],
  ruleReference: "Circular 3/2020 de la CNMC, art. 9.5",
  priceReference: "Resolución de la CNMC de 18/12/2025, anexo III",
} as const;
