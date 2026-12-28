// Esquema unifilar que se dibuja solo a partir de los cables: cada aparato
// cuelga del que le da la fase, y las salidas quedan abajo.
//
// Si no cabe en el ancho disponible (la pantalla de un móvil o una hoja A4),
// se parte en bandas: un tronco baja por la izquierda y de él sale la barra de
// cada banda, como en los esquemas de los cuadros grandes.
//
// Aquí solo hay geometría: quien lo pinta (la pantalla o el PDF) decide los
// colores y qué tramos tienen tensión.

import { DEVICES, type DeviceKind } from "./aparatos";
import type { Panel } from "./modelo";
import { TREE_ROOT, type FeedTree } from "./red";

export const SINGLE_LINE = {
  /** Ancho de cada columna (una salida o un aparato sin nada debajo). */
  column: 66,
  /** Alto de cada nivel: el símbolo y el tramo hasta el siguiente. */
  level: 90,
  /** Alto de un símbolo. */
  symbol: 58,
  /** Del pie de un aparato a la barra de la que cuelgan los suyos. */
  bus: 16,
  margin: 28,
  /** Alto de la llegada, arriba del todo. */
  top: 34,
  /** Alto del rótulo de una salida: el punto, el nombre y el cable. */
  leaf: 50,
  /** Hueco entre bandas. */
  bandGap: 26,
  /** Sitio a la derecha de un símbolo para su rótulo. */
  label: 46,
} as const;

export interface SingleLineLayout {
  /** Centro y parte de arriba de cada aparato y de cada salida (y de la llegada). */
  pos: Record<string, { x: number; y: number }>;
  /** Tramo que sale de cada aparato hacia los que cuelgan de él: lleva la tensión de su salida. */
  buses: Array<{ parent: string; d: string }>;
  /** Tramo que baja a cada aparato o salida: lleva la tensión de su entrada. */
  drops: Array<{ child: string; d: string }>;
  /** Bandas en las que se ha partido (1 si cabe entero). */
  bands: number;
  /** Dónde se puede cortar para seguir en otra hoja: entre dos bandas. `open`, los aparatos cuyo tronco sigue por debajo. */
  breaks: Array<{ y: number; open: string[] }>;
  width: number;
  height: number;
}

/**
 * Coloca el esquema. Con `maxWidth` se parte en bandas si no cabe; sin él
 * sale en una sola, tan ancho como haga falta.
 */
export function layoutSingleLine(panel: Panel, tree: FeedTree, maxWidth = Infinity): SingleLineLayout | null {
  const childrenOf = (id: string) => tree.children[id] ?? [];
  if (childrenOf(TREE_ROOT).length === 0) return null;
  const { column, level, symbol, bus, margin, top, leaf, bandGap, label } = SINGLE_LINE;
  const deviceIds = new Set(panel.devices.map((device) => device.id));
  const isDevice = (id: string) => deviceIds.has(id);

  const columns = new Map<string, number>();
  const columnsOf = (id: string): number => {
    const known = columns.get(id);
    if (known !== undefined) return known;
    const kids = childrenOf(id);
    const value = kids.length === 0 ? 1 : kids.reduce((sum, kid) => sum + columnsOf(kid), 0);
    columns.set(id, value);
    return value;
  };
  /** Niveles de aparatos por debajo de `id`, contándolo a él si es un aparato. */
  const depthOf = (id: string): number => (isDevice(id) ? 1 : 0) + Math.max(0, ...childrenOf(id).map(depthOf));

  const pos: SingleLineLayout["pos"] = {};
  const buses: SingleLineLayout["buses"] = [];
  const drops: SingleLineLayout["drops"] = [];
  let right = 0;

  /** Coloca un subárbol: las hojas de izquierda a derecha y cada aparato centrado sobre los suyos. Las salidas, todas a la altura `leafY`. */
  const place = (id: string, left: number, y: number, leafY: number): number => {
    const kids = childrenOf(id);
    const here = isDevice(id) ? y : leafY;
    if (kids.length === 0) {
      pos[id] = { x: left + column / 2, y: here };
      right = Math.max(right, left + column + (isDevice(id) ? label - column / 2 : 0));
      return left + column;
    }
    let cursor = left;
    for (const kid of kids) cursor = place(kid, cursor, y + level, leafY);
    const xs = kids.map((kid) => pos[kid].x);
    pos[id] = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: here };
    right = Math.max(right, pos[id].x + label);
    hang(id, y + symbol, kids);
    return cursor;
  };
  /** Barra bajo un aparato y bajada a cada uno de los que cuelgan de él. */
  const hang = (id: string, bottom: number, kids: readonly string[]) => {
    const busY = bottom + bus;
    const xs = kids.map((kid) => pos[kid].x);
    buses.push({ parent: id, d: `M${pos[id].x} ${bottom}V${busY}M${Math.min(pos[id].x, ...xs)} ${busY}H${Math.max(pos[id].x, ...xs)}` });
    for (const kid of kids) drops.push({ child: kid, d: `M${pos[kid].x} ${busY}V${pos[kid].y}` });
  };

  // Cadena de cabecera: la llegada y los aparatos que cuelgan de uno en uno (el IGA, y el diferencial si es único)
  const chain = [TREE_ROOT];
  while (childrenOf(chain[chain.length - 1]).length === 1 && isDevice(childrenOf(chain[chain.length - 1])[0])) chain.push(childrenOf(chain[chain.length - 1])[0]);
  const head = chain[chain.length - 1];
  const kids = childrenOf(head);
  const whole = columnsOf(TREE_ROOT) * column + 2 * margin + label;

  if (whole <= maxWidth || kids.length < 2) {
    // Cabe entero: el árbol de siempre, con la llegada arriba
    const below = Math.max(0, ...childrenOf(TREE_ROOT).map(depthOf));
    const leafY = top + below * level;
    let cursor: number = margin;
    for (const kid of childrenOf(TREE_ROOT)) cursor = place(kid, cursor, top, leafY);
    const xs = childrenOf(TREE_ROOT).map((kid) => pos[kid].x);
    pos[TREE_ROOT] = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: 0 };
    buses.push({ parent: TREE_ROOT, d: `M${pos[TREE_ROOT].x} 4V${top}M${Math.min(...xs)} ${top}H${Math.max(...xs)}` });
    // Una salida colgada de la llegada sin pasar por ningún aparato baja hasta su altura
    for (const kid of childrenOf(TREE_ROOT)) if (pos[kid].y > top) drops.push({ child: kid, d: `M${pos[kid].x} ${top}V${pos[kid].y}` });
    return { pos, buses, drops, bands: 1, breaks: [], width: Math.max(right + margin, 320), height: leafY + leaf + 14 };
  }

  // No cabe: la cabecera baja por la izquierda y lo que cuelga del último se reparte en bandas.
  // Aquí cada columna cuenta: el margen se queda en lo justo para el símbolo y su bobina.
  const edge = 12;
  const trunkX = edge + 24;
  pos[TREE_ROOT] = { x: trunkX, y: 0 };
  let y: number = top;
  for (const id of chain.slice(1)) {
    pos[id] = { x: trunkX, y };
    right = Math.max(right, trunkX + label);
    y += level;
  }
  // Tramos de la cabecera: de la llegada al primero y de cada uno al siguiente
  buses.push({ parent: TREE_ROOT, d: `M${trunkX} 4V${top}` });
  for (let index = 1; index < chain.length - 1; index++) {
    const from = pos[chain[index]];
    buses.push({ parent: chain[index], d: `M${trunkX} ${from.y + symbol}V${from.y + level}` });
  }
  let bands = 0;
  const breaks: SingleLineLayout["breaks"] = [];
  /**
   * Reparte en bandas lo que cuelga de `parent`, con su tronco en `x` desde
   * `from`. Si uno solo ya no cabe, se queda él en la banda y los suyos bajan
   * en bandas propias, un poco más adentro. Devuelve dónde acaba. `open` son
   * los aparatos de más arriba a los que aún les quedan bandas.
   */
  const stack = (parent: string, hung: readonly string[], x: number, from: number, open: readonly string[]): number => {
    const indent = x + 20;
    const room = Math.max(column, maxWidth - indent - edge - label + column / 2);
    const groups: string[][] = [];
    let used = Infinity;
    for (const kid of hung) {
      const width = columnsOf(kid) * column;
      if (used + width > room) {
        groups.push([]);
        used = 0;
      }
      groups[groups.length - 1].push(kid);
      used += width;
    }
    let bandTop = from + bus;
    let trunk = `M${x} ${from}`;
    for (const [index, group] of groups.entries()) {
      const below = index < groups.length - 1 ? [...open, parent] : [...open];
      trunk += `V${bandTop}`;
      const first = bandTop + bus;
      const only = group[0];
      if (group.length === 1 && isDevice(only) && childrenOf(only).length >= 2 && columnsOf(only) * column > room) {
        pos[only] = { x: indent + column / 2, y: first };
        right = Math.max(right, pos[only].x + label);
        buses.push({ parent, d: `M${x} ${bandTop}H${pos[only].x}` });
        drops.push({ child: only, d: `M${pos[only].x} ${bandTop}V${first}` });
        bandTop = stack(only, childrenOf(only), pos[only].x, first + symbol, below);
        continue;
      }
      bands++;
      const leafY = first + Math.max(1, ...group.map(depthOf)) * level;
      let cursor = indent;
      for (const kid of group) cursor = place(kid, cursor, first, leafY);
      buses.push({ parent, d: `M${x} ${bandTop}H${Math.max(...group.map((kid) => pos[kid].x))}` });
      for (const kid of group) drops.push({ child: kid, d: `M${pos[kid].x} ${bandTop}V${pos[kid].y}` });
      bandTop = leafY + leaf + bandGap;
      if (below.length) breaks.push({ y: bandTop - bandGap / 2, open: below });
    }
    buses.push({ parent, d: trunk });
    return bandTop;
  };
  const end = stack(head, kids, trunkX, chain.length > 1 ? pos[head].y + symbol : top, []);
  return { pos, buses, drops, bands, breaks, width: Math.max(right + edge, 300), height: end - bandGap + 14 };
}

/** Trazos del símbolo de un aparato, con (x, y) en el centro de su parte de arriba. */
export interface SymbolShape {
  /** Lo que lleva la tensión de la entrada. */
  top: string;
  /** Lo que lleva la tensión de la salida (con el contacto, si está cerrado). */
  bottom: string;
  /** Contacto abierto y bobina: sin tensión propia. */
  neutral: string;
  /** Trazo a rayas entre la bobina y su contacto. */
  dashed: string;
  /** Caja del automático de escalera. */
  box: { x: number; y: number; width: number; height: number } | null;
  /** Toroidal del diferencial. */
  ring: { cx: number; cy: number; rx: number; ry: number } | null;
  /** Letras dentro de la caja. */
  text: string | null;
}

export function symbolShape(kind: DeviceKind, x: number, y: number, closed: boolean): SymbolShape {
  const spec = DEVICES[kind];
  if (kind === "mint") {
    return {
      top: `M${x} ${y}V${y + 12}`,
      bottom: `M${x} ${y + 44}V${y + 58}`,
      neutral: "",
      dashed: "",
      box: { x: x - 11, y: y + 12, width: 22, height: 32 },
      ring: null,
      text: "AE",
    };
  }
  const poles = `M${x - 4} ${y + 9}l8 -4M${x - 4} ${y + 13}l8 -4`;
  const mark = kind === "id" ? `M${x - 4} ${y + 12}h8` : `M${x - 3.5} ${y + 12.5}l7 7M${x + 3.5} ${y + 12.5}l-7 7`;
  const top = `M${x} ${y}V${y + 16}${spec.protective ? poles + mark : `M${x - 4} ${y + 16}h4`}`;
  const blade = closed ? `M${x} ${y + 40}L${x - 5} ${y + 16}` : `M${x} ${y + 40}L${x - 15} ${y + 22}`;
  const coil = spec.protective ? "" : `M${x - 24} ${y + 22}h10v14h-10z`;
  return {
    top,
    bottom: `M${x} ${y + 40}V${y + 58}${closed ? blade : ""}`,
    neutral: `${closed ? "" : blade}${coil}`,
    dashed: spec.protective ? "" : `M${x - 14} ${y + 29}h7`,
    box: null,
    ring: kind === "id" ? { cx: x, cy: y + 49, rx: 9, ry: 4 } : null,
    text: null,
  };
}

/** Dónde empiezan los rótulos, a la derecha del eje del símbolo: dejan sitio al toroidal del diferencial y a la caja del automático de escalera. */
export function symbolLabelOffset(kind: DeviceKind): number {
  if (kind === "mint") return 16;
  return kind === "id" ? 13 : 8;
}

/** Rótulos junto al símbolo de un aparato: nombre y calibre. */
export function symbolLabels(device: Panel["devices"][number]): string[] {
  switch (device.kind) {
    case "pia":
      return [device.extra ? device.name : "", `${device.ratingA} A`].filter(Boolean);
    case "iga":
      return ["IGA", `${device.ratingA} A`];
    case "id":
      return [device.name, `${device.ratingA} A`, `30 mA${device.rcdClass ? ` ${device.rcdClass}` : ""}`];
    case "mint":
      return [device.name, `${device.seconds} s`];
    case "tele":
      return [device.name, "telerr."];
    case "rele":
      return [device.name, "relé"];
    case "cont":
      return [device.name, "contactor"];
  }
}
