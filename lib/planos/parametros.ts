// Parámetros de la medición sobre plano y sus valores de partida.
//
// Son criterios de la herramienta que la persona puede cambiar en pantalla
// (alturas de montaje, margen de cable...). No son valores normativos: los
// normativos se toman de /lib/normativa.

import type { LayerRole, PointKind } from "./clasificar";

export type PlanUnit = "mm" | "cm" | "dm" | "m" | "in" | "ft";

/** Metros que mide una unidad de dibujo. */
export const UNIT_FACTORS: Record<PlanUnit, number> = {
  mm: 0.001,
  cm: 0.01,
  dm: 0.1,
  m: 1,
  in: 0.0254,
  ft: 0.3048,
};

export const UNIT_NAMES: Record<PlanUnit, string> = {
  mm: "milímetros",
  cm: "centímetros",
  dm: "decímetros",
  m: "metros",
  in: "pulgadas",
  ft: "pies",
};

/** Valor de la variable $INSUNITS del DXF para cada unidad. */
export const INSUNITS_CODES: Record<number, PlanUnit> = {
  1: "in",
  2: "ft",
  4: "mm",
  5: "cm",
  6: "m",
  14: "dm",
};

/** Tipos de punto que llevan cable y, por tanto, altura de montaje. */
export type WiredKind = Exclude<PointKind, "telecom" | "ev" | "ignored" | "light">;

export interface PlanOptions {
  /** Unidad del dibujo. "auto" = la que diga el archivo o, si no lo dice, la que se deduzca del tamaño. */
  unit: PlanUnit | "auto";
  /** Altura libre de suelo a techo, en metros. */
  ceilingHeightM: number;
  /** Por dónde van los tubos en horizontal. */
  routeLevel: "ceiling" | "floor";
  /** Altura de montaje de cada tipo de mecanismo sobre el suelo, en metros. Los puntos de luz van en el techo. */
  heightsM: Record<WiredKind, number>;
  /** Margen que se añade a los metros medidos para puntas, conexiones y desperdicio, en %. */
  marginPercent: number;
  /** Aislamiento del conductor (fija la temperatura para la caída de tensión). */
  insulation: "PVC" | "XLPE";
  /** Para qué sirve cada capa, cuando se quiere corregir lo que se ha reconocido. */
  layerRoles: Record<string, LayerRole>;
  /** Qué es cada bloque, cuando se quiere corregir lo reconocido. "none" = no es un símbolo eléctrico. */
  blockKinds: Record<string, PointKind | "none">;
  /** Leer también las capas apagadas o inutilizadas. */
  includeHiddenLayers: boolean;
}

export const DEFAULT_PLAN_OPTIONS: PlanOptions = {
  unit: "auto",
  ceilingHeightM: 2.5,
  routeLevel: "ceiling",
  heightsM: {
    // ITC-BT-17, apartado 1.1: en viviendas, los dispositivos de mando y protección
    // quedan entre 1,4 y 2 m del suelo (comprobado el 2026-12-14 con el texto de la
    // instrucción y con la guía técnica del Ministerio). 1,6 m es criterio de la herramienta.
    panel: 1.6,
    switch: 1.1,
    socket: 0.3,
    wetSocket: 1.1,
    cooker: 0.3,
    washer: 0.3,
    heating: 0.3,
    airConditioning: 2.2,
    dryer: 0.3,
    automation: 1.5,
  },
  marginPercent: 10,
  insulation: "PVC",
  layerRoles: {},
  blockKinds: {},
  includeHiddenLayers: false,
};

/** Número de conductores de un circuito monofásico de vivienda: fase, neutro y protección. */
export const SINGLE_PHASE_CONDUCTORS = 3;
