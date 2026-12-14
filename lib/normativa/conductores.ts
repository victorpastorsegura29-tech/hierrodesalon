// Identificación de los conductores por el color de su aislamiento.
// Regla del proyecto: los valores normativos viven en /lib/normativa, con su
// referencia al lado.
//
// ITC-BT-19, apartado 2.2.4 («Identificación de conductores»). Comprobado el
// 14/12/2026 con el texto de la instrucción y con la Guía Técnica de
// Aplicación GUÍA-BT-19 del Ministerio:
//   - neutro (o fase que se prevea pasar a neutro): azul claro;
//   - conductor de protección: verde-amarillo;
//   - fases: marrón o negro, y gris cuando hace falta distinguir tres.

/** Papel de cada conductor de un circuito monofásico de vivienda. */
export type ConductorRole = "phase" | "neutral" | "protection";

export interface ConductorIdentification {
  role: ConductorRole;
  /** Nombre para mostrar. */
  name: string;
  /** Color reglamentario, dicho con palabras. */
  colorName: string;
}

/**
 * Conductores de un circuito monofásico, en el orden en que se enseñan.
 * Para la fase se usa el marrón, uno de los colores que admite la instrucción.
 */
export const SINGLE_PHASE_CONDUCTOR_IDENTIFICATION: ReadonlyArray<ConductorIdentification> = [
  { role: "phase", name: "Fase", colorName: "marrón" },
  { role: "neutral", name: "Neutro", colorName: "azul claro" },
  { role: "protection", name: "Protección", colorName: "verde-amarillo" },
];
