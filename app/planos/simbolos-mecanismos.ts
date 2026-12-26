// Símbolos con los que se dibuja cada mecanismo en el modelo: en la planta 2D,
// en el 3D (una imagen con todos, hecha una vez en un lienzo) y en la leyenda.
// Se definen una sola vez aquí, con piezas sencillas (líneas, aros, arcos y
// puntos) en una caja de −1 a 1 con la Y hacia abajo, y de ahí salen los
// trazados SVG y los dibujos del lienzo.
//
// Son símbolos de la herramienta, inspirados en los que se usan en los planos
// (el aspa en un círculo del punto de luz, la palanca del interruptor, la cara
// del enchufe...). No son los de ninguna norma ni lo pretenden: lo que importa
// es que cada tipo se distinga de un vistazo por su forma, su dibujo y su
// color, también encima de un tubo de cualquier color.

import type { PointKind } from "@/lib/planos/clasificar";
import type { TelecomService } from "@/lib/planos/simbolos-edificio";

export type SymbolShape = "circle" | "square" | "diamond";

/** Pieza del dibujo de un símbolo, en la caja de −1 a 1 (Y hacia abajo). */
export type GlyphPart =
  /** Línea de (x1, y1) a (x2, y2). */
  | { line: [number, number, number, number] }
  /** Aro (circunferencia) de centro (x, y) y radio r. */
  | { ring: [number, number, number] }
  /** Punto relleno de centro (x, y) y radio r. */
  | { dot: [number, number, number] }
  /** Arco de centro (x, y), radio r, de un ángulo a otro (radianes, en el sentido de las agujas del reloj). */
  | { arc: [number, number, number, number, number] }
  /** Línea quebrada (x, y, x, y...); `closed` la cierra y `filled` la rellena. */
  | { poly: number[]; closed?: boolean; filled?: boolean }
  /** Rectángulo de esquina (x, y), ancho y alto. */
  | { rect: [number, number, number, number] };

export interface SymbolSpec {
  /** Nombre del tipo, en singular (fichas y lectores de pantalla). */
  name: string;
  /** Nombre corto en los botones de la leyenda (el del grupo). */
  label: string;
  shape: SymbolShape;
  /** Color del fondo del símbolo. */
  fill: string;
  /** Color del dibujo. */
  ink: string;
  glyph: GlyphPart[];
}

/** Grueso del trazo del dibujo, en la misma caja de −1 a 1. */
export const GLYPH_STROKE = 0.17;
/** Grueso del borde claro que separa el símbolo de lo que tenga detrás, en la misma caja. */
export const SYMBOL_OUTLINE = 0.2;

// Colores (oscuros lo justo para que el dibujo blanco contraste 4,5:1 o más).
const WHITE = "#ffffff";
const INK = "#1c1917";
const COLORS = {
  light: "#facc15",
  switch: "#475569",
  socket: "#1d4ed8",
  wetSocket: "#0e7490",
  appliance: "#c2410c",
  automation: "#6d28d9",
  ev: "#047857",
  telecom: "#0f766e",
  panel: "#111827",
  coax: "#c2410c",
  coaxBroadband: "#9a3412",
  data: "#1d4ed8",
  fiber: "#15803d",
  telecomOther: "#475569",
  pau: "#0f766e",
  register: "#6d28d9",
  enclosure: "#4c1d95",
  meters: "#475569",
  cgp: "#b91c1c",
};

const DEG = Math.PI / 180;

/** Todos los símbolos, en el orden en el que salen en la leyenda (y en la imagen del 3D). */
export const SYMBOLS = {
  // --- Electricidad ---
  panel: {
    name: "Cuadro",
    label: "Cuadro",
    shape: "square",
    fill: COLORS.panel,
    ink: WHITE,
    glyph: [{ line: [-0.52, -0.42, 0.52, -0.42] }, { line: [-0.36, -0.42, -0.36, 0.44] }, { line: [0, -0.42, 0, 0.44] }, { line: [0.36, -0.42, 0.36, 0.44] }],
  },
  light: {
    name: "Punto de luz",
    label: "Luces",
    shape: "circle",
    fill: COLORS.light,
    ink: INK,
    glyph: [{ ring: [0, 0, 0.6] }, { line: [-0.42, -0.42, 0.42, 0.42] }, { line: [-0.42, 0.42, 0.42, -0.42] }],
  },
  switch: {
    name: "Interruptor",
    label: "Interruptores",
    shape: "square",
    fill: COLORS.switch,
    ink: WHITE,
    glyph: [{ ring: [-0.3, 0.3, 0.2] }, { line: [-0.16, 0.16, 0.42, -0.42] }, { line: [0.42, -0.42, 0.62, -0.22] }],
  },
  socket: {
    name: "Enchufe",
    label: "Enchufes",
    shape: "circle",
    fill: COLORS.socket,
    ink: WHITE,
    glyph: [{ ring: [0, 0, 0.6] }, { dot: [-0.25, 0, 0.12] }, { dot: [0.25, 0, 0.12] }],
  },
  wetSocket: {
    name: "Enchufe de baño o cocina",
    label: "Enchufes de baño y cocina",
    shape: "circle",
    fill: COLORS.wetSocket,
    ink: WHITE,
    // Los agujeros del enchufe dentro de una gota de agua.
    glyph: [{ poly: drop(0, -0.74, 0.14, 0.48), closed: true }, { dot: [-0.2, 0.15, 0.1] }, { dot: [0.2, 0.15, 0.1] }],
  },
  cooker: {
    name: "Cocina y horno",
    label: "Cocina y horno",
    shape: "square",
    fill: COLORS.appliance,
    ink: WHITE,
    glyph: [{ ring: [-0.33, -0.33, 0.2] }, { ring: [0.33, -0.33, 0.2] }, { ring: [-0.33, 0.33, 0.2] }, { ring: [0.33, 0.33, 0.2] }],
  },
  washer: {
    name: "Lavadora, lavavajillas o termo",
    label: "Lavadora y termo",
    shape: "square",
    fill: COLORS.appliance,
    ink: WHITE,
    glyph: [{ ring: [0, 0.14, 0.44] }, { dot: [-0.44, -0.56, 0.09] }, { dot: [-0.18, -0.56, 0.09] }],
  },
  dryer: {
    name: "Secadora",
    label: "Secadora",
    shape: "square",
    fill: COLORS.appliance,
    ink: WHITE,
    glyph: [{ ring: [0, 0.14, 0.44] }, { line: [-0.28, -0.74, -0.28, -0.5] }, { line: [0, -0.74, 0, -0.5] }, { line: [0.28, -0.74, 0.28, -0.5] }],
  },
  heating: {
    name: "Calefacción eléctrica",
    label: "Calefacción",
    shape: "square",
    fill: COLORS.appliance,
    ink: WHITE,
    // Radiador: elementos verticales sobre una barra.
    glyph: [{ line: [-0.45, -0.5, -0.45, 0.42] }, { line: [-0.15, -0.5, -0.15, 0.42] }, { line: [0.15, -0.5, 0.15, 0.42] }, { line: [0.45, -0.5, 0.45, 0.42] }, { line: [-0.62, 0.42, 0.62, 0.42] }],
  },
  airConditioning: {
    name: "Aire acondicionado",
    label: "Aire acondicionado",
    shape: "square",
    fill: COLORS.appliance,
    ink: WHITE,
    // Copo de nieve: tres líneas cruzadas.
    glyph: [0, 60, 120].map((angle) => ({ line: [-0.6 * Math.cos(angle * DEG), -0.6 * Math.sin(angle * DEG), 0.6 * Math.cos(angle * DEG), 0.6 * Math.sin(angle * DEG)] as [number, number, number, number] })),
  },
  automation: {
    name: "Domótica o seguridad",
    label: "Domótica",
    shape: "square",
    fill: COLORS.automation,
    ink: WHITE,
    glyph: [{ dot: [0, 0.42, 0.12] }, { arc: [0, 0.42, 0.42, -135 * DEG, -45 * DEG] }, { arc: [0, 0.42, 0.78, -130 * DEG, -50 * DEG] }],
  },
  ev: {
    name: "Recarga de coche eléctrico",
    label: "Recarga de coche",
    shape: "square",
    fill: COLORS.ev,
    ink: WHITE,
    glyph: [{ poly: [0.16, -0.72, -0.34, 0.08, -0.02, 0.08, -0.16, 0.72, 0.34, -0.08, 0.02, -0.08], closed: true, filled: true }],
  },
  telecom: {
    name: "Toma de telecomunicaciones",
    label: "Teleco",
    shape: "diamond",
    fill: COLORS.telecom,
    ink: WHITE,
    // Antena: un mástil con dos brazos.
    glyph: [{ line: [0, 0.5, 0, -0.06] }, { line: [-0.42, -0.48, 0, -0.06] }, { line: [0.42, -0.48, 0, -0.06] }],
  },
  meters: {
    name: "Centralización de contadores",
    label: "Contadores",
    shape: "square",
    fill: COLORS.meters,
    ink: WHITE,
    glyph: [{ ring: [0, 0.06, 0.5] }, { line: [0, 0.06, 0.3, -0.26] }, { dot: [0, 0.06, 0.1] }],
  },
  cgp: {
    name: "Caja general de protección",
    label: "CGP",
    shape: "square",
    fill: COLORS.cgp,
    ink: WHITE,
    // Fusible: un rectángulo con el hilo que lo atraviesa.
    glyph: [{ rect: [-0.2, -0.42, 0.4, 0.84] }, { line: [0, -0.7, 0, 0.7] }],
  },
  // --- Telecomunicaciones ---
  telecomRtv: {
    name: "Toma de radio y televisión (RTV)",
    label: "TV y radio (RTV)",
    shape: "diamond",
    fill: COLORS.coax,
    ink: WHITE,
    glyph: [{ rect: [-0.44, -0.32, 0.88, 0.58] }, { line: [-0.2, 0.46, 0.2, 0.46] }],
  },
  telecomTba: {
    name: "Toma de banda ancha por coaxial (TBA)",
    label: "Banda ancha (TBA)",
    shape: "diamond",
    fill: COLORS.coaxBroadband,
    ink: WHITE,
    // Corte de un coaxial: el vivo dentro de la malla.
    glyph: [{ ring: [0, 0, 0.4] }, { dot: [0, 0, 0.13] }],
  },
  telecomData: {
    name: "Toma de datos y teléfono (RJ45)",
    label: "Datos (RJ45)",
    shape: "diamond",
    fill: COLORS.data,
    ink: WHITE,
    // Boca de un conector RJ45.
    glyph: [{ poly: [-0.42, 0.36, -0.42, -0.12, -0.21, -0.12, -0.21, -0.36, 0.21, -0.36, 0.21, -0.12, 0.42, -0.12, 0.42, 0.36], closed: true }],
  },
  telecomFiber: {
    name: "Toma de fibra óptica",
    label: "Fibra óptica",
    shape: "diamond",
    fill: COLORS.fiber,
    ink: WHITE,
    glyph: [{ dot: [0, 0, 0.15] }, ...[0, 90, 180, 270].map((angle) => ({ line: [0.28 * Math.cos(angle * DEG), 0.28 * Math.sin(angle * DEG), 0.5 * Math.cos(angle * DEG), 0.5 * Math.sin(angle * DEG)] as [number, number, number, number] }))],
  },
  telecomOther: {
    name: "Toma configurable o sin identificar",
    label: "Otras tomas",
    shape: "diamond",
    fill: COLORS.telecomOther,
    ink: WHITE,
    glyph: [{ dot: [-0.3, 0, 0.1] }, { dot: [0, 0, 0.1] }, { dot: [0.3, 0, 0.1] }],
  },
  pau: {
    name: "PAU",
    label: "PAU",
    shape: "square",
    fill: COLORS.pau,
    ink: WHITE,
    // Reparto: una entrada que se abre en dos salidas.
    glyph: [{ line: [-0.56, 0, -0.02, 0] }, { line: [-0.02, 0, 0.5, -0.4] }, { line: [-0.02, 0, 0.5, 0.4] }, { dot: [-0.02, 0, 0.12] }],
  },
  register: {
    name: "Registro secundario",
    label: "Registros secundarios",
    shape: "square",
    fill: COLORS.register,
    ink: WHITE,
    glyph: [{ rect: [-0.46, -0.46, 0.92, 0.92] }, { line: [-0.46, -0.16, 0.46, -0.16] }],
  },
  enclosure: {
    name: "Recinto de telecomunicaciones",
    label: "Recintos",
    shape: "square",
    fill: COLORS.enclosure,
    ink: WHITE,
    // Armario: un bastidor con sus bandejas.
    glyph: [{ rect: [-0.44, -0.56, 0.88, 1.12] }, { line: [-0.44, -0.18, 0.44, -0.18] }, { line: [-0.44, 0.18, 0.44, 0.18] }],
  },
  // --- Red común: de las antenas a la arqueta (al final, para no mover el sitio de los anteriores) ---
  antenna: {
    name: "Mástil con las antenas",
    // En singular: el símbolo es el mástil (uno por edificio), no cada antena que lleva.
    label: "Mástil de antenas",
    shape: "square",
    fill: COLORS.coax,
    ink: WHITE,
    // Antena de varillas: el mástil y tres elementos cada vez más cortos.
    glyph: [{ line: [0, -0.58, 0, 0.6] }, { line: [-0.5, -0.44, 0.5, -0.44] }, { line: [-0.36, -0.14, 0.36, -0.14] }, { line: [-0.22, 0.16, 0.22, 0.16] }],
  },
  tap: {
    name: "Derivador",
    label: "Derivadores",
    shape: "circle",
    fill: COLORS.coax,
    ink: WHITE,
    // La bajante pasa de arriba abajo y deja una salida a un lado.
    glyph: [{ line: [0, -0.62, 0, 0.62] }, { line: [0, 0, 0.58, 0] }, { dot: [0, 0, 0.15] }],
  },
  distributor: {
    name: "Distribuidor del PAU",
    label: "Distribuidores",
    shape: "circle",
    fill: COLORS.coax,
    ink: WHITE,
    // Una entrada que se reparte en tres salidas.
    glyph: [{ line: [-0.62, 0, -0.14, 0] }, { line: [-0.14, 0, 0.44, -0.42] }, { line: [-0.14, 0, 0.56, 0] }, { line: [-0.14, 0, 0.44, 0.42] }],
  },
  chamber: {
    name: "Arqueta de entrada",
    label: "Arqueta de entrada",
    shape: "square",
    fill: COLORS.enclosure,
    ink: WHITE,
    // Tapa de la arqueta: el marco con sus dos diagonales.
    glyph: [{ rect: [-0.5, -0.5, 1, 1] }, { line: [-0.5, -0.5, 0.5, 0.5] }, { line: [-0.5, 0.5, 0.5, -0.5] }],
  },
} satisfies Record<string, SymbolSpec>;

export type SymbolKey = keyof typeof SYMBOLS;

/** Orden fijo de los símbolos (su número es su sitio en la imagen del 3D y en la tabla de visibles). */
export const SYMBOL_KEYS = Object.keys(SYMBOLS) as SymbolKey[];
export const SYMBOL_INDEX = Object.fromEntries(SYMBOL_KEYS.map((key, index) => [key, index])) as Record<SymbolKey, number>;
/** Sitios de la tabla de símbolos visibles en la tarjeta gráfica (cabe alguno más). */
export const SYMBOL_SLOTS = 32;

/** Gota con la punta en (x, tipY) y la parte redonda de centro (x, centerY) y radio r (para el enchufe de baño o cocina). */
function drop(x: number, tipY: number, centerY: number, r: number): number[] {
  // Donde las rectas desde la punta tocan el círculo.
  const reach = Math.asin(r / (centerY - tipY));
  const from = -Math.PI / 2 + (Math.PI / 2 - reach);
  const to = -Math.PI / 2 - (Math.PI / 2 - reach) + Math.PI * 2;
  const points: number[] = [x, tipY];
  const steps = 16;
  for (let i = 0; i <= steps; i++) {
    const angle = from + ((to - from) * i) / steps;
    points.push(x + r * Math.cos(angle), centerY + r * Math.sin(angle));
  }
  return points;
}

// ---------------------------------------------------------------------------
// De cada punto o toma a su símbolo
// ---------------------------------------------------------------------------

/**
 * Símbolo de un punto del modelo eléctrico (`null` si no se dibuja). Un
 * enchufe en un baño o una cocina (`wet`) va al C5 y lleva el símbolo de los
 * enchufes de baño y cocina, como los marcados así en el plano.
 */
export function symbolOfPoint(kind: PointKind, wet = false): SymbolKey | null {
  switch (kind) {
    case "ignored":
      return null;
    case "socket":
      return wet ? "wetSocket" : "socket";
    default:
      return kind;
  }
}

/** Símbolo de una toma del modelo de telecomunicaciones, según sus servicios (el primero que tenga cable propio). */
export function symbolOfOutlet(services: ReadonlyArray<TelecomService>): SymbolKey {
  if (services.includes("rtv")) return "telecomRtv";
  if (services.includes("data")) return "telecomData";
  if (services.includes("tba")) return "telecomTba";
  if (services.includes("fiber")) return "telecomFiber";
  return "telecomOther";
}

// ---------------------------------------------------------------------------
// Trazados
// ---------------------------------------------------------------------------

/** Número con tres decimales como mucho, para que los trazados no pesen. */
const short = (value: number): string => String(Math.round(value * 1000) / 1000);

/** Trazados de un símbolo: el fondo (forma), lo que va con trazo y lo que va relleno. */
export interface SymbolPaths {
  shape: string;
  stroke: string;
  fill: string;
}

/** Medio lado del cuadrado y radio de sus esquinas; punta del rombo (el círculo tiene radio 1). */
const SQUARE_HALF = 0.88;
const SQUARE_CORNER = 0.26;
const DIAMOND_TIP = 1.14;

/** Trazado SVG de una circunferencia entera (dos medios arcos). */
function circlePath(cx: number, cy: number, r: number): string {
  return `M${short(cx - r)} ${short(cy)}a${short(r)} ${short(r)} 0 1 0 ${short(2 * r)} 0a${short(r)} ${short(r)} 0 1 0 ${short(-2 * r)} 0Z`;
}

/** Forma del símbolo centrada en (cx, cy), con «radio» `size`. `grow` la agranda (para el borde). */
export function shapePath(shape: SymbolShape, cx: number, cy: number, size: number, grow = 0): string {
  if (shape === "circle") return circlePath(cx, cy, size * (1 + grow));
  if (shape === "diamond") {
    const tip = size * (DIAMOND_TIP + grow * 1.41);
    return `M${short(cx)} ${short(cy - tip)}L${short(cx + tip)} ${short(cy)}L${short(cx)} ${short(cy + tip)}L${short(cx - tip)} ${short(cy)}Z`;
  }
  const half = size * (SQUARE_HALF + grow);
  const corner = size * (SQUARE_CORNER + grow);
  const l = cx - half;
  const r = cx + half;
  const t = cy - half;
  const b = cy + half;
  const c = short(corner);
  return `M${short(l + corner)} ${short(t)}H${short(r - corner)}A${c} ${c} 0 0 1 ${short(r)} ${short(t + corner)}V${short(b - corner)}A${c} ${c} 0 0 1 ${short(r - corner)} ${short(b)}H${short(l + corner)}A${c} ${c} 0 0 1 ${short(l)} ${short(b - corner)}V${short(t + corner)}A${c} ${c} 0 0 1 ${short(l + corner)} ${short(t)}Z`;
}

/** Trazados del símbolo `key` centrado en (cx, cy), con «radio» `size` (en las unidades del dibujo). */
export function symbolPaths(key: SymbolKey, cx: number, cy: number, size: number): SymbolPaths {
  const spec: SymbolSpec = SYMBOLS[key];
  const x = (value: number) => short(cx + value * size);
  const y = (value: number) => short(cy + value * size);
  let stroke = "";
  let fill = "";
  for (const part of spec.glyph) {
    if ("line" in part) {
      const [x1, y1, x2, y2] = part.line;
      stroke += `M${x(x1)} ${y(y1)}L${x(x2)} ${y(y2)}`;
    } else if ("ring" in part) {
      const [px, py, r] = part.ring;
      stroke += circlePath(cx + px * size, cy + py * size, r * size);
    } else if ("dot" in part) {
      const [px, py, r] = part.dot;
      fill += circlePath(cx + px * size, cy + py * size, r * size);
    } else if ("arc" in part) {
      const [px, py, r, from, to] = part.arc;
      const large = Math.abs(to - from) > Math.PI ? 1 : 0;
      stroke += `M${x(px + r * Math.cos(from))} ${y(py + r * Math.sin(from))}A${short(r * size)} ${short(r * size)} 0 ${large} 1 ${x(px + r * Math.cos(to))} ${y(py + r * Math.sin(to))}`;
    } else if ("poly" in part) {
      let d = "";
      for (let i = 0; i < part.poly.length; i += 2) d += `${i === 0 ? "M" : "L"}${x(part.poly[i])} ${y(part.poly[i + 1])}`;
      if (part.closed) d += "Z";
      if (part.filled) fill += d;
      else stroke += d;
    } else {
      const [rx, ry, w, h] = part.rect;
      stroke += `M${x(rx)} ${y(ry)}H${x(rx + w)}V${y(ry + h)}H${x(rx)}Z`;
    }
  }
  return { shape: shapePath(spec.shape, cx, cy, size), stroke, fill };
}

// ---------------------------------------------------------------------------
// Imagen con todos los símbolos (para el 3D)
// ---------------------------------------------------------------------------

/** Celdas de la imagen de símbolos: columnas y lado de cada celda en píxeles. */
export const ATLAS_COLUMNS = 8;
export const ATLAS_CELL_PX = 64;
/**
 * «Radio» del símbolo dentro de su celda. Con el borde y la sombra, la punta
 * del rombo llega a 31,8 px de los 32 de media celda: así no se mezcla con la
 * celda de al lado al reducir la imagen.
 */
const ATLAS_SYMBOL_PX = 21;

/**
 * Dibuja todos los símbolos en un lienzo, uno por celda, en el orden de
 * `SYMBOL_KEYS`. Cada uno con su borde claro y una sombra fina por fuera para
 * que se lea sobre fondo claro y oscuro.
 */
export function drawSymbolAtlas(canvas: HTMLCanvasElement): boolean {
  const rows = Math.ceil(SYMBOL_SLOTS / ATLAS_COLUMNS);
  canvas.width = ATLAS_COLUMNS * ATLAS_CELL_PX;
  canvas.height = rows * ATLAS_CELL_PX;
  const context = canvas.getContext("2d");
  if (!context || typeof Path2D === "undefined") return false;
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.lineCap = "round";
  context.lineJoin = "round";
  SYMBOL_KEYS.forEach((key, index) => {
    const spec: SymbolSpec = SYMBOLS[key];
    const cx = (index % ATLAS_COLUMNS) * ATLAS_CELL_PX + ATLAS_CELL_PX / 2;
    const cy = Math.floor(index / ATLAS_COLUMNS) * ATLAS_CELL_PX + ATLAS_CELL_PX / 2;
    const size = ATLAS_SYMBOL_PX;
    // Sombra fina y borde claro.
    context.fillStyle = "rgba(15, 23, 42, 0.38)";
    context.fill(new Path2D(shapePath(spec.shape, cx, cy + 0.5, size, SYMBOL_OUTLINE + 0.05)));
    context.fillStyle = "#ffffff";
    context.fill(new Path2D(shapePath(spec.shape, cx, cy, size, SYMBOL_OUTLINE)));
    const paths = symbolPaths(key, cx, cy, size);
    context.fillStyle = spec.fill;
    context.fill(new Path2D(paths.shape));
    context.strokeStyle = spec.ink;
    context.fillStyle = spec.ink;
    context.lineWidth = GLYPH_STROKE * size;
    if (paths.stroke) context.stroke(new Path2D(paths.stroke));
    if (paths.fill) context.fill(new Path2D(paths.fill));
  });
  return true;
}

/** Luminancia relativa de un color #rrggbb (WCAG 2). */
export function relativeLuminance(hex: string): number {
  const value = Number.parseInt(hex.replace("#", ""), 16);
  const channel = (byte: number) => {
    const c = byte / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel((value >> 16) & 255) + 0.7152 * channel((value >> 8) & 255) + 0.0722 * channel(value & 255);
}

/** Contraste entre dos colores (WCAG 2): de 1 a 21. */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

// ---------------------------------------------------------------------------
// Muchos símbolos en pocos trazados (planta 2D)
// ---------------------------------------------------------------------------

/** Trazados de todos los símbolos de un tipo (encendidos o apagados) juntos. */
export interface SymbolLayer {
  symbol: SymbolKey;
  /** `true` si son los atenuados (de otro circuito que el elegido). */
  dim: boolean;
  /** Borde claro de debajo. */
  outline: string;
  shape: string;
  stroke: string;
  fill: string;
}

/**
 * Junta en unos pocos trazados (uno por tipo y por si está atenuado) los
 * símbolos de una lista de sitios: así una planta con cientos de mecanismos
 * sigue siendo un puñado de nodos SVG. `size` en las unidades del dibujo.
 */
export function symbolLayers(items: ReadonlyArray<{ symbol: SymbolKey; x: number; y: number; dim?: boolean }>, size: number): SymbolLayer[] {
  const layers = new Map<string, SymbolLayer>();
  for (const item of items) {
    const dim = item.dim === true;
    const key = `${item.symbol}:${dim ? 1 : 0}`;
    let layer = layers.get(key);
    if (!layer) {
      layer = { symbol: item.symbol, dim, outline: "", shape: "", stroke: "", fill: "" };
      layers.set(key, layer);
    }
    const paths = symbolPaths(item.symbol, item.x, item.y, size);
    layer.outline += shapePath(SYMBOLS[item.symbol].shape, item.x, item.y, size, SYMBOL_OUTLINE);
    layer.shape += paths.shape;
    layer.stroke += paths.stroke;
    layer.fill += paths.fill;
  }
  // Los atenuados primero, para que lo encendido quede por encima.
  return [...layers.values()].sort((a, b) => Number(b.dim) - Number(a.dim) || SYMBOL_INDEX[a.symbol] - SYMBOL_INDEX[b.symbol]);
}

/** Cuántos hay de cada símbolo, en el orden de la leyenda (sin los que no salen). */
export function countSymbols(symbols: Iterable<SymbolKey | null>): Array<{ symbol: SymbolKey; count: number }> {
  const counts = new Map<SymbolKey, number>();
  for (const symbol of symbols) if (symbol) counts.set(symbol, (counts.get(symbol) ?? 0) + 1);
  return SYMBOL_KEYS.filter((key) => counts.has(key)).map((symbol) => ({ symbol, count: counts.get(symbol)! }));
}
