// Esquema del cuadro visto de frente: dónde va cada aparato, dónde quedan sus
// bornas y por dónde pasa cada cable.
//
// El dibujo se calcula para el ancho que haya, con la letra a su tamaño: los
// aparatos se reparten en filas y debajo de cada automático queda la salida de
// su circuito, así que su cable baja recto. La borna de tierra tiene un tramo
// encima de cada fila de salidas, unidos por la izquierda. Los cables los traza
// encaminado.ts, igual que en el 3D. El alto de cada hueco sale del reparto
// completo (`autoWire`): al ir poniendo cables, el dibujo no se mueve.
//
// Medidas en píxeles a tamaño natural, con la y hacia abajo, como en SVG.

import { DEVICES } from "./aparatos";
import { autoWire } from "./cablear";
import { Router, routesFrom, type Channel, type Plan, type Region, type Route3D, type RouteTerminal, type TerminalKind, type WireEnds } from "./encaminado";
import type { Device, ExtraItem, FieldItem, Panel, PanelCircuit } from "./modelo";
import type { Wire } from "./red";
import { captionWidth, wrapCaption } from "./renglones";
import { drawnSection } from "./secciones";

export const SCHEME = {
  /** Módulo de carril. */
  module: 44,
  deviceHeight: 112,
  /** Radio de una borna y lo que se mete dentro del aparato. */
  terminal: 8.5,
  inset: 13,
  arrivalHeight: 26,
  barHeight: 18,
  /** Columna por la que baja la tierra de la llegada. */
  earthX: 15,
  /** De las bornas de fase y neutro de una salida a la de tierra y al renglón de su nombre. */
  earthDrop: 20,
  nameDrop: 46,
  /** Primer renglón del uso, y de uno a otro. */
  captionDrop: 60,
  captionLine: 12.5,
  /** Margen alrededor del dibujo. */
  margin: 8,
} as const;

/** El dibujo se amplía hasta aquí si sobra ancho, sin pasar de este alto en pantalla si no hace falta. */
const MAX_SCALE = 1.35;
const COMFORTABLE_HEIGHT = 760;
/** Lo que se puede ampliar de más para llenar el ancho. */
const FILL = 1.13;
/** Con menos ancho que este se dibuja igual y se encoge: es el que queda en un móvil de los más estrechos. */
export const MIN_WIDTH = 262;

/** Ancho de la columna de un automático y su salida: el mínimo, el que hace falta para ampliar el dibujo y el máximo. */
const COLUMN = 48;
/** Lo más estrecha que puede quedar la de una salida sin que se pisen sus bornas con las de al lado. */
const TIGHT_COLUMN = 43;
const GOOD_COLUMN = 52;
const MAX_COLUMN = 60;
/** Hueco por el que pasan los cables que van de abajo de un aparato a arriba del siguiente. */
const LOOP_GAP = 24;
const MAX_LOOP_GAP = 42;
/** El de detrás del IGA, si además bajan por él los que van a otros diferenciales. */
const MAIN_GAP = 46;

/** Lo que se puede ensanchar el canal de la izquierda, y las veces que se prueba a abrir sitio, para que quepan los cables que bajan de fila. */
const MAX_SIDE = 96;
const ROOM_ROUNDS = 8;
/** Lo que dice la llegada, en dos renglones: entero si cabe a su derecha y, si no, más corto. */
const ARRIVAL_TEXTS: ReadonlyArray<readonly [name: string, detail: string]> = [
  ["Llegada", "Derivación individual · 230 V"],
  ["Llegada · 230 V", "Derivación individual"],
  ["Llegada", "230 V"],
];
/** De la llegada a su rótulo. */
const ARRIVAL_GAP = 9;
/** Ancho de un nombre: la letra de los rótulos, más grande y más gruesa. */
export const nameWidth = (text: string) => captionWidth(text) * 1.24;
const arrivalWidth = ([name, detail]: readonly [string, string]) => ARRIVAL_GAP + Math.max(nameWidth(name), captionWidth(detail));

/** Lo que baja (o sube) recto un cable desde el borde de un aparato, de la pletina o de una salida antes de doblar. */
const EXIT = 9;
const NEAR_BAR = 7;
const UNDER_CAPTION = 6;
/** Aire entre dos cables, y sitio de sobra en cada hueco para los que no son del reparto. */
const WIRE_GAP = 2.4;
const SPARE = 6;

/** Píxeles por unidad del trazado: encaminado.ts está ajustado en milímetros, con módulos de 18. */
const UNIT = SCHEME.module / 18;

/** Grueso con el que se dibuja un cable, en px, para que se distinga su sección. */
const STROKE_BY_SECTION: ReadonlyArray<readonly [sectionMm2: number, width: number]> = [
  [1.5, 3],
  [2.5, 3.8],
  [4, 4.6],
  [6, 5.3],
  [10, 6],
  [Infinity, 6.6],
];
export const strokeOf = (sectionMm2: number): number => (STROKE_BY_SECTION.find(([section]) => section >= sectionMm2) ?? STROKE_BY_SECTION[STROKE_BY_SECTION.length - 1])[1];

export interface PlacedDevice {
  device: Device;
  x: number;
  y: number;
  w: number;
}

/** Salida de un circuito, pulsador o punto de luz. */
export interface PlacedOutlet {
  id: string;
  kind: "circuit" | "push" | "lamp";
  /** Centro de la columna. */
  x: number;
  /** Altura de las bornas de arriba. */
  y: number;
  /** Ancho de la columna. */
  w: number;
  circuit: PanelCircuit | null;
  field: FieldItem | null;
  /** Uso del circuito, en los renglones en los que cabe. */
  caption: string[];
}

export interface TerminalPoint {
  x: number;
  y: number;
  /** Hacia dónde sale el cable: 1 abajo, -1 arriba. */
  dir: 1 | -1;
  kind: TerminalKind;
}

/** Cable ya trazado. */
export interface WireTrace {
  /** Atributo `d` de un `<path>` de SVG, con los codos redondeados. */
  d: string;
  /** Vértices, de borna a borna. */
  line: ReadonlyArray<readonly [x: number, y: number]>;
  /** Grueso del cable, en px. */
  width: number;
}

export interface PanelLayout {
  width: number;
  height: number;
  /** Escala con la que se ve entero a lo ancho y con la letra a buen tamaño. */
  scale: number;
  /** Bornero de la llegada, con su rótulo a la derecha. */
  arrival: { x0: number; x1: number; y: number; textX: number; text: readonly [name: string, detail: string] };
  rails: Array<{ x0: number; x1: number; y: number }>;
  /** Fondo de cada grupo de aparatos con sus salidas. */
  groups: Array<{ id: string; x0: number; x1: number; y0: number; y1: number }>;
  devices: PlacedDevice[];
  outlets: PlacedOutlet[];
  /** Tramos de la borna de tierra, de arriba abajo; el primero lleva el agujero de la llegada. */
  bars: Array<{ x0: number; x1: number; y: number }>;
  /** Dónde va escrito qué es: en la propia pletina, si hay sitio. */
  barLabel: { x: number; y: number; text: string; onBar: boolean } | null;
  points: Record<string, TerminalPoint>;
  /** Trazado de los cables que haya puestos, en su mismo orden. `null` si alguna de sus bornas no está. */
  route: (wires: readonly WireEnds[]) => Array<WireTrace | null>;
}

// ---------------------------------------------------------------------------
// Reparto en filas
// ---------------------------------------------------------------------------

interface Cell {
  device: Device;
  group: string;
  /** Ancho que ocupa como poco y lo que puede crecer. */
  width: number;
  grow: number;
  /** Hueco con el anterior, si no es el primero de su fila. */
  gap: number;
  gapGrow: number;
  /** Lo que cuelga de su ejemplo en la obra, si es el último aparato: va debajo de los del grupo. */
  own: number;
}

/** Posición de una borna en el ancho del aparato. En los de un módulo se separan un poco más que en el de verdad, para tocarlas con el dedo. */
const spotOf = (device: Pick<Device, "kind">, x: number) => (DEVICES[device.kind].modules > 1 ? x : 0.5 + (x - 0.5) * 1.22);

/** Grupo con el que va un aparato: su diferencial, o el ejemplo con el que se añadió. */
const groupOf = (device: Device) => (device.group === "extra" ? `extra-${device.kit ?? device.id}` : device.group);

const isOutlet = (cell: Cell) => cell.device.circuit !== null;
/** Tiene salidas debajo: la de su circuito o lo que cuelga de su ejemplo. */
const hasOutlets = (cell: Cell) => isOutlet(cell) || cell.own > 0;

function cellsOf(panel: Panel): Cell[] {
  const rcds = panel.devices.filter((device) => device.kind === "id").length;
  const cells = panel.devices.map((device, index): Cell => {
    const width = DEVICES[device.kind].modules * SCHEME.module;
    const group = groupOf(device);
    const before = index > 0 ? panel.devices[index - 1] : null;
    const column = device.circuit !== null;
    // Dos automáticos del mismo diferencial van seguidos: entre ellos no pasa ningún cable
    const next = column && before !== null && before.circuit !== null && groupOf(before) === group;
    const gap = next ? 0 : before?.kind === "iga" && rcds > 1 ? MAIN_GAP : LOOP_GAP;
    return { device, group, width: column ? COLUMN : width, grow: column ? MAX_COLUMN - COLUMN : 0, gap, gapGrow: next ? 0 : Math.max(0, MAX_LOOP_GAP - gap), own: 0 };
  });
  cells.forEach((cell, index) => {
    if (cells[index + 1]?.group !== cell.group) cell.own = panel.field.filter((item) => item.kit !== null && `extra-${item.kit}` === cell.group).length;
  });
  return cells;
}

/** Sitio de más que necesita detrás de un aparato lo que cuelga de su grupo en la obra. */
function padOf(row: readonly Cell[], index: number): number {
  const { group, own } = row[index];
  if (own === 0) return 0;
  let used = row[index].width;
  for (let before = index - 1; before >= 0 && row[before].group === group; before--) used += row[before].width + row[before + 1].gap;
  return Math.max(0, own * COLUMN - used);
}

const widthOf = (row: readonly Cell[]) => row.reduce((sum, cell, index) => sum + cell.width + padOf(row, index) + (index > 0 ? cell.gap : 0), 0);

/** Alto aproximado de la llegada, de una fila de aparatos con sus cables y de las salidas de debajo. */
const HEAD_HEIGHT = 42;
const ROW_HEIGHT = SCHEME.deviceHeight + 54;
const OUTLETS_HEIGHT = 165;

/**
 * Reparte los aparatos en filas sin cambiar su orden: el dibujo más bajo, sin
 * partir un grupo salvo que haga falta y, si se parte, justo detrás del
 * diferencial. Devuelve también el alto aproximado.
 */
function packRows(cells: readonly Cell[], rail: number): { rows: Cell[][]; height: number } {
  const split = (index: number) => {
    if (index === 0 || cells[index - 1].group !== cells[index].group) return 0;
    return cells[index - 1].device.kind === "id" ? 60 : isOutlet(cells[index]) ? 130 : 220;
  };
  const best: Array<{ cost: number; from: number }> = [{ cost: 0, from: 0 }];
  for (let end = 1; end <= cells.length; end++) {
    best[end] = { cost: Infinity, from: end - 1 };
    for (let start = end - 1; start >= 0; start--) {
      const row = cells.slice(start, end);
      // Un aparato que no cabe solo se queda solo
      if (widthOf(row) > rail && row.length > 1) break;
      const cost = best[start].cost + ROW_HEIGHT + (row.some(hasOutlets) ? OUTLETS_HEIGHT : 0) + split(start);
      if (cost < best[end].cost - 1e-9) best[end] = { cost, from: start };
    }
  }
  const rows: Cell[][] = [];
  for (let end = cells.length; end > 0; end = best[end].from) rows.unshift(cells.slice(best[end].from, end));
  return { rows, height: HEAD_HEIGHT + rows.reduce((sum, row) => sum + ROW_HEIGHT + (row.some(hasOutlets) ? OUTLETS_HEIGHT : 0), 0) };
}

/** Parte de su crecimiento que consigue una fila con el ancho que hay. */
function shareOf(row: readonly Cell[], rail: number): number {
  const room = row.reduce((sum, cell, index) => sum + cell.grow + (index > 0 ? cell.gapGrow : 0), 0);
  return room > 0 ? Math.min(1, Math.max(0, rail - widthOf(row)) / room) : 0;
}

// ---------------------------------------------------------------------------
// Colocación
// ---------------------------------------------------------------------------

type Column = Omit<PlacedOutlet, "y">;

interface PlacedRow {
  /** `gap`: hueco que ha quedado con el anterior. */
  devices: Array<Omit<PlacedDevice, "y"> & { group: string; gap: number }>;
  outlets: Column[];
}

/** Uso de un circuito en tres renglones o, si no cabe entero, en cuatro. */
function useLines(use: string, width: number): string[] {
  const lines = wrapCaption(use, width, 3);
  return lines[lines.length - 1]?.endsWith("…") ? wrapCaption(use, width, 4) : lines;
}

/** Lo que manda la obra, repartido entre dos x. */
function fieldColumns(items: readonly FieldItem[], from: number, to: number): Column[] {
  const step = (to - from) / Math.max(1, items.length);
  return items.map((item, index) => fieldColumn(item, from + step * (index + 0.5), Math.min(MAX_COLUMN, step)));
}

/**
 * Cada aparato en su sitio de la fila: lo que sobra se reparte entre las
 * columnas y los huecos. Lo que manda un ejemplo va debajo de sus aparatos y,
 * si no cabe todo, el resto en otra fila.
 */
function placeRow(row: readonly Cell[], left: number, rail: number, fields: ReadonlyMap<string, FieldItem[]>): PlacedRow[] {
  const share = shareOf(row, rail);
  const devices: PlacedRow["devices"] = [];
  const outlets: Column[] = [];
  const rest: FieldItem[] = [];
  let x = left;
  row.forEach((cell, index) => {
    const gap = index > 0 ? cell.gap + cell.gapGrow * share : 0;
    x += gap;
    const width = cell.width + cell.grow * share;
    const w = DEVICES[cell.device.kind].modules * SCHEME.module;
    devices.push({ device: cell.device, x: x + (width - w) / 2, w, group: cell.group, gap });
    const { circuit } = cell.device;
    if (circuit) outlets.push({ id: `O-${circuit.id}`, kind: "circuit", x: x + width / 2, w: width, circuit, field: null, caption: useLines(circuit.use, width - 2) });
    x += width;
    if (cell.own > 0) {
      const items = fields.get(cell.group) ?? [];
      const first = devices.find((item) => item.group === cell.group)!.x;
      x = Math.max(x, Math.min(x + padOf(row, index), left + rail));
      const count = Math.min(items.length, Math.max(1, Math.floor((x - first) / TIGHT_COLUMN)));
      outlets.push(...fieldColumns(items.slice(0, count), first, x));
      rest.push(...items.slice(count));
    }
  });
  return [{ devices, outlets }, ...(rest.length > 0 ? [{ devices: [], outlets: fieldColumns(rest, left, left + Math.min(rail, rest.length * MAX_COLUMN)) }] : [])];
}

function fieldColumn(item: FieldItem, x: number, w: number): Column {
  return { id: item.id, kind: item.kind, x, w, circuit: null, field: item, caption: wrapCaption(item.kind === "push" ? "Pulsador" : "Punto de luz", w - 2, 2) };
}

/** De una borna de una salida al centro de su columna: las mismas distancias que en un automático, para que su cable baje recto. */
const OUTLET_SPREAD = SCHEME.module * (spotOf({ kind: "pia" }, DEVICES.pia.bottom[1].x) - 0.5);

/** Con menos que esto entre dos cables que bajan uno detrás de otro, parecen el mismo. */
const APART = 7;

/** Pone lo de la obra debajo de la borna de la que cuelga, si ya está casi en su vertical, sin pasar de `right`. */
function alignFields(row: PlacedRow, wires: readonly WireEnds[], right: number): void {
  const spots = new Map<string, number>(row.devices.flatMap(({ device, x, w }) => DEVICES[device.kind].bottom.map((spec) => [`${device.id}.${spec.key}`, x + w * spotOf(device, spec.x)] as const)));
  for (const outlet of row.outlets) {
    if (!outlet.field) continue;
    // De cada cable que le llega de arriba, de dónde viene y a qué lado de la salida va
    const drops = wires.flatMap((wire) =>
      [[wire.a, wire.b], [wire.b, wire.a]].flatMap(([from, to]) => {
        const above = spots.get(from);
        const side = to === `${outlet.id}.L` || to === `${outlet.id}.a` ? -1 : to === `${outlet.id}.N` || to === `${outlet.id}.b` ? 1 : 0;
        return above !== undefined && side !== 0 ? [{ above, side }] : [];
      }),
    );
    const natural = outlet.x;
    const free = (x: number) => x + OUTLET_SPREAD + SCHEME.terminal <= right && row.outlets.every((other) => other === outlet || Math.abs(other.x - x) >= (COLUMN + (other.field ? COLUMN : other.w)) / 2);
    // Dos cables cambiados de lado que caen cada uno casi sobre la borna del otro
    const swapped = (x: number) => drops.length > 1 && drops.every(({ above, side }) => Math.abs(above - (x - side * OUTLET_SPREAD)) < APART);
    const nearest = (options: number[]) => options.filter((x) => free(x) && !swapped(x)).sort((a, b) => Math.abs(a - natural) - Math.abs(b - natural))[0];
    const straight = nearest(drops.map(({ above, side }) => above - side * OUTLET_SPREAD).filter((x) => Math.abs(x - natural) < COLUMN / 3));
    outlet.x = straight ?? (swapped(natural) ? nearest([4, 6, 8, 10, 12].flatMap((step) => [natural - step, natural + step])) : undefined) ?? natural;
  }
  // Si dos se han acercado, sus columnas se estrechan
  for (const outlet of row.outlets) {
    if (!outlet.field) continue;
    const room = Math.min(...row.outlets.flatMap((other) => (other === outlet ? [] : [other.field ? Math.abs(other.x - outlet.x) : 2 * Math.abs(other.x - outlet.x) - other.w])));
    if (room < outlet.w) Object.assign(outlet, fieldColumn(outlet.field, outlet.x, room));
  }
}

/** Lo que manda la obra sin aparato en el cuadro: detrás de la última salida y, si no cabe, en filas aparte. */
function placeLoose(rows: PlacedRow[], loose: readonly FieldItem[], left: number, rail: number): void {
  const pending = [...loose];
  let row = rows[rows.length - 1];
  let x = Math.max(left, ...row.outlets.map((outlet) => outlet.x + outlet.w / 2));
  while (pending.length > 0) {
    const count = Math.min(pending.length, Math.floor((left + rail - x) / COLUMN));
    row.outlets.push(...fieldColumns(pending.splice(0, count), x, Math.min(left + rail, x + count * MAX_COLUMN)));
    if (pending.length === 0) return;
    row = { devices: [], outlets: [] };
    rows.push(row);
    x = left;
  }
}

interface Drawing extends Omit<PanelLayout, "route" | "scale" | "barLabel"> {
  router: Router;
  /** De cada nivel, los huecos que hay antes de cada aparato o de su salida. `gap`: el que ha quedado con el aparato anterior. */
  spaces: Array<Array<{ x0: number; x1: number; id: string; gap: number }>>;
}

/** Ancho del canal de la izquierda si no baja por él más que la tierra. */
const LEFT = 32;

/** Pone cada fila a su altura, con sus bornas y sus huecos para cables. */
function draw(panel: Panel, rows: readonly PlacedRow[], width: number, left: number, extra: readonly number[]): Drawing {
  const { deviceHeight, terminal, inset, arrivalHeight, barHeight, earthX, earthDrop, captionDrop, captionLine, margin } = SCHEME;
  const right = width - margin;
  const devices: PlacedDevice[] = [];
  const outlets: PlacedOutlet[] = [];
  const rails: PanelLayout["rails"] = [];
  const bars: PanelLayout["bars"] = [];
  const points: Record<string, TerminalPoint> = {};
  const terminals: Record<string, RouteTerminal> = {};

  // Niveles, de arriba abajo: una fila de aparatos o una de salidas. Encima de cada uno hay una banda de cables
  const holed = (row: PlacedRow) => row.outlets.filter((outlet) => outlet.kind !== "push");
  const firstBar = rows.findIndex((row) => holed(row).length > 0);
  const levels = rows.flatMap((row, index) => {
    const bar = holed(row).length > 0 || (firstBar < 0 && index === rows.length - 1);
    return [...(row.devices.length > 0 ? [{ row, devices: true, bar: false }] : []), ...(row.outlets.length > 0 || bar ? [{ row, devices: false, bar }] : [])];
  });
  // Debajo de una última fila de aparatos sin salidas también salen cables
  const bands = levels.length + (levels[levels.length - 1].devices ? 1 : 0);
  // Una zona por banda y, detrás, las de debajo de cada tramo de la borna de tierra
  const regions: Region[] = [];
  const earth = Array.from({ length: bands }, () => -1);

  let y: number = margin;
  /** Deja sitio para los tramos horizontales de una zona, entre los dos márgenes que hacen falta para doblar. */
  const leave = (region: number, above: number, below: number) => {
    const top = y + above;
    const bottom = top + (extra[region] ?? 0);
    regions[region] = { top: -top / UNIT, bottom: -bottom / UNIT, planes: [0] };
    y = bottom + below;
  };
  /** `edge` es la altura a la que el cable asoma de la pieza en la que está la borna. */
  const put = (id: string, kind: TerminalKind, x: number, height: number, edge: number, dir: 1 | -1, band: number) => {
    const spec = panel.terminals[id];
    if (!spec) return;
    points[id] = { x, y: height, dir, kind };
    terminals[id] = { role: spec.role, kind, mouth: [x / UNIT, -edge / UNIT, 0], dir: dir > 0 ? -1 : 1, band, via: null };
  };
  /** Tramos sin nada en una fila, por los que puede pasar un cable. */
  const openings = (items: ReadonlyArray<readonly [number, number]>): Array<readonly [number, number]> => {
    const out: Array<readonly [number, number]> = [];
    let from = left;
    for (const [x0, x1] of [...items].sort((a, b) => a[0] - b[0]).concat([[right + 1, Infinity]])) {
      if (x0 - from > 14) out.push([(from + 1) / UNIT, (x0 - 1) / UNIT]);
      from = Math.max(from, x1);
    }
    return out;
  };

  // La llegada, encima del IGA: su fase y su neutro caen rectos y la tierra baja por la izquierda
  const main = rows[0].devices[0];
  const [phase, neutral] = DEVICES[main.device.kind].top.map((spec) => main.x + main.w * spec.x);
  const arrivalEnd = neutral + inset;
  const text = ARRIVAL_TEXTS.find((item) => arrivalEnd + arrivalWidth(item) <= right) ?? ARRIVAL_TEXTS[ARRIVAL_TEXTS.length - 1];
  const arrival = { x0: margin - 3, x1: arrivalEnd, y, textX: arrivalEnd + ARRIVAL_GAP, text };
  y += arrivalHeight;
  for (const [id, x] of [["S.PE", earthX], ["S.L", phase], ["S.N", neutral]] as const) put(id, "arrival", x, arrival.y + arrivalHeight / 2, y, 1, 0);

  const spaces: Drawing["spaces"] = levels.map(({ row, devices: hasDevices }) => {
    const items = hasDevices
      ? row.devices.map(({ device, gap, x, w }) => ({ id: device.id, gap, x0: x, x1: x + w }))
      : row.outlets.flatMap(({ circuit, x, w }) => row.devices.flatMap(({ device, gap }) => (circuit && device.circuit === circuit ? [{ id: device.id, gap, x0: x - w / 2, x1: x + w / 2 }] : [])));
    return items.map(({ id, gap, x0 }, index) => ({ x0: index > 0 ? items[index - 1].x1 : left, x1: x0, id, gap }));
  });
  const open = levels.map(({ row, devices: hasDevices, bar }, band) => {
    if (hasDevices) {
      leave(band, band === 0 ? EXIT : UNDER_CAPTION, EXIT);
      const top = y;
      y += deviceHeight;
      rails.push({ x0: left - 6, x1: right + 2, y: top + deviceHeight / 2 });
      for (const { device, x, w } of row.devices) {
        devices.push({ device, x, y: top, w });
        for (const spec of DEVICES[device.kind].top) put(`${device.id}.${spec.key}`, "device", x + w * spotOf(device, spec.x), top + inset, top, -1, band);
        for (const spec of DEVICES[device.kind].bottom) put(`${device.id}.${spec.key}`, "device", x + w * spotOf(device, spec.x), y - inset, y, 1, band + 1);
      }
      return openings(row.devices.map(({ x, w }) => [x, x + w]));
    }
    leave(band, row.devices.length > 0 ? EXIT : UNDER_CAPTION, NEAR_BAR);
    if (bar) {
      const top = y;
      const middle = top + barHeight / 2;
      const holes = holed(row);
      y += barHeight;
      if (bars.length === 0) put("TB.0", "bar", earthX, middle, top, -1, band);
      for (const outlet of holes) put(`TB.${outlet.circuit?.id ?? outlet.id}`, "bar", outlet.x, middle, y, 1, band);
      earth[band] = bands + bars.length;
      bars.push({ x0: earthX - inset + 2, x1: Math.max(earthX, ...holes.map((outlet) => outlet.x)) + inset - 2, y: top });
      leave(earth[band], NEAR_BAR, NEAR_BAR);
    }
    const top = y;
    const centre = top + terminal;
    for (const outlet of row.outlets) {
      outlets.push({ ...outlet, y: centre });
      const keys = outlet.kind === "push" ? (["a", "b"] as const) : (["L", "N"] as const);
      put(`${outlet.id}.${keys[0]}`, "outlet", outlet.x - OUTLET_SPREAD, centre, top, -1, band);
      put(`${outlet.id}.${keys[1]}`, "outlet", outlet.x + OUTLET_SPREAD, centre, top, -1, band);
      if (outlet.kind !== "push") put(`${outlet.id}.PE`, "outlet", outlet.x, centre + earthDrop, top + earthDrop, -1, band);
      y = Math.max(y, centre + captionDrop + (outlet.caption.length - 1) * captionLine + 4);
    }
    return openings(row.outlets.map(({ x, w }) => [x - w / 2, x + w / 2]));
  });
  if (bands > levels.length) leave(levels.length, EXIT, EXIT);

  // Fondo de cada grupo con sus salidas
  const groups = rows.flatMap((row) =>
    [...new Set(row.devices.map((item) => item.group))].flatMap((id) => {
      const mine = devices.filter((item) => row.devices.some((other) => other.device === item.device && other.group === id));
      const below = outlets.filter((item) => row.outlets.some((other) => other.id === item.id) && (item.circuit ? mine.some((other) => other.device.circuit === item.circuit) : item.field?.kit && `extra-${item.field.kit}` === id));
      if (id === "main") return [];
      const y0 = mine[0].y;
      return [
        {
          id,
          x0: Math.min(...mine.map((item) => item.x), ...below.map((item) => item.x - item.w / 2)),
          x1: Math.max(...mine.map((item) => item.x + item.w), ...below.map((item) => item.x + item.w / 2)),
          y0,
          y1: Math.max(y0 + deviceHeight, ...below.map((item) => item.y + captionDrop + (item.caption.length - 1) * captionLine + 4)),
        },
      ];
    }),
  );

  const side = (id: string, x0: number, x1: number, straightOnly: boolean): Channel => ({ id, x0: x0 / UNIT, x1: x1 / UNIT, inner: "right", straightOnly });
  const router = new Router(
    {
      terminals,
      open,
      regions,
      earth,
      // Por el canal de la izquierda pasan los que bajan de fila; la tierra de la llegada, por fuera y recta
      sides: [side("left", earthX + terminal + 1, left - 1, false), side("earth", earthX - terminal, earthX + terminal, true)],
      right: null,
      riserPlanes: [0],
      gap: WIRE_GAP / UNIT,
      flat: true,
      reach: terminal / UNIT,
    },
    (wire) => (strokeOf(drawnSection(panel, wire)) / 2 + 0.4) / UNIT,
  );
  return { width, height: y + margin, arrival, rails, groups, devices, outlets, bars, points, router, spaces };
}

// ---------------------------------------------------------------------------
// Trazado
// ---------------------------------------------------------------------------

const round = (value: number) => Math.round(value * 10) / 10;

/** Une los vértices con los codos redondeados, como un cable de verdad. */
export function roundedLine(line: ReadonlyArray<readonly [number, number]>, radius: number): string {
  // Un tramo sin largo no hace codo, y dos seguidos en la misma dirección son uno
  const points = line.filter(([x, y], index) => {
    if (index === 0) return true;
    const [px, py] = line[index - 1];
    return px !== x || py !== y;
  });
  let d = `M${round(points[0][0])} ${round(points[0][1])}`;
  for (let index = 1; index < points.length - 1; index++) {
    const [px, py] = points[index - 1];
    const [x, y] = points[index];
    const [nx, ny] = points[index + 1];
    if ((px === x && x === nx) || (py === y && y === ny)) continue;
    const before = Math.hypot(x - px, y - py);
    const after = Math.hypot(nx - x, ny - y);
    const r = Math.min(radius, before / 2, after / 2);
    d += `L${round(x - ((x - px) / before) * r)} ${round(y - ((y - py) / before) * r)}Q${round(x)} ${round(y)} ${round(x + ((nx - x) / after) * r)} ${round(y + ((ny - y) / after) * r)}`;
  }
  const [x, y] = points[points.length - 1];
  return `${d}L${round(x)} ${round(y)}`;
}

/** Radio con el que dobla un cable, según su grueso. */
const bendOf = (width: number) => 4.5 + width / 2;

function traceOf(route: Route3D, from: TerminalPoint, to: TerminalPoint, width: number): WireTrace {
  const { runs } = route;
  const line = [runs[0].from, ...runs.map((run) => run.to)].map(([x, y]) => [x * UNIT, -y * UNIT] as [number, number]);
  // De centro a centro de las bornas: el trazado acaba en el borde de la pieza
  line[0][1] = from.y;
  line[line.length - 1][1] = to.y;
  return { d: roundedLine(line, bendOf(width)), line, width };
}

/** Cable que pasa más cerca de un punto, o -1 si ninguno pasa a menos de `reach` px. De dos que van juntos se elige el que se ha tocado, no el que está dibujado encima. */
export function nearestWire(traces: ReadonlyArray<WireTrace | null>, x: number, y: number, reach: number): number {
  let best = { index: -1, distance: reach };
  traces.forEach((trace, index) => {
    trace?.line.slice(1).forEach(([x1, y1], order) => {
      const [x0, y0] = trace.line[order];
      const [dx, dy] = [x1 - x0, y1 - y0];
      const length = dx * dx + dy * dy;
      const t = length > 0 ? Math.min(1, Math.max(0, ((x - x0) * dx + (y - y0) * dy) / length)) : 0;
      const distance = Math.hypot(x - x0 - dx * t, y - y0 - dy * t);
      if (distance < best.distance) best = { index, distance };
    });
  });
  return best.index;
}

/** Alto de la etiqueta que dice adónde va cada punta del cable elegido. */
export const TAG_HEIGHT = 18;

/** Altura a la que mejor queda la etiqueta de una punta: fuera de la pieza, por donde sale el cable. En las salidas, debajo de sus bornas. */
function tagHeight({ y, dir, kind }: TerminalPoint, earth: boolean): number {
  if (kind === "outlet") return y + SCHEME.nameDrop - 4 - (earth ? SCHEME.earthDrop : 0);
  if (kind === "bar") return y - SCHEME.barHeight / 2 - 10;
  return y + dir * (SCHEME.inset + 10);
}

/**
 * Centro de la etiqueta de cada punta de un cable, sin tapar ninguna borna, sin
 * que se pisen y sin salirse del marco. `ends`: borna y ancho de su etiqueta.
 */
export function placeTags(layout: Pick<PanelLayout, "width" | "height" | "points">, ends: ReadonlyArray<{ id: string; earth: boolean; width: number }>): Array<{ x: number; y: number }> {
  const placed: Array<{ x: number; y: number; width: number }> = [];
  const terminals = Object.values(layout.points);
  const overlap = (a: number, b: number, reach: number) => Math.max(0, reach - Math.abs(a - b));
  for (const { id, earth, width } of ends) {
    const point = layout.points[id];
    const height = tagHeight(point, earth);
    const inside = Math.min(layout.width - 5 - width / 2, Math.max(5 + width / 2, point.x));
    let best = { cost: Infinity, x: inside, y: height };
    for (const dy of [0, -10, 10, -20, 20, -34, 34, -48, 48])
      for (const dx of [0, -10, 10, -20, 20, -32, 32, -width / 2 - 14, width / 2 + 14, -width - 6, width + 6]) {
        const x = Math.min(layout.width - 5 - width / 2, Math.max(5 + width / 2, inside + dx));
        const y = height + dy;
        if (y < TAG_HEIGHT / 2 + 3 || y > layout.height - TAG_HEIGHT / 2 - 3) continue;
        let cost = Math.abs(x - point.x) * 0.6 + Math.abs(dy);
        for (const other of terminals) cost += overlap(other.x, x, SCHEME.terminal + 1 + width / 2) * overlap(other.y, y, SCHEME.terminal + 1 + TAG_HEIGHT / 2) * 4;
        for (const other of placed) cost += overlap(other.x, x, (other.width + width) / 2 + 3) * overlap(other.y, y, TAG_HEIGHT + 3) * 4;
        if (cost < best.cost) best = { cost, x, y };
      }
    placed.push({ x: best.x, y: best.y, width });
  }
  return placed.map(({ x, y }) => ({ x, y }));
}

/** Lo que se abre un cuadro para que quepan los cables que bajan de fila. */
interface Room {
  /** De más en el canal de la izquierda. */
  side: number;
  /** Hueco que hace falta, como poco, delante de cada aparato. */
  gaps: ReadonlyMap<string, number>;
}

const lackOf = (tight: ReadonlyMap<Channel, number>) => [...tight.values()].reduce((sum, width) => sum + width, 0);

/** Da a cada canal estrecho el ancho que le falta: al de la izquierda o al hueco más justo de los que cruza. */
function widen(room: Room, drawing: Drawing, tight: ReadonlyMap<Channel, number>): Room {
  let { side } = room;
  const gaps = new Map(room.gaps);
  for (const [channel, lack] of tight) {
    // Un poco más de lo que falta: al abrirse, los cables se vuelven a repartir
    const width = lack * UNIT + 1;
    const middle = ((channel.x0 + channel.x1) / 2) * UNIT;
    const [x0, x1] = [channel.x0 * UNIT, channel.x1 * UNIT];
    // De los huecos que cruza, los que lo limitan por un lado o por otro
    const limits = channel.rows ? drawing.spaces.slice(...channel.rows).flatMap((level) => level.filter((space) => space.gap > 0 && space.x0 < middle && middle < space.x1 && (space.x0 > x0 - 5 || space.x1 < x1 + 5))) : [];
    const narrow = limits.sort((a, b) => a.gap - b.gap)[0];
    if (narrow) gaps.set(narrow.id, Math.max(gaps.get(narrow.id) ?? 0, narrow.gap + width));
    else side = Math.max(side, room.side + width);
  }
  return { side: Math.min(MAX_SIDE, side), gaps };
}

/** Sitio para el rótulo de la borna de tierra donde no lo tape ningún cable del reparto. */
function labelBar(drawing: Drawing, traces: ReadonlyArray<WireTrace | null>): PanelLayout["barLabel"] {
  const { barHeight } = SCHEME;
  /** Tramos ocupados entre dos alturas por cables y agujeros. */
  const taken = (y0: number, y1: number): Array<readonly [number, number]> => [
    ...Object.values(drawing.points).flatMap((point) => (point.y > y0 && point.y < y1 ? [[point.x - 11, point.x + 11] as const] : [])),
    ...traces.flatMap((trace) =>
      (trace?.line ?? []).slice(1).flatMap(([x, y], index) => {
        const [px, py] = trace!.line[index];
        return Math.max(y, py) > y0 && Math.min(y, py) < y1 ? [[Math.min(x, px) - 5, Math.max(x, px) + 5] as const] : [];
      }),
    ),
  ];
  const full = "Borna de tierra";
  for (const bar of drawing.bars) {
    let from = bar.x0;
    let widest = { x: 0, room: 0 };
    for (const [x0, x1] of [...taken(bar.y, bar.y + barHeight)].sort((a, b) => a[0] - b[0]).concat([[bar.x1, bar.x1]])) {
      if (x0 - from > widest.room) widest = { x: (from + x0) / 2, room: x0 - from };
      from = Math.max(from, x1);
    }
    if (widest.room > captionWidth(full) + 12) return { x: widest.x, y: bar.y + barHeight / 2 + 4, text: full, onBar: true };
  }
  // Sin sitio en la pletina: debajo, en la esquina de la izquierda
  const last = drawing.bars[drawing.bars.length - 1];
  const short = "Tierra";
  const y = last.y + barHeight + 13;
  const busy = taken(y - 10, y + 3).some(([x0]) => x0 < last.x0 + captionWidth(short) + 4);
  return busy ? null : { x: last.x0 + captionWidth(short) / 2 + 1, y, text: short, onBar: false };
}

// ---------------------------------------------------------------------------

/**
 * Coloca el cuadro en `available` píxeles de ancho. En un móvil los aparatos se
 * reparten en más filas; en una pantalla ancha, en menos y algo más grandes.
 */
export function layoutPanel(panel: Panel, extras: readonly ExtraItem[], available: number): PanelLayout {
  const { margin } = SCHEME;
  const natural = cellsOf(panel);
  const reference = autoWire(panel, extras);
  const known = new Set(natural.map((cell) => cell.group));
  const fields = new Map<string, FieldItem[]>();
  const loose: FieldItem[] = [];
  for (const item of panel.field) {
    const group = `extra-${item.kit}`;
    if (item.kit !== null && known.has(group)) fields.set(group, [...(fields.get(group) ?? []), item]);
    else loose.push(item);
  }
  const wanted = Math.max(MIN_WIDTH, available);

  const compose = ({ side, gaps }: Room) => {
    const left = LEFT + side;
    const cells = natural.map((cell) => {
      const gap = Math.max(cell.gap, gaps.get(cell.device.id) ?? 0);
      return { ...cell, gap, gapGrow: Math.max(0, cell.gap + cell.gapGrow - gap) };
    });
    const railOf = (width: number) => width - left - margin;
    // Lo más grande que se pueda sin añadir filas ni pasar de un alto cómodo
    const plain = packRows(cells, railOf(wanted));
    let scale = MAX_SCALE;
    let { rows } = plain;
    for (; scale > 1.001; scale -= 0.05) {
      const rail = railOf(wanted / scale);
      const tried = packRows(cells, rail);
      if (tried.height > plain.height || tried.height * scale > COMFORTABLE_HEIGHT) continue;
      // Sin estrechar las columnas: el uso de cada circuito se tiene que leer
      if (tried.rows.some((row) => row.some((cell) => cell.grow > 0) && COLUMN + (MAX_COLUMN - COLUMN) * shareOf(row, rail) < GOOD_COLUMN)) continue;
      rows = tried.rows;
      break;
    }
    scale = Math.max(1, scale);
    let width = wanted / scale;
    const placed = rows.flatMap((row) => placeRow(row, left, railOf(width), fields));
    for (const row of placed) alignFields(row, reference, left + railOf(width));
    placeLoose(placed, loose, left, railOf(width));
    // El marco se ciñe a lo que hay, sin dejar fuera el rótulo de la llegada
    const main = placed[0].devices[0];
    const used = Math.max(main.x + main.w + arrivalWidth(ARRIVAL_TEXTS[0]), ...placed.flatMap((row) => [...row.devices.map((item) => item.x + item.w), ...row.outlets.map((item) => item.x + item.w / 2)]));
    width = Math.min(width, Math.max(MIN_WIDTH, used + margin));
    const attempt = (extra: readonly number[], before: readonly Plan[] | null) => {
      const drawing = draw(panel, placed, width, left, extra);
      return { drawing, solved: drawing.router.solve(reference, before) };
    };
    let extra: number[] = [];
    let best = attempt(extra, null);
    for (let round = 0; round < 4 && best.solved.missing.some((value) => value > 0.01); round++) {
      extra = best.solved.missing.map((value, index) => (value > 0.01 ? (extra[index] || SPARE) + value * UNIT : (extra[index] ?? 0)));
      best = attempt(extra, best.solved.plans);
    }
    return { ...best, scale };
  };

  // Los canales se abren lo que les falte hasta que cada cable que baja de fila tenga su sitio
  let room: Room = { side: 0, gaps: new Map() };
  let last = compose(room);
  let best = last;
  for (let round = 0; round < ROOM_ROUNDS && last.solved.tight.size > 0; round++) {
    const wider = widen(room, last.drawing, last.solved.tight);
    if (wider.side === room.side && [...wider.gaps].every(([id, gap]) => room.gaps.get(id) === gap)) break;
    room = wider;
    last = compose(room);
    if (lackOf(last.solved.tight) < lackOf(best.solved.tight)) best = last;
  }
  const { router, ...drawing } = best.drawing;
  const routes = routesFrom(router, best.solved.plans);
  const { points, width, height } = drawing;
  const route = (wires: readonly WireEnds[]) =>
    routes(wires).map((found, index) => {
      const { a, b } = wires[index];
      return found ? traceOf(found, points[a], points[b], strokeOf(drawnSection(panel, wires[index]))) : null;
    });
  return {
    ...drawing,
    barLabel: labelBar(best.drawing, route(reference)),
    scale: available < MIN_WIDTH ? available / width : Math.min(MAX_SCALE, available / width, Math.max(best.scale * FILL, COMFORTABLE_HEIGHT / height)),
    route,
  };
}

// ---------------------------------------------------------------------------
// Resaltar
// ---------------------------------------------------------------------------

/** Lo que se resalta: un aparato con todos sus cables, o el recorrido de una salida o de un punto de luz. */
export type Focus = { type: "device" | "outlet" | "lamp"; id: string };

/**
 * Cables que se resaltan. Para una salida, el camino más corto por cables y
 * aparatos desde cada punta (fase, neutro y tierra) hasta la llegada; si pasa
 * por un aparato de mando, también el de su bobina o su borna 3.
 */
export function focusWires(panel: Panel, wires: readonly Wire[], focus: Focus): Set<number> {
  const set = new Set<number>();
  if (focus.type === "device") {
    wires.forEach((wire, index) => {
      const a = panel.terminals[wire.a];
      const b = panel.terminals[wire.b];
      if (a?.device === focus.id || b?.device === focus.id || a?.field === focus.id || b?.field === focus.id) set.add(index);
    });
    return set;
  }
  const leaf = panel.leaves.find((item) => item.id === (focus.type === "outlet" ? `O-${focus.id}` : focus.id));
  if (!leaf) return set;
  const adjacency = new Map<string, Array<[string, number]>>();
  const link = (a: string, b: string, wire: number) => {
    adjacency.set(a, [...(adjacency.get(a) ?? []), [b, wire]]);
    adjacency.set(b, [...(adjacency.get(b) ?? []), [a, wire]]);
  };
  wires.forEach((wire, index) => link(wire.a, wire.b, index));
  for (const hole of panel.bar) link("TB.0", hole, -1);
  for (const device of panel.devices) for (const [a, b] of DEVICES[device.kind].links) link(`${device.id}.${a}`, `${device.id}.${b}`, -1);
  for (const item of panel.field) if (item.kind === "push") link(`${item.id}.a`, `${item.id}.b`, -1);
  const path = (from: string, to: string): { wires: number[]; devices: Set<string> } | null => {
    const previous = new Map<string, [string, number] | null>([[from, null]]);
    const queue = [from];
    while (queue.length) {
      const node = queue.shift() as string;
      if (node === to) break;
      for (const [next, wire] of adjacency.get(node) ?? []) {
        if (!previous.has(next)) {
          previous.set(next, [node, wire]);
          queue.push(next);
        }
      }
    }
    if (!previous.has(to)) return null;
    const found: number[] = [];
    const devices = new Set<string>();
    let node = to;
    for (let step = previous.get(node); step; step = previous.get(node)) {
      if (step[1] >= 0) found.push(step[1]);
      const device = panel.terminals[node]?.device;
      if (device) devices.add(device);
      node = step[0];
    }
    return { wires: found, devices };
  };
  const walk = (from: string, to: string) => {
    const found = path(from, to);
    if (!found) return;
    for (const wire of found.wires) set.add(wire);
    for (const id of found.devices) {
      const device = panel.devices.find((item) => item.id === id);
      if (!device) continue;
      const extra =
        device.kind === "mint"
          ? [path(`${id}.P`, "S.L"), path(`${id}.N`, "S.N")]
          : DEVICES[device.kind].coil
            ? [path(`${id}.A1`, "S.L"), path(`${id}.A2`, "S.N")]
            : [];
      for (const route of extra) for (const wire of route?.wires ?? []) set.add(wire);
    }
  };
  walk(leaf.L, "S.L");
  walk(leaf.N, "S.N");
  walk(leaf.PE, "S.PE");
  return set;
}
