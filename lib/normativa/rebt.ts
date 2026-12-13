// Valores del Reglamento Electrotécnico para Baja Tensión (RD 842/2002) y sus ITC.
// Regla del proyecto: los valores normativos viven aquí, con su referencia al
// lado, y nunca escritos dentro de la lógica de cálculo.
//
// Todo lo marcado con `// VERIFICAR` viene del documento de partida y hay que
// comprobarlo contra el texto oficial antes de publicar.

/** Tensiones nominales habituales en baja tensión, en voltios. */
export const NOMINAL_VOLTAGE = {
  singlePhase: 230,
  threePhase: 400,
} as const;

/**
 * Conductividad γ en m/(Ω·mm²) según el material y la temperatura de servicio.
 * Referencia: Guía Técnica de Aplicación del REBT, Anexo 2 (cálculo de caídas de tensión).
 */
export const CONDUCTIVITY = {
  copper: {
    20: 56, // VERIFICAR
    70: 48, // VERIFICAR (temperatura máxima con aislamiento de PVC)
    90: 44, // VERIFICAR (temperatura máxima con aislamiento XLPE o EPR)
  },
  aluminium: {
    20: 35, // VERIFICAR
    70: 30, // VERIFICAR
    90: 28, // VERIFICAR
  },
} as const;

/**
 * Caída de tensión máxima admisible, en % de la tensión nominal.
 * En esta fase solo se usa el límite de vivienda (demostración de la portada);
 * el resto de tramos se añadirán con la calculadora E1.
 */
export const VOLTAGE_DROP_LIMIT_PERCENT = {
  /** Instalación interior de vivienda, cualquier circuito. ITC-BT-19, apdo. 2.2.2. */
  dwellingInterior: 3, // VERIFICAR
} as const;
