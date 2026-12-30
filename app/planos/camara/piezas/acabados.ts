// Materiales de las piezas que se ven con la cámara. El visor del iPhone las
// ilumina con la luz de la habitación, que en una casa es un punto muy fuerte en
// mitad de lo oscuro: un plástico brillante se queda en blanco por ese lado y no
// se ve nada. Por eso todo lo grande es más bien mate.

/** Cómo es una superficie. */
export interface Skin {
  color: string;
  /** 0 = espejo, 1 = tiza. */
  rough: number;
  /** 1 = metal. */
  metal?: number;
  /** Parte del color que da luz propia. */
  glow?: number;
}

const skin = (color: string, rough: number, metal = 0, glow = 0): Skin => ({ color, rough, metal, glow });

export const SKIN = {
  white: skin("#ecebe6", 0.58),
  /** Fondos y rendijas. */
  dark: skin("#1b1d1e", 0.8),
  hole: skin("#0c0d0d", 0.95),
  black: skin("#222425", 0.6),
  rubber: skin("#1c1d1e", 0.72),
  steel: skin("#c6c8c8", 0.34, 1),
  zinc: skin("#b4b6b5", 0.42, 1),
  gold: skin("#d8b45a", 0.35, 1),
  ceramic: skin("#f4f3ee", 0.4),
  fibre: skin("#2a9a55", 0.5),
} as const;

/** Acabados en los que se vende casi cualquier serie de mecanismos. */
export const FINISHES = {
  white: { name: "Blanco", plate: skin("#ecebe6", 0.55), key: skin("#efeeea", 0.55) },
  silver: { name: "Aluminio", plate: skin("#b3b5b6", 0.46, 0.55), key: skin("#c0c2c3", 0.5, 0.35) },
  black: { name: "Negro", plate: skin("#26282a", 0.62), key: skin("#2b2d2f", 0.62) },
} as const satisfies Record<string, { name: string; plate: Skin; key: Skin }>;

export type FinishKey = keyof typeof FINISHES;
