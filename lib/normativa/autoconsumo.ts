// Valores normativos de autoconsumo y de instalaciones generadoras en baja tensión.
// Regla del proyecto: los valores normativos viven aquí, con su referencia al
// lado, y nunca escritos dentro de la lógica de cálculo.
//
// Comprobado el 15/12/2026 contra el texto consolidado del BOE:
//  - RD 244/2019 (autoconsumo), BOE-A-2019-5089, versión publicada el
//    27/11/2026 (incluye el RD 1063/2026, que añade la modalidad con
//    excedentes compartidos y cambia el art. 20).
//  - RD 1699/2011 (conexión a red de pequeña potencia), BOE-A-2011-19242.
//  - REBT (RD 842/2002), BOE-A-2002-18099: ITC-BT-03, ITC-BT-04 e ITC-BT-40.
// Si el BOE publica cambios, revisar este archivo entero.

/**
 * Cables de conexión del generador. ITC-BT-40, apdo. 5:
 * "dimensionados para una intensidad no inferior al 125 % de la máxima
 * intensidad del generador y la caída de tensión entre el generador y el
 * punto de interconexión [...] no será superior al 1,5 %, para la
 * intensidad nominal".
 */
export const GENERATOR_CABLE = {
  currentFactor: 1.25,
  maxVoltageDropPercent: 1.5,
  reference: "ITC-BT-40, apdo. 5",
} as const;

/**
 * Por encima de esta potencia nominal la conexión a la red tiene que ser
 * trifásica, con un desequilibrio entre fases inferior a 5 kW.
 * RD 1699/2011, art. 12.2 (redacción del RD 244/2019). El mismo artículo
 * añade que, en autoconsumo de red interior, si el consumo es trifásico la
 * generación también tiene que serlo.
 */
export const THREE_PHASE_REQUIRED_ABOVE_KW = 15;
export const MAX_PHASE_IMBALANCE_KW = 5;
export const THREE_PHASE_REFERENCE = "RD 1699/2011, art. 12.2";

/**
 * Exención de permisos de acceso y conexión. RD 244/2019, art. 7.1.b:
 *  - sin excedentes: exentas siempre;
 *  - con excedentes: exentas si la potencia es igual o inferior a 15 kW y
 *    están en suelo urbanizado con las dotaciones y servicios de la
 *    legislación urbanística.
 */
export const ACCESS_PERMIT_EXEMPT_MAX_KW = 15;
export const ACCESS_PERMIT_REFERENCE = "RD 244/2019, art. 7";

/**
 * Compensación simplificada de excedentes. RD 244/2019, art. 4.2.a: fuente
 * renovable, potencia total de producción no superior a 100 kW, contrato de
 * compensación y sin régimen retributivo específico. Art. 14.3: el valor de
 * los excedentes no puede superar el de la energía consumida de la red en el
 * periodo de facturación, que no puede ser mayor de un mes.
 */
export const COMPENSATION_MAX_KW = 100;
export const COMPENSATION_REFERENCE = "RD 244/2019, arts. 4.2.a y 14";

/**
 * Inscripción en el registro de autoconsumo. RD 244/2019, art. 20.1: si el
 * consumidor y la generación están en baja tensión y la potencia de
 * generación es menor de 100 kW, la comunidad autónoma la inscribe de oficio
 * con la documentación del REBT (el certificado de instalación).
 */
export const REGISTRY_EX_OFFICIO_BELOW_KW = 100;
export const REGISTRY_REFERENCE = "RD 244/2019, art. 20.1";

/**
 * Interconexión en baja tensión. ITC-BT-40, apdo. 4.3.1: en redes de
 * 3x400/230 V, la suma de potencias nominales de los generadores no puede
 * pasar de 100 kVA ni de la mitad de la capacidad de la salida del centro de
 * transformación. El límite no aplica al autoconsumo sin excedentes
 * (ITC-BT-40, apdo. 4.3, redacción del RD 244/2019).
 */
export const LV_INTERCONNECTION_MAX_KVA = 100;
export const LV_INTERCONNECTION_REFERENCE = "ITC-BT-40, apdo. 4.3.1";

/**
 * Proyecto o memoria técnica de diseño. ITC-BT-04, apdo. 3.1, grupo c:
 * "generadores y convertidores" necesitan proyecto si P > 10 kW. Por debajo,
 * memoria técnica de diseño.
 */
export const PROJECT_REQUIRED_ABOVE_KW = 10;
export const PROJECT_REFERENCE = "ITC-BT-04, apdo. 3.1 (grupo c)";

/**
 * Empresa instaladora de categoría especialista para instalaciones
 * generadoras de baja tensión de potencia igual o superior a 10 kW.
 * ITC-BT-03, apdo. 3.2.
 */
export const SPECIALIST_INSTALLER_FROM_KW = 10;
export const SPECIALIST_INSTALLER_REFERENCE = "ITC-BT-03, apdo. 3.2";

/**
 * Sin excedentes: sistema antivertido que cumpla el anexo I de la ITC-BT-40
 * (RD 244/2019, art. 4.1.a y ITC-BT-40, apdo. 4.3).
 */
export const ANTI_EXPORT_REFERENCE = "RD 244/2019, art. 4.1.a · ITC-BT-40, anexo I";

/**
 * Baterías: se pueden instalar con las protecciones de la normativa de
 * seguridad industrial y compartiendo equipo de medida con la generación o
 * con el consumidor. RD 244/2019, art. 5.7 y disposición transitoria quinta.
 */
export const STORAGE_REFERENCE = "RD 244/2019, art. 5.7";

/**
 * Potencia instalada en fotovoltaica = potencia máxima del inversor (o suma
 * de inversores), no la de los paneles. RD 244/2019, art. 3.h.
 */
export const INSTALLED_POWER_REFERENCE = "RD 244/2019, art. 3.h";

/**
 * Conexión a la instalación interior. ITC-BT-40, apdo. 4.3 (redacción del
 * RD 244/2019): los generadores con excedentes, sea cual sea su potencia, y
 * los de sin excedentes de más de 800 VA van por un circuito independiente y
 * dedicado, desde un cuadro de mando y protección con diferencial tipo A, que
 * será de 30 mA en viviendas, en zonas residenciales o análogas y en las
 * accesibles al público general. En viviendas, los que no van por circuito dedicado
 * ni con transformador de aislamiento no pueden pasar de 10 mA de fuga a tierra.
 */
export const DEDICATED_CIRCUIT = {
  noSurplusAboveVA: 800,
  rcdType: "A",
  dwellingSensitivityMa: 30,
  maxLeakageWithoutCircuitMa: 10,
  reference: "ITC-BT-40, apdo. 4.3",
} as const;
