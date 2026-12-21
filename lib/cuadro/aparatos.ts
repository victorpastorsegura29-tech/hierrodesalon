// Aparatos del cuadro (de carril DIN) y de la obra (pulsadores y puntos de luz):
// sus bornas, cómo se unen por dentro y cómo se llaman.
//
// Cada borna tiene un papel (fase, neutro o tierra) que sirve para elegir el
// color del cable y para avisar si se cruzan. La posición `x` es la fracción
// del ancho del aparato en la que está la borna (para dibujarla).

export type DeviceKind = "iga" | "id" | "pia" | "tele" | "mint" | "rele" | "cont";
export type FieldKind = "push" | "lamp";
/** Lo que se puede añadir a mano al cuadro o a la obra. */
export type ExtraKind = Exclude<DeviceKind, "iga"> | FieldKind;
export type Role = "L" | "N" | "PE";
/** Colores de cable: fase marrón, fase negra, neutro azul y tierra verde-amarillo (ITC-BT-19, apdo. 2.2.4). */
export type WireColor = "L" | "L2" | "N" | "PE";
/**
 * Cuándo está cerrado un contacto interno: `prot` con la palanca subida, `tele`
 * con el telerruptor encendido, `mint` mientras el minutero cuenta y `coil`
 * con la bobina con tensión.
 */
export type LinkKind = "prot" | "tele" | "mint" | "coil";

export interface TerminalSpec {
  key: string;
  role: Role;
  /** Posición en el ancho del aparato, de 0 a 1. */
  x: number;
  /** Rótulo grabado junto a la borna. */
  label: string;
}

export interface DeviceSpec {
  /** Nombre del aparato. */
  name: string;
  /** Letra con la que se numeran los que se añaden (Q1, TL1...). */
  prefix: string;
  /** Módulos de carril que ocupa (17,5 mm cada uno). */
  modules: number;
  top: readonly TerminalSpec[];
  bottom: readonly TerminalSpec[];
  links: ReadonlyArray<readonly [string, string, LinkKind]>;
  /** Tiene bobina A1-A2. */
  coil: boolean;
  /** Borna por la que le entra la fase y por la que sale hacia lo que alimenta (para el unifilar). */
  input: string;
  output: string;
  /** Es una protección (IGA, diferencial o PIA): tiene palanca y puede saltar. */
  protective: boolean;
  /** Cómo se cablea, en una línea. */
  howTo: string;
}

/** Aparato de dos polos (fase y neutro) con la fase a la izquierda. */
function twoPole(left: number, right: number): Pick<DeviceSpec, "top" | "bottom" | "links" | "input" | "output"> {
  return {
    top: [
      { key: "Lt", role: "L", x: left, label: "L" },
      { key: "Nt", role: "N", x: right, label: "N" },
    ],
    bottom: [
      { key: "Lb", role: "L", x: left, label: "L" },
      { key: "Nb", role: "N", x: right, label: "N" },
    ],
    links: [
      ["Lt", "Lb", "prot"],
      ["Nt", "Nb", "prot"],
    ],
    input: "Lt",
    output: "Lb",
  };
}

export const DEVICES: Record<DeviceKind, DeviceSpec> = {
  iga: {
    name: "Interruptor general automático",
    prefix: "IGA",
    modules: 2,
    ...twoPole(0.25, 0.75),
    coil: false,
    protective: true,
    howTo: "Arriba, fase y neutro de la llegada; abajo, a los diferenciales.",
  },
  id: {
    name: "Interruptor diferencial",
    prefix: "ID",
    modules: 2,
    ...twoPole(0.25, 0.75),
    coil: false,
    protective: true,
    howTo: "Fase y neutro arriba desde el IGA; abajo, a los PIA.",
  },
  pia: {
    name: "Interruptor automático (PIA)",
    prefix: "Q",
    modules: 1,
    ...twoPole(0.27, 0.73),
    coil: false,
    protective: true,
    howTo: "Fase y neutro arriba desde un diferencial; abajo salen al circuito.",
  },
  tele: {
    name: "Telerruptor",
    prefix: "TL",
    modules: 1,
    top: [
      { key: "A1", role: "L", x: 0.27, label: "A1" },
      { key: "1", role: "L", x: 0.73, label: "1" },
    ],
    bottom: [
      { key: "A2", role: "N", x: 0.27, label: "A2" },
      { key: "2", role: "L", x: 0.73, label: "2" },
    ],
    links: [["1", "2", "tele"]],
    coil: true,
    input: "1",
    output: "2",
    protective: false,
    howTo: "Bobina A1-A2: fase a través de los pulsadores y neutro. Contacto 1-2: entra la fase y sale a las lámparas.",
  },
  mint: {
    name: "Automático de escalera",
    prefix: "AE",
    modules: 1,
    top: [
      { key: "L", role: "L", x: 0.27, label: "L" },
      { key: "N", role: "N", x: 0.73, label: "N" },
    ],
    bottom: [
      { key: "P", role: "L", x: 0.27, label: "3" },
      { key: "O", role: "L", x: 0.73, label: "Lám" },
    ],
    links: [["L", "O", "mint"]],
    coil: false,
    input: "L",
    output: "O",
    protective: false,
    howTo: "L y N lo alimentan, a la 3 llega la fase de los pulsadores y de «Lám» sale a las lámparas.",
  },
  rele: {
    name: "Relé",
    prefix: "KA",
    modules: 1,
    top: [
      { key: "A1", role: "L", x: 0.27, label: "A1" },
      { key: "11", role: "L", x: 0.73, label: "11" },
    ],
    bottom: [
      { key: "A2", role: "N", x: 0.27, label: "A2" },
      { key: "14", role: "L", x: 0.73, label: "14" },
    ],
    links: [["11", "14", "coil"]],
    coil: true,
    input: "11",
    output: "14",
    protective: false,
    howTo: "Bobina A1-A2 y contacto abierto 11-14.",
  },
  cont: {
    name: "Contactor",
    prefix: "KM",
    modules: 2,
    top: [
      { key: "A1", role: "L", x: 0.17, label: "A1" },
      { key: "1", role: "L", x: 0.5, label: "1" },
      { key: "3", role: "N", x: 0.83, label: "3" },
    ],
    bottom: [
      { key: "A2", role: "N", x: 0.17, label: "A2" },
      { key: "2", role: "L", x: 0.5, label: "2" },
      { key: "4", role: "N", x: 0.83, label: "4" },
    ],
    links: [
      ["1", "2", "coil"],
      ["3", "4", "coil"],
    ],
    coil: true,
    input: "1",
    output: "2",
    protective: false,
    howTo: "Bobina A1-A2; polos 1-2 para la fase y 3-4 para el neutro.",
  },
};

export interface FieldSpec {
  name: string;
  prefix: string;
  howTo: string;
}

export const FIELD: Record<FieldKind, FieldSpec> = {
  push: { name: "Pulsador", prefix: "S", howTo: "Está en la obra, abajo. Tócalo en el dibujo para pulsarlo." },
  lamp: { name: "Punto de luz", prefix: "E", howTo: "Está en la obra, abajo: fase, neutro y tierra." },
};

/** Nombre corto de lo que se puede añadir, para listas y botones. */
export const EXTRA_NAMES: Record<ExtraKind, string> = {
  id: "Diferencial",
  pia: "PIA",
  tele: "Telerruptor",
  mint: "Automático de escalera",
  rele: "Relé",
  cont: "Contactor",
  push: "Pulsador",
  lamp: "Punto de luz",
};

export function isFieldKind(kind: ExtraKind): kind is FieldKind {
  return kind === "push" || kind === "lamp";
}

export const WIRE_COLORS: Record<WireColor, { role: Role; name: string; hex: string }> = {
  L: { role: "L", name: "marrón", hex: "#7a4a22" },
  L2: { role: "L", name: "negro", hex: "#1d1f24" },
  N: { role: "N", name: "azul", hex: "#2b6fe0" },
  PE: { role: "PE", name: "verde-amarillo", hex: "#1f9b48" },
};

export const ROLE_NAMES: Record<Role, string> = { L: "fase", N: "neutro", PE: "tierra" };

// ---------------------------------------------------------------------------
// Calibres que se ofrecen en pantalla (comerciales habituales, no normativos)
// ---------------------------------------------------------------------------

/** Calibres de PIA que se ofrecen, en A. */
export const BREAKER_CHOICES_A = [6, 10, 16, 20, 25, 32, 40] as const;
/** Calibres de interruptor general que se ofrecen, en A. */
export const MAIN_BREAKER_CHOICES_A = [25, 32, 40, 50, 63] as const;
/** Intensidades de diferencial que se ofrecen, en A (los de 30 mA más vendidos). */
export const RCD_CHOICES_A = [25, 40, 63] as const;
/** Secciones de cable que se ofrecen, en mm². */
export const SECTION_CHOICES_MM2 = [1.5, 2.5, 4, 6, 10, 16] as const;
/** Tiempos del automático de escalera que se ofrecen, en s. */
export const TIMER_CHOICES_S = [10, 20, 60, 180] as const;
