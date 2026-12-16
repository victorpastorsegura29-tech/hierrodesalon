// Receptores: alumbrado (ITC-BT-44), motores (ITC-BT-47) y fuentes LED
// (Reglamento (UE) 2019/2020 de diseño ecológico).
//
// Leído el 16/12/2026:
//  - ITC-BT-44 e ITC-BT-47 en el texto consolidado del REBT del BOE
//    (https://boe.es/buscar/act.php?id=BOE-A-2002-18099). Comprobado.
//  - Reglamento (UE) 2019/2020, anexo II, en la copia del DOUE del BOE
//    (https://boe.es/buscar/doc.php?id=DOUE-L-2019-81880). La modificación del
//    Reglamento (UE) 2021/341 no toca el factor de desplazamiento. Comprobado.

/**
 * ITC-BT-44, apdo. 3.1: con lámparas de descarga, la carga mínima prevista en
 * voltamperios es 1,8 veces la potencia en vatios de las lámparas. Se admite
 * otro coeficiente solo si el factor de potencia de cada receptor es 0,9 o más
 * y se conocen las cargas de los equipos asociados y las corrientes de arranque.
 */
export const DISCHARGE_LAMP_VA_PER_W = 1.8;

/**
 * ITC-BT-44, apdo. 3.1: en receptores con lámparas de descarga es obligatoria
 * la compensación del factor de potencia hasta un valor mínimo de 0,9.
 */
export const DISCHARGE_LAMP_MIN_POWER_FACTOR = 0.9;

/**
 * ITC-BT-47, apdo. 3.1: los conductores que alimentan a un solo motor se
 * dimensionan para el 125 % de su intensidad a plena carga. Apdo. 3.2: con
 * varios motores, el 125 % de la del mayor más la de todos los demás.
 */
export const MOTOR_CABLE_CURRENT_FACTOR = 1.25;

/**
 * Reglamento (UE) 2019/2020, anexo II (requisitos funcionales): factor de
 * desplazamiento (cos φ1) mínimo de las fuentes luminosas LED y OLED que se
 * conectan directamente a la red, según su potencia en modo encendido.
 * `minimum: null` = sin límite. Cada tramo vale hasta `upToW` incluido.
 */
export const LED_MAINS_MIN_DISPLACEMENT_FACTOR: ReadonlyArray<{ upToW: number; minimum: number | null }> = [
  { upToW: 5, minimum: null },
  { upToW: 10, minimum: 0.5 },
  { upToW: 25, minimum: 0.7 },
  { upToW: Number.POSITIVE_INFINITY, minimum: 0.9 },
];
