// Dibujo del cuadro: dónde va cada aparato en el carril, dónde quedan sus
// bornas y por dónde pasa cada cable.
//
// Los aparatos van en filas, agrupados por diferencial y con más hueco entre
// grupos. Debajo de cada fila hay una banda de carriles horizontales: cada
// cable baja de su borna al primer carril libre, va en horizontal y sube o
// baja a la otra borna. Si las bornas están en filas distintas, el cable baja
// por el hueco entre aparatos más cercano o por el canal de la izquierda.

import { DEVICES } from "./aparatos";
import type { Device, FieldItem, Panel, PanelCircuit } from "./modelo";
import type { Wire } from "./red";

export const GEOMETRY = {
  /** Ancho de un módulo de carril en el dibujo. */
  module: 46,
  gap: 18,
  /** Hueco entre grupos de diferenciales. */
  groupGap: 46,
  /** Margen izquierdo: ahí está el canal de los cables que saltan filas. */
  left: 112,
  deviceHeight: 176,
  lane: 6,
  lanes: 14,
  fieldHeight: 122,
  maxWidth: 820,
} as const;

/** Alto de cada banda de carriles. */
export const BAND_HEIGHT = 16 + GEOMETRY.lanes * GEOMETRY.lane + 16;

export interface PlacedDevice {
  device: Device;
  x: number;
  y: number;
  w: number;
  group: string;
}

export type FieldSlot =
  | { type: "bar"; x: number; y: number; w: number }
  | { type: "out"; x: number; y: number; w: number; circuit: PanelCircuit }
  | { type: "push" | "lamp"; x: number; y: number; w: number; item: FieldItem };

export type LayoutRow = { type: "dev"; top: number; items: PlacedDevice[] } | { type: "field"; top: number; items: FieldSlot[] };

export interface TerminalPoint {
  x: number;
  y: number;
  /** Banda de carriles a la que sale el cable. */
  band: number;
  /** Hacia dónde sale el cable: 1 abajo, -1 arriba. */
  dir: 1 | -1;
}

export interface PanelLayout {
  rows: LayoutRow[];
  /** Altura del primer carril de cada banda. */
  bands: number[];
  /** Huecos entre aparatos de cada fila (x por donde puede bajar un cable). */
  gaps: number[][];
  width: number;
  height: number;
  points: Record<string, TerminalPoint>;
}

/** Ancho de carril más estrecho que se admite: caben el IGA y un diferencial con un PIA. */
export const MIN_RAIL_WIDTH = 340;

/**
 * Coloca los aparatos y las bornas. `railWidth` es el ancho de cada fila de
 * carril: en una pantalla estrecha se pasa uno menor para que el cuadro tenga
 * más filas y haya que moverlo menos a los lados.
 */
export function layoutPanel(panel: Panel, railWidth: number = GEOMETRY.maxWidth): PanelLayout {
  const { module, gap, groupGap, left, deviceHeight, fieldHeight } = GEOMETRY;
  const maxWidth = Math.max(MIN_RAIL_WIDTH, Math.min(GEOMETRY.maxWidth, Math.round(railWidth)));
  type Draft = { type: "dev"; items: Array<Omit<PlacedDevice, "y">> } | { type: "field"; items: Array<Omit<FieldSlot, "y">> };
  const drafts: Draft[] = [];
  let x = left;
  let devRow: { type: "dev"; items: Array<Omit<PlacedDevice, "y">> } = { type: "dev", items: [] };
  drafts.push(devRow);
  const newDevRow = () => {
    devRow = { type: "dev", items: [] };
    drafts.push(devRow);
    x = left;
  };
  // Grupos seguidos con el mismo diferencial
  const groups: Array<{ group: string; devices: Device[] }> = [];
  for (const device of panel.devices) {
    const last = groups[groups.length - 1];
    if (last && last.group === device.group) last.devices.push(device);
    else groups.push({ group: device.group, devices: [device] });
  }
  for (const group of groups) {
    const width = group.devices.reduce((sum, device) => sum + DEVICES[device.kind].modules * module, 0) + (group.devices.length - 1) * gap;
    if (devRow.items.length) {
      if (x - gap + groupGap + width > left + maxWidth) newDevRow();
      else x += groupGap - gap;
    }
    for (const device of group.devices) {
      const w = DEVICES[device.kind].modules * module;
      if (devRow.items.length && x + w > left + maxWidth) newDevRow();
      devRow.items.push({ device, x, w, group: group.group });
      x += w + gap;
    }
  }
  const devRight = Math.max(...drafts.flatMap((row) => (row.type === "dev" ? row.items.map((item) => item.x + item.w) : [])));
  const fieldWidth = Math.max(left + maxWidth, devRight);
  const slots: Array<Omit<FieldSlot, "x" | "y">> = [
    { type: "bar", w: panel.bar.length * 20 + 14 },
    ...panel.setup.circuits.map((circuit) => ({ type: "out" as const, w: 82, circuit })),
    ...panel.field.map((item) => ({ type: item.kind, w: item.kind === "push" ? 64 : 82, item })),
  ];
  let fieldRow: { type: "field"; items: Array<Omit<FieldSlot, "y">> } = { type: "field", items: [] };
  drafts.push(fieldRow);
  x = left;
  for (const slot of slots) {
    if (fieldRow.items.length && x + slot.w > fieldWidth) {
      fieldRow = { type: "field", items: [] };
      drafts.push(fieldRow);
      x = left;
    }
    fieldRow.items.push({ ...slot, x } as Omit<FieldSlot, "y">);
    x += slot.w + 16;
  }

  // Alturas: banda de carriles encima de cada fila
  let y = 68;
  const bands: number[] = [];
  const rows: LayoutRow[] = [];
  for (const draft of drafts) {
    bands.push(y + 16);
    y += BAND_HEIGHT;
    const top = y;
    if (draft.type === "dev") rows.push({ type: "dev", top, items: draft.items.map((item) => ({ ...item, y: top })) });
    else rows.push({ type: "field", top, items: draft.items.map((item) => ({ ...item, y: top }) as FieldSlot) });
    y += draft.type === "dev" ? deviceHeight : fieldHeight;
  }
  const height = y + 18;

  const points: Record<string, TerminalPoint> = {};
  const put = (id: string, px: number, py: number, band: number, dir: 1 | -1) => (points[id] = { x: px, y: py, band, dir });
  put("S.L", left + 14, 52, 0, 1);
  put("S.N", left + 40, 52, 0, 1);
  put("S.PE", left + 66, 52, 0, 1);
  const gaps: number[][] = [];
  rows.forEach((row, index) => {
    gaps[index] = [left - 18];
    if (row.type === "dev") {
      for (const item of row.items) {
        gaps[index].push(item.x + item.w + 8);
        const spec = DEVICES[item.device.kind];
        for (const terminal of spec.top) put(`${item.device.id}.${terminal.key}`, item.x + item.w * terminal.x, row.top + 18, index, -1);
        for (const terminal of spec.bottom) put(`${item.device.id}.${terminal.key}`, item.x + item.w * terminal.x, row.top + deviceHeight - 18, index + 1, 1);
      }
    } else {
      for (const slot of row.items) {
        gaps[index].push(slot.x + slot.w + 8);
        const ty = row.top + 14;
        if (slot.type === "bar") panel.bar.forEach((hole, order) => put(hole, slot.x + 14 + order * 20, ty, index, -1));
        else if (slot.type === "out") (["L", "N", "PE"] as const).forEach((role, order) => put(`O-${slot.circuit.id}.${role}`, slot.x + 15 + order * 26, ty, index, -1));
        else if (slot.type === "push") {
          put(`${slot.item.id}.a`, slot.x + 18, ty, index, -1);
          put(`${slot.item.id}.b`, slot.x + 46, ty, index, -1);
        } else (["L", "N", "PE"] as const).forEach((role, order) => put(`${slot.item.id}.${role}`, slot.x + 15 + order * 26, ty, index, -1));
      }
    }
  });
  const width = Math.max(fieldWidth, ...rows.flatMap((row) => row.items.map((item) => item.x + item.w))) + 36;
  return { rows, bands, gaps, width, height, points };
}

/** Trazado de cada cable (atributo `d` de un `<path>` de SVG), en el mismo orden que los cables. */
export function routeWires(layout: PanelLayout, wires: readonly Wire[]): string[] {
  const { lane: laneStep, lanes: laneCount, left } = GEOMETRY;
  const used: Array<Array<Array<[number, number]>>> = layout.bands.map(() => []);
  const gapUse = new Map<string, number>();
  // Primer carril de la banda sin otro cable en ese tramo horizontal
  const lane = (band: number, x1: number, x2: number): number => {
    const taken = used[band] ?? (used[band] = []);
    const a = Math.min(x1, x2) - 6;
    const z = Math.max(x1, x2) + 6;
    let index = 0;
    for (; index < laneCount; index++) if (!(taken[index] ?? []).some(([p, q]) => !(z < p || a > q))) break;
    if (index === laneCount) index = taken.flat().length % laneCount;
    (taken[index] ??= []).push([a, z]);
    return (layout.bands[band] ?? 0) + index * laneStep;
  };
  return wires.map((wire) => {
    const A = layout.points[wire.a];
    const B = layout.points[wire.b];
    if (!A || !B) return "";
    if (A.band === B.band) {
      const y = lane(A.band, A.x, B.x);
      return `M${A.x} ${A.y}V${y}H${B.x}V${B.y}`;
    }
    const [p, q] = A.band < B.band ? [A, B] : [B, A];
    let riser: number;
    if (q.band - p.band === 1) {
      // Por el hueco entre aparatos más cercano, con un pequeño desvío si ya baja otro cable
      const options = layout.gaps[p.band] ?? [left - 18];
      const middle = (p.x + q.x) / 2;
      let best = options[0];
      for (const option of options) if (Math.abs(option - middle) < Math.abs(best - middle)) best = option;
      const key = String(best);
      const count = (gapUse.get(key) ?? 0) + 1;
      gapUse.set(key, count);
      riser = best + [0, -4, 4, -7, 7][(count - 1) % 5];
    } else {
      const count = (gapUse.get("left") ?? 0) + 1;
      gapUse.set("left", count);
      riser = left - 38 - ((count - 1) % 11) * 6;
    }
    const y1 = lane(p.band, p.x, riser);
    const y2 = lane(q.band, riser, q.x);
    return `M${p.x} ${p.y}V${y1}H${riser}V${y2}H${q.x}V${q.y}`;
  });
}

/**
 * El mismo trazado con los codos redondeados, como un cable de verdad. Solo
 * entiende lo que escribe `routeWires`: un punto de salida y tramos rectos en
 * vertical y en horizontal.
 */
export function roundedPath(d: string, radius = 5): string {
  const tokens = d.match(/[MVH]|-?\d+(?:\.\d+)?/g);
  if (!tokens || tokens[0] !== "M") return d;
  const points: Array<[number, number]> = [[Number(tokens[1]), Number(tokens[2])]];
  for (let index = 3; index + 1 < tokens.length; index += 2) {
    const [x, y] = points[points.length - 1];
    const value = Number(tokens[index + 1]);
    const next: [number, number] = tokens[index] === "V" ? [x, value] : [value, y];
    // Un tramo sin largo no hace codo
    if (next[0] !== x || next[1] !== y) points.push(next);
  }
  if (points.length < 3) return d;
  const round = (value: number) => Math.round(value * 10) / 10;
  let out = `M${points[0][0]} ${points[0][1]}`;
  for (let index = 1; index < points.length - 1; index++) {
    const [px, py] = points[index - 1];
    const [x, y] = points[index];
    const [nx, ny] = points[index + 1];
    const before = Math.hypot(x - px, y - py);
    const after = Math.hypot(nx - x, ny - y);
    const r = Math.min(radius, before / 2, after / 2);
    const ax = x - ((x - px) / before) * r;
    const ay = y - ((y - py) / before) * r;
    const bx = x + ((nx - x) / after) * r;
    const by = y + ((ny - y) / after) * r;
    out += `L${round(ax)} ${round(ay)}Q${x} ${y} ${round(bx)} ${round(by)}`;
  }
  const last = points[points.length - 1];
  return `${out}L${last[0]} ${last[1]}`;
}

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
