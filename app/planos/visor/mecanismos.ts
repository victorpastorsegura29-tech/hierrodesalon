// Mecanismos y armarios del modelo 3D: enchufes, interruptores, tomas, puntos
// de luz, cuadros, contadores y registros, hechos con unas pocas piezas de
// partida (caja, cilindro, base de enchufe y difusor).
//
// Las medidas son las habituales de cada aparato y solo sirven para dibujarlo.

import type { PointScene } from "@/lib/planos/escena";
import type { Light } from "@/lib/planos/luz";
import { TELECOM_COLORS } from "../colores";
import { SYMBOL_INDEX, type SymbolKey } from "../simbolos-mecanismos";
import { Assembly, type InstanceLook, type InstanceSet } from "./piezas";

/** Colores fijos de las piezas (no cambian con el tema). */
export const PIECE_COLORS = {
  white: "#f3f4f7",
  offWhite: "#e4e7ec",
  dark: "#1c2333",
  body: "#cdd3de",
  smoked: "#8ea3c4",
  lamp: "#fff1d0",
  metal: "#c3c8d0",
  brass: "#c9a24a",
  meters: "#7b8794",
  slate: "#475569",
};

/** Placa de un mecanismo: lado de la caja, lado de la placa y fondos. */
const BOX_M = 0.076;
const PLATE_M = 0.084;
const BOX_DEPTH_M = 0.024;
const PLATE_DEPTH_M = 0.0115;
/** Lo que asoma alrededor de la placa el filete con el color de su circuito. */
const STRIPE_M = 0.0018;
/** Hasta dónde sale un mecanismo de la pared. */
const FRONT_M = BOX_DEPTH_M + PLATE_DEPTH_M;
/** Cuadro: alto, fondo y ancho de un módulo. */
const PANEL_HEIGHT_M = 0.42;
const PANEL_DEPTH_M = 0.1;
const MODULE_M = 0.018;
const DEVICE_HEIGHT_M = 0.082;
/** Plafón de techo: radio y lo que cuelga. */
const LAMP_RADIUS_M = 0.135;
const LAMP_DROP_M = 0.055;

export interface MechanismPlace {
  /** Sitio en el mundo. */
  x: number;
  y: number;
  z: number;
  floorIndex: number;
  /** Canal del circuito, símbolo con el que se dibuja y luz que recibe. */
  channel: number;
  symbol: SymbolKey | null;
  light: Light;
  room: number;
}

const symbolIndex = (symbol: SymbolKey | null): number => (symbol ? SYMBOL_INDEX[symbol] : -1);

/** Dibuja un mecanismo. `channelOf` y `colorOf` dan el canal y el color de cada circuito. */
export function addMechanism(instances: InstanceSet, point: PointScene, spot: MechanismPlace, colorOf: (id: string) => string, channelOf: (id: string | null) => number, stripe: string) {
  const rotY = point.facing ? Math.atan2(point.facing.x, -point.facing.y) : 0;
  const group = new Assembly(instances, spot.x, spot.y, spot.z, rotY, spot.floorIndex, { channel: spot.channel, symbol: symbolIndex(spot.symbol), light: spot.light, room: spot.room });
  const box = (x: number, y: number, z: number, w: number, h: number, d: number, color: string, bevel = 0, look: Partial<InstanceLook> = {}) => group.put("litBox", x, y, z, w, h, d, color, { bevel, ...look });
  /** Caja de superficie con el filete del color del circuito alrededor. */
  const backBox = (size = 0) => {
    box(0, 0, BOX_DEPTH_M / 2, BOX_M + size, BOX_M + size, BOX_DEPTH_M, PIECE_COLORS.offWhite, 0.004);
    group.put("unlitBox", 0, 0, BOX_DEPTH_M + 0.0012, PLATE_M + size + STRIPE_M * 2, PLATE_M + size + STRIPE_M * 2, 0.0028, stripe);
  };
  const plate = (size = 0) => box(0, 0, BOX_DEPTH_M + 0.0026 + PLATE_DEPTH_M / 2, PLATE_M + size, PLATE_M + size, PLATE_DEPTH_M, PIECE_COLORS.white, 0.0028);
  const front = FRONT_M + 0.0026;
  switch (point.kind) {
    case "light":
      group.put("litCylinder", 0, -0.009, 0, LAMP_RADIUS_M + 0.008, 0.018, LAMP_RADIUS_M + 0.008, PIECE_COLORS.white, { bevel: 0.004 });
      group.put("lampDome", 0, -0.018, 0, LAMP_RADIUS_M, LAMP_DROP_M, LAMP_RADIUS_M, PIECE_COLORS.lamp);
      break;
    case "panel":
      addPanel(group, point, colorOf, channelOf);
      break;
    case "switch":
      backBox();
      plate();
      box(0, 0, front - 0.0005, 0.057, 0.057, 0.004, PIECE_COLORS.offWhite, 0.0012);
      // La tecla, un poco basculada como cuando está encendida.
      box(0, 0.0005, front + 0.003, 0.054, 0.054, 0.0075, PIECE_COLORS.white, 0.0022, { rotX: 0.085 });
      break;
    case "telecom":
      backBox();
      plate();
      addOutlet(group, spot.symbol, front);
      break;
    case "automation":
      // Mando de pared: pantalla y dos teclas.
      backBox(0.012);
      plate(0.014);
      box(0, 0.008, front, 0.07, 0.05, 0.003, PIECE_COLORS.dark, 0.0012);
      group.put("unlitBox", 0, 0.012, front + 0.0018, 0.026, 0.012, 0.0008, "#8fd3ff");
      for (const side of [-1, 1]) box(side * 0.018, -0.032, front, 0.026, 0.009, 0.004, PIECE_COLORS.offWhite, 0.0015);
      break;
    case "ev":
      addWallbox(group);
      break;
    case "cooker":
      // Base de 25 A: más grande y con tres clavijas planas.
      backBox(0.014);
      group.put("socketFace", 0, 0, BOX_DEPTH_M + 0.0026 + 0.009, PLATE_M + 0.016, PLATE_M + 0.016, 0.018, PIECE_COLORS.white, { bevel: 0.0028 });
      box(0, 0.017, BOX_DEPTH_M + 0.0066, 0.015, 0.0045, 0.001, PIECE_COLORS.dark);
      for (const side of [-1, 1]) box(side * 0.013, -0.008, BOX_DEPTH_M + 0.0066, 0.0045, 0.015, 0.001, PIECE_COLORS.dark);
      break;
    default: {
      // Base schuko: hueco redondo, dos alvéolos y las dos pletinas de tierra.
      backBox();
      group.put("socketFace", 0, 0, BOX_DEPTH_M + 0.0026 + 0.008, PLATE_M, PLATE_M, 0.016, PIECE_COLORS.white, { bevel: 0.0028 });
      const deep = BOX_DEPTH_M + 0.0026 + 0.0026;
      for (const side of [-1, 1]) {
        group.disc("litCylinder", side * 0.0095, 0, deep + 0.0004, 0.0027, 0.0012, PIECE_COLORS.dark);
        box(0, side * 0.0295, deep + 0.004, 0.007, 0.0035, 0.008, PIECE_COLORS.brass, 0.0008);
      }
      if (point.kind === "wetSocket" || point.wet) {
        // En baños y cocinas, con tapa.
        box(0, PLATE_M / 2 - 0.002, front + 0.004, PLATE_M * 0.9, 0.006, 0.006, PIECE_COLORS.offWhite, 0.0015);
      }
    }
  }
}

/** Toma de telecomunicaciones con el conector de su servicio. */
function addOutlet(group: Assembly, symbol: SymbolKey | null, front: number) {
  const dark = (x: number, y: number, w: number, h: number) => group.put("litBox", x, y, front + 0.0006, w, h, 0.002, PIECE_COLORS.dark, { bevel: 0.0006 });
  switch (symbol) {
    case "telecomRtv":
    case "telecomTba":
      // Dos conectores coaxiales: TV y satélite (o el del operador).
      for (const side of [-1, 1]) {
        group.disc("litCylinder", side * 0.017, 0.002, front + 0.0035, 0.0068, 0.008, PIECE_COLORS.metal, { bevel: 0.001 });
        group.disc("litCylinder", side * 0.017, 0.002, front + 0.0078, 0.0036, 0.001, PIECE_COLORS.dark);
      }
      group.put("unlitBox", 0, -0.026, front + 0.0006, 0.03, 0.0035, 0.001, symbol === "telecomRtv" ? TELECOM_COLORS.coax : TELECOM_COLORS.other);
      break;
    case "telecomFiber":
      // Adaptador óptico, verde como los de casa.
      group.put("litBox", 0, 0, front + 0.006, 0.013, 0.024, 0.012, "#2f9e5b", { bevel: 0.0015 });
      dark(0, 0, 0.005, 0.01);
      break;
    default:
      // Uno o dos conectores RJ45.
      for (const side of [-1, 1]) {
        group.put("litBox", side * 0.0125, 0.003, front + 0.0004, 0.021, 0.026, 0.0024, PIECE_COLORS.offWhite, { bevel: 0.0008 });
        dark(side * 0.0125, 0.002, 0.0135, 0.0115);
        group.put("litBox", side * 0.0125, 0.0085, front + 0.0011, 0.006, 0.004, 0.002, PIECE_COLORS.dark);
      }
  }
}

/** Cuadro: envolvente, carriles con sus aparatos y puerta transparente. */
function addPanel(group: Assembly, point: PointScene, colorOf: (id: string) => string, channelOf: (id: string | null) => number) {
  const width = point.widthM ?? 0.3;
  const circuits = point.circuitIds;
  const box = (x: number, y: number, z: number, w: number, h: number, d: number, color: string, bevel = 0, look: Partial<InstanceLook> = {}) => group.put("litBox", x, y, z, w, h, d, color, { bevel, ...look });
  box(0, 0, PANEL_DEPTH_M / 2 - 0.004, width, PANEL_HEIGHT_M, PANEL_DEPTH_M - 0.008, PIECE_COLORS.body, 0.006);
  // Tapa blanca: solo asoma el morro de los aparatos por sus ventanas.
  box(0, 0, PANEL_DEPTH_M - 0.006, width - 0.026, PANEL_HEIGHT_M - 0.026, 0.008, PIECE_COLORS.white, 0.003);
  const heads = Math.max(1, Math.ceil(circuits.length / 5));
  const perRow = Math.max(1, Math.floor((width - 0.05) / MODULE_M));
  // Primero el general y los diferenciales; debajo, un automático por circuito.
  const rows: Array<Array<{ modules: number; lever: string; id: string | null; test?: boolean }>> = [[{ modules: 2, lever: "#2b3a55", id: null }, ...Array.from({ length: heads }, () => ({ modules: 2, lever: "#2b3a55", id: null, test: true }))]];
  for (let i = 0; i < circuits.length; i += perRow) rows.push(circuits.slice(i, i + perRow).map((id) => ({ modules: 1, lever: colorOf(id), id })));
  const pitch = Math.min(0.135, (PANEL_HEIGHT_M - 0.07) / rows.length);
  const scale = Math.min(1, pitch / 0.105);
  rows.forEach((row, line) => {
    const y = ((rows.length - 1) / 2 - line) * pitch;
    const total = row.reduce((sum, item) => sum + item.modules, 0) * MODULE_M;
    const squeeze = Math.min(1, (width - 0.045) / total);
    box(0, y, PANEL_DEPTH_M - 0.0015, Math.min(width - 0.036, total * squeeze + 0.012), DEVICE_HEIGHT_M * 0.62 * scale, 0.002, PIECE_COLORS.dark);
    let x = (-total * squeeze) / 2;
    for (const item of row) {
      const w = item.modules * MODULE_M * squeeze;
      const cx = x + w / 2;
      x += w;
      box(cx, y, PANEL_DEPTH_M + 0.003, w - 0.0014, DEVICE_HEIGHT_M * 0.56 * scale, 0.009, PIECE_COLORS.offWhite, 0.0012);
      // La maneta lleva el color de su circuito: se enciende y se apaga con él.
      group.put("unlitBox", cx, y + 0.005 * scale, PANEL_DEPTH_M + 0.0115, Math.min(w * 0.62, 0.02), 0.017 * scale, 0.009, item.lever, { channel: item.id ? channelOf(item.id) : undefined });
      if (item.test) box(cx + w * 0.3, y - 0.014 * scale, PANEL_DEPTH_M + 0.0082, 0.005, 0.005, 0.003, "#e8b84a", 0.0008);
    }
  });
  // Puerta: cerco y cristal ahumado, con su tirador.
  const frameW = width - 0.008;
  const frameH = PANEL_HEIGHT_M - 0.008;
  const doorZ = PANEL_DEPTH_M + 0.024;
  for (const side of [-1, 1]) {
    box(side * (frameW / 2 - 0.007), 0, doorZ, 0.014, frameH, 0.01, PIECE_COLORS.body, 0.003);
    box(0, side * (frameH / 2 - 0.007), doorZ, frameW - 0.028, 0.014, 0.01, PIECE_COLORS.body, 0.003);
  }
  box(frameW / 2 - 0.012, 0, doorZ + 0.008, 0.01, 0.05, 0.01, PIECE_COLORS.slate, 0.003);
  group.put("glassBox", 0, 0, doorZ, frameW - 0.026, frameH - 0.026, 0.004, PIECE_COLORS.smoked, { opacity: 0.26 });
}

/** Punto de recarga de coche: caja, testigo y manguera con su conector. */
function addWallbox(group: Assembly) {
  const box = (x: number, y: number, z: number, w: number, h: number, d: number, color: string, bevel = 0) => group.put("litBox", x, y, z, w, h, d, color, { bevel });
  box(0, 0, 0.055, 0.2, 0.32, 0.11, PIECE_COLORS.white, 0.022);
  box(0, 0.045, 0.111, 0.15, 0.17, 0.006, PIECE_COLORS.dark, 0.008);
  group.put("unlitBox", 0, 0.105, 0.1148, 0.09, 0.008, 0.001, "#35d07f");
  // Conector colgado en su soporte y la manguera, que baja y vuelve a subir.
  group.put("litCylinder", 0, -0.085, 0.128, 0.03, 0.036, 0.03, PIECE_COLORS.slate, { bevel: 0.006, rotX: Math.PI / 2 });
  group.put("litCylinder", 0, -0.115, 0.15, 0.021, 0.09, 0.021, PIECE_COLORS.dark, { bevel: 0.006 });
  const cable = 0.0085;
  group.put("litCylinder", 0, -0.33, 0.15, cable, 0.36, cable, PIECE_COLORS.dark);
  group.put("litCylinder", -0.075, -0.34, 0.06, cable, 0.36, cable, PIECE_COLORS.dark);
  box(-0.0375, -0.515, 0.105, 0.09, cable * 2, cable * 2, PIECE_COLORS.dark, 0.006);
  box(0, -0.515, 0.13, cable * 2, cable * 2, 0.05, PIECE_COLORS.dark, 0.006);
  box(-0.075, -0.515, 0.08, cable * 2, cable * 2, 0.05, PIECE_COLORS.dark, 0.006);
}

/** Armarios y piezas comunes de un edificio, puestos en el suelo o en la pared. */
export type CabinetKind = "meters" | "cgp" | "pau" | "register" | "enclosure" | "headend" | "mainRegisters" | "tap" | "distributor" | "chamber";

/** Lo que cambia de una pieza a otra del mismo tipo. */
export interface CabinetDetail {
  /** Recinto: si lleva la cabecera de RTV y si lleva los registros principales. */
  headend?: boolean;
  mainRegisters?: boolean;
  /** Derivador o distribuidor: número de salidas. */
  outputs?: number;
  /** Derivador: lado por el que salen los cables a los PAU (−1 o 1) y extremo en el que lleva la carga si es el último (−1 abajo, 1 arriba). */
  side?: -1 | 1;
  load?: -1 | 1;
  /** Arqueta: largo y ancho de la tapa, en metros. */
  lid?: readonly [number, number];
}

type BoxPut = (x: number, y: number, z: number, w: number, h: number, d: number, tone: string, bevel?: number) => void;

/**
 * Cabecera de RTV vista de frente: la fuente y los amplificadores en su
 * carril, cada uno con la banda del color del coaxial. `z` es la cara en la
 * que se apoya y `side` hacia dónde mira (−1 o 1).
 */
function headendModules(box: BoxPut, y: number, z: number, side: number) {
  box(0, y, z + side * 0.003, 0.64, 0.36, 0.006, PIECE_COLORS.dark, 0.004);
  for (let i = 0; i < 6; i++) {
    const x = (i - 2.5) * 0.097;
    box(x, y, z + side * 0.012, 0.085, 0.3, 0.012, i === 0 ? PIECE_COLORS.slate : PIECE_COLORS.body, 0.004);
    if (i === 0) {
      box(x, y + 0.11, z + side * 0.019, 0.018, 0.018, 0.002, "#22c55e");
      continue;
    }
    box(x, y + 0.115, z + side * 0.019, 0.07, 0.04, 0.002, TELECOM_COLORS.coax);
    box(x, y - 0.1, z + side * 0.02, 0.016, 0.016, 0.004, PIECE_COLORS.brass, 0.002);
  }
}

/** Registros principales vistos de frente: los paneles de pares, de coaxial y de fibra, cada uno con el color de su red. */
function mainRegisterPanels(box: BoxPut, y: number, z: number, side: number) {
  box(0, y, z + side * 0.003, 0.64, 0.4, 0.006, PIECE_COLORS.dark, 0.004);
  [TELECOM_COLORS.utp, TELECOM_COLORS.coax, TELECOM_COLORS.fiber].forEach((tone, i) => {
    const x = (i - 1) * 0.207;
    box(x, y, z + side * 0.012, 0.19, 0.34, 0.012, PIECE_COLORS.body, 0.004);
    box(x, y + 0.135, z + side * 0.019, 0.17, 0.04, 0.002, tone);
    for (let row = 0; row < 4; row++) box(x, y + 0.07 - row * 0.058, z + side * 0.019, 0.15, 0.026, 0.002, PIECE_COLORS.slate);
  });
}

export function addCabinet(instances: InstanceSet, kind: CabinetKind, spot: MechanismPlace, color: string, detail: CabinetDetail = {}) {
  const group = new Assembly(instances, spot.x, spot.y, spot.z, 0, spot.floorIndex, { channel: spot.channel, symbol: symbolIndex(spot.symbol), light: spot.light, room: spot.room });
  const box: BoxPut = (x, y, z, w, h, d, tone, bevel = 0) => group.put("litBox", x, y, z, w, h, d, tone, { bevel });
  switch (kind) {
    case "meters": {
      // Centralización: módulos con un contador en cada ventana.
      box(0, 0, 0, 1.2, 1.5, 0.28, color, 0.01);
      for (let column = 0; column < 4; column++) {
        for (let row = 0; row < 3; row++) {
          const x = (column - 1.5) * 0.285;
          const y = (1 - row) * 0.42 + 0.06;
          for (const side of [-1, 1]) {
            box(x, y, side * 0.142, 0.25, 0.36, 0.008, PIECE_COLORS.body, 0.004);
            box(x, y + 0.03, side * 0.148, 0.13, 0.18, 0.01, PIECE_COLORS.white, 0.008);
            box(x, y + 0.065, side * 0.154, 0.085, 0.032, 0.002, "#a9b89a");
          }
        }
      }
      break;
    }
    case "cgp":
      box(0, 0, 0, 0.45, 0.6, 0.18, color, 0.012);
      for (const side of [-1, 1]) {
        box(0, 0, side * 0.093, 0.4, 0.55, 0.008, color, 0.006);
        box(0, 0.1, side * 0.099, 0.12, 0.12, 0.002, "#f2c230", 0.004);
        box(0, 0.1, side * 0.1008, 0.018, 0.066, 0.002, PIECE_COLORS.dark);
        box(0.17, -0.02, side * 0.1, 0.018, 0.06, 0.012, PIECE_COLORS.dark, 0.003);
      }
      break;
    case "pau":
    case "register": {
      const [w, h, d] = kind === "pau" ? [0.3, 0.4, 0.08] : [0.45, 0.45, 0.15];
      box(0, 0, 0, w, h, d, color, 0.008);
      for (const side of [-1, 1]) {
        box(0, 0, side * (d / 2 + 0.002), w - 0.03, h - 0.03, 0.006, PIECE_COLORS.white, 0.004);
        for (let i = 0; i < 4; i++) box(0, h / 2 - 0.06 - i * 0.016, side * (d / 2 + 0.0054), w * 0.5, 0.006, 0.001, PIECE_COLORS.slate);
      }
      break;
    }
    case "enclosure":
      // Recinto: armario de dos puertas con rejilla y, a la vista, el equipo que lleva dentro.
      box(0, 0, 0, 0.8, 1.8, 0.42, color, 0.012);
      for (const side of [-1, 1]) {
        for (const half of [-1, 1]) {
          box(half * 0.195, 0, side * 0.213, 0.37, 1.72, 0.01, color, 0.006);
          for (let i = 0; i < 5; i++) box(half * 0.195, 0.74 - i * 0.03, side * 0.2186, 0.2, 0.012, 0.002, PIECE_COLORS.dark);
          box(half * 0.035, 0, side * 0.222, 0.016, 0.14, 0.014, PIECE_COLORS.metal, 0.004);
        }
        if (detail.headend) headendModules(box, 0.33, side * 0.218, side);
        if (detail.mainRegisters) mainRegisterPanels(box, -0.42, side * 0.218, side);
      }
      break;
    case "headend":
    case "mainRegisters":
      // Sin recinto dibujado: el equipo en su placa, colgado junto a la vertical.
      box(0, 0, 0, 0.68, kind === "headend" ? 0.4 : 0.44, 0.05, color, 0.008);
      for (const side of [-1, 1]) (kind === "headend" ? headendModules : mainRegisterPanels)(box, 0, side * 0.025, side);
      break;
    case "tap": {
      // Derivador: la bajante entra por un extremo y sigue por el otro; las salidas a los PAU, por un lado.
      const outputs = Math.max(1, detail.outputs ?? 2);
      const side = detail.side ?? 1;
      box(0, 0, 0, 0.06, 0.09, 0.032, PIECE_COLORS.metal, 0.004);
      for (const face of [-1, 1]) box(0, 0.018, face * 0.0165, 0.046, 0.022, 0.002, color);
      for (const end of [-1, 1] as const) {
        // En el último, la salida de paso se cierra con una carga.
        const closed = detail.load === end;
        const radius = closed ? 0.011 : 0.008;
        group.put("litCylinder", 0, end * (closed ? 0.062 : 0.054), 0, radius, closed ? 0.034 : 0.018, radius, closed ? PIECE_COLORS.dark : PIECE_COLORS.brass, { bevel: 0.002 });
      }
      const pitch = 0.076 / outputs;
      for (let i = 0; i < outputs; i++) box(side * 0.038, (i - (outputs - 1) / 2) * pitch, 0, 0.016, Math.min(0.012, pitch * 0.6), 0.012, PIECE_COLORS.brass, 0.002);
      break;
    }
    case "distributor": {
      // Distribuidor: la entrada por arriba, del PAU, y una salida por abajo para cada toma.
      const outputs = Math.max(1, detail.outputs ?? 2);
      box(0, 0, 0, 0.12, 0.046, 0.03, PIECE_COLORS.metal, 0.004);
      for (const face of [-1, 1]) box(0, 0.004, face * 0.0155, 0.1, 0.016, 0.002, color);
      group.put("litCylinder", 0, 0.034, 0, 0.008, 0.024, 0.008, PIECE_COLORS.brass, { bevel: 0.002 });
      const pitch = Math.min(0.03, 0.104 / outputs);
      const radius = Math.min(0.007, pitch * 0.36);
      for (let i = 0; i < outputs; i++) group.put("litCylinder", (i - (outputs - 1) / 2) * pitch, -0.031, 0, radius, 0.018, radius, PIECE_COLORS.brass, { bevel: 0.0015 });
      break;
    }
    case "chamber": {
      // Arqueta de entrada: el marco a ras de la acera y la tapa, con su marca.
      const [long, wide] = detail.lid ?? [0.4, 0.4];
      box(0, 0, 0, long + 0.14, 0.05, wide + 0.14, PIECE_COLORS.slate, 0.006);
      box(0, 0.028, 0, long, 0.012, wide, PIECE_COLORS.metal, 0.004);
      box(0, 0.0345, 0, long * 0.7, 0.002, 0.024, PIECE_COLORS.dark);
      box(0, 0.0345, 0, 0.024, 0.002, wide * 0.7, PIECE_COLORS.dark);
      box(long * 0.3, 0.0345, wide * 0.3, 0.07, 0.002, 0.07, color);
    }
  }
}

/** Antenas de un mástil, de arriba abajo en el orden en el que se montan. */
export type MastAntenna = "uhf" | "dab" | "fm";
const MAST_ORDER: readonly MastAntenna[] = ["uhf", "dab", "fm"];
const MAST_RADIUS_M = 0.022;
/** Grueso de las varillas: algo más que las de verdad, para que se vean sin acercarse mucho. */
const ROD_M = 0.012;
/** Lo que queda cada antena por debajo de la punta de un mástil de 3 m (en uno más corto se aprietan). */
const MAST_SLOTS_M = [0.16, 0.8, 1.38];

/**
 * Mástil con sus antenas. `spot` es su pie, a la altura de la cubierta, y
 * `anchorM` lo que baja el tubo por debajo de ella hasta el muro en el que se
 * sujeta (0 si se apoya en la cubierta con su placa).
 */
export function addMast(instances: InstanceSet, spot: MechanismPlace, heightM: number, anchorM: number, antennas: ReadonlyArray<MastAntenna>) {
  const look = { channel: spot.channel, symbol: symbolIndex(spot.symbol), light: spot.light, room: spot.room };
  const group = new Assembly(instances, spot.x, spot.y, spot.z, 0, spot.floorIndex, look);
  const box: BoxPut = (x, y, z, w, h, d, tone, bevel = 0) => group.put("litBox", x, y, z, w, h, d, tone, { bevel });
  // Las varillas, en gris oscuro: contra el cielo claro del modelo, el aluminio de verdad no se vería.
  const rod = PIECE_COLORS.slate;
  group.put("litCylinder", 0, (heightM - anchorM) / 2, 0, MAST_RADIUS_M, heightM + anchorM, MAST_RADIUS_M, PIECE_COLORS.meters, { bevel: 0.003 });
  group.put("litCylinder", 0, heightM + 0.008, 0, MAST_RADIUS_M + 0.005, 0.016, MAST_RADIUS_M + 0.005, PIECE_COLORS.dark, { bevel: 0.003 });
  if (anchorM > 0.05) {
    // Garras que lo sujetan al muro.
    for (const share of [0.25, 0.8]) box(0, -anchorM * share, 0, 0.1, 0.03, 0.1, PIECE_COLORS.slate, 0.004);
  } else box(0, 0.012, 0, 0.22, 0.024, 0.22, PIECE_COLORS.slate, 0.004);

  const squeeze = Math.min(1, heightM / 3);
  MAST_ORDER.filter((kind) => antennas.includes(kind)).forEach((kind, index) => {
    const y = heightM - MAST_SLOTS_M[index] * squeeze;
    if (kind === "uhf") {
      // Antena de varillas de la TDT: reflector, dipolo y directores sobre su barra.
      const z = MAST_RADIUS_M + 0.012;
      box(0.17, y, z, 1.02, 0.024, 0.024, rod, 0.003);
      for (const i of [-2, -1, 0, 1, 2]) box(-0.33 + Math.abs(i) * 0.035, y + i * 0.075, z, ROD_M, ROD_M, 0.4, rod);
      box(-0.12, y, z, 0.014, 0.034, 0.3, PIECE_COLORS.dark, 0.004);
      box(-0.12, y - 0.036, z, 0.05, 0.04, 0.06, PIECE_COLORS.white, 0.006);
      for (let i = 0; i < 9; i++) box(-0.02 + i * 0.085, y + 0.016, z, ROD_M, ROD_M, 0.21 - i * 0.008, rod);
    } else if (kind === "dab") {
      // Antena de la radio digital: tres varillas en vertical.
      const z = -(MAST_RADIUS_M + 0.012);
      box(0.12, y, z, 0.56, 0.024, 0.024, rod, 0.003);
      box(-0.14, y, z, ROD_M, 0.78, ROD_M, rod);
      box(0.1, y, z, 0.014, 0.7, 0.014, PIECE_COLORS.dark);
      box(0.1, y, z - 0.024, 0.05, 0.05, 0.03, PIECE_COLORS.white, 0.006);
      box(0.37, y, z, ROD_M, 0.62, ROD_M, rod);
    } else {
      // Antena de FM: un aro en horizontal, sujeto al mástil por un lado.
      const radius = 0.25;
      const sides = 16;
      const chord = 2 * radius * Math.tan(Math.PI / sides) + 0.004;
      const [cx, cy, cz] = group.at(-(radius + MAST_RADIUS_M), y, 0);
      for (let i = 0; i < sides; i++) new Assembly(instances, cx, cy, cz, (i / sides) * Math.PI * 2, spot.floorIndex, look).put("litBox", radius, 0, 0, 0.016, 0.016, chord, rod);
      box(-MAST_RADIUS_M - 0.012, y, 0, 0.05, 0.05, 0.05, PIECE_COLORS.white, 0.006);
    }
  });
}
