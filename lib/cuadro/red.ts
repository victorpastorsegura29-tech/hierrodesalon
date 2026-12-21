// Red eléctrica del cuadro: qué bornas quedan unidas entre sí según los cables
// y el estado de cada aparato (palancas, bobinas, pulsadores).
//
// Se resuelve con conjuntos disjuntos (union-find): dos bornas están al mismo
// potencial si están en el mismo conjunto. Basta para saber si llega la fase,
// si hay un cortocircuito o si un aparato corta un circuito.

import { DEVICES, type LinkKind, type WireColor } from "./aparatos";
import { SOURCE_TERMINALS, type Device, type Panel } from "./modelo";

export interface Wire {
  a: string;
  b: string;
  color: WireColor;
}

/** Por qué ha saltado una protección: corto fase-neutro, fase-tierra, neutro-tierra, desequilibrio o botón de prueba. */
export type TripCause = "LN" | "LPE" | "NPE" | "DES" | "TEST";

export interface DeviceState {
  /** Protecciones: `false` con la palanca bajada. Telerruptor: `true` encendido. */
  on?: boolean;
  trip?: TripCause;
  /** La bobina tiene tensión. */
  coil?: boolean;
  /** El automático de escalera está contando y sus lámparas encendidas. */
  run?: boolean;
  /** Hasta cuándo cuenta, en ms (reloj de `Date.now`). */
  until?: number;
  /** El pulsador está apretado. */
  pressed?: boolean;
}

export type DeviceStates = Record<string, DeviceState>;

export class UnionFind {
  private readonly parent = new Map<string, string>();

  find(item: string): string {
    let root = item;
    for (;;) {
      const up = this.parent.get(root);
      if (up === undefined || up === root) break;
      root = up;
    }
    // Acorta el camino para la próxima vez
    let node = item;
    while (node !== root) {
      const up = this.parent.get(node) ?? root;
      this.parent.set(node, root);
      node = up;
    }
    return root;
  }

  union(a: string, b: string): void {
    const rootA = this.find(a);
    const rootB = this.find(b);
    if (rootA !== rootB) this.parent.set(rootA, rootB);
  }

  same(a: string, b: string): boolean {
    return this.find(a) === this.find(b);
  }
}

/** Encendido o cerrado: las protecciones lo están salvo que se bajen; el telerruptor, solo si se ha encendido. */
export function isOn(device: Device, state: DeviceState | undefined): boolean {
  return device.kind === "tele" ? state?.on === true : state?.on !== false;
}

function linkClosed(kind: LinkKind, state: DeviceState | undefined): boolean {
  switch (kind) {
    case "prot":
      return state?.on !== false;
    case "tele":
      return state?.on === true;
    case "mint":
      return state?.run === true;
    case "coil":
      return state?.coil === true;
  }
}

/**
 * - `wires`: solo los cables (y la borna de tierra, que es una pieza).
 * - `closed`: todo cerrado y los pulsadores apretados (lo que podría llegar a pasar).
 * - `actual`: como está ahora.
 */
export type NetMode = "wires" | "closed" | "actual";

export interface NetOptions {
  /** Cable que no se cuenta (para ver si un fallo desaparece al quitarlo). */
  skip?: Wire;
  /** Aparatos que se dan por abiertos (para ver qué corta cada uno). */
  open?: ReadonlySet<string>;
  /** En `closed`, deja los pulsadores sin apretar. */
  noPush?: boolean;
}

export function buildNets(panel: Panel, wires: readonly Wire[], states: DeviceStates, mode: NetMode, options: NetOptions = {}): UnionFind {
  const nets = new UnionFind();
  for (const wire of wires) if (wire !== options.skip) nets.union(wire.a, wire.b);
  for (const hole of panel.bar) nets.union("TB.0", hole);
  if (mode === "wires") return nets;
  for (const device of panel.devices) {
    if (options.open?.has(device.id)) continue;
    for (const [a, b, kind] of DEVICES[device.kind].links) {
      if (mode === "closed" || linkClosed(kind, states[device.id])) nets.union(`${device.id}.${a}`, `${device.id}.${b}`);
    }
  }
  for (const item of panel.field) {
    if (item.kind !== "push") continue;
    const pressed = mode === "closed" ? !options.noPush : states[item.id]?.pressed === true;
    if (pressed) nets.union(`${item.id}.a`, `${item.id}.b`);
  }
  return nets;
}

export type Fault = "LN" | "LPE";

export function faultOf(nets: UnionFind): Fault | null {
  if (nets.same(SOURCE_TERMINALS.L, SOURCE_TERMINALS.N)) return "LN";
  if (nets.same(SOURCE_TERMINALS.L, SOURCE_TERMINALS.PE)) return "LPE";
  return null;
}

/**
 * Cables que provocan un fallo: de los que al quitarlos desaparece, los que
 * unen bornas de distinto papel (fase con neutro...). Si no hay, el último que
 * se puso.
 */
export function culprits(panel: Panel, wires: readonly Wire[], states: DeviceStates, mode: NetMode, fault: Fault): Wire[] {
  const clearing = wires.filter((wire) => faultOf(buildNets(panel, wires, states, mode, { skip: wire })) !== fault);
  const mixed = clearing.filter((wire) => panel.terminals[wire.a]?.role !== panel.terminals[wire.b]?.role);
  return mixed.length > 0 ? mixed : clearing.slice(-1);
}

/** De qué cuelga cada aparato y cada salida, siguiendo la fase por los cables (para el unifilar y para saber qué salta antes). */
export interface FeedTree {
  parent: Record<string, string | null>;
  children: Record<string, string[]>;
  /** Profundidad desde la llegada (1 = cuelga de la llegada); -1 si no llega. */
  depth: Record<string, number>;
  orphans: Device[];
}

export const TREE_ROOT = "SRC";

export function buildFeedTree(panel: Panel, wires: readonly Wire[]): FeedTree {
  const nets = buildNets(panel, wires, {}, "wires");
  const feeders = new Map<string, string[]>();
  const addFeeder = (net: string, id: string) => feeders.set(net, [...(feeders.get(net) ?? []), id]);
  addFeeder(nets.find(SOURCE_TERMINALS.L), TREE_ROOT);
  for (const device of panel.devices) addFeeder(nets.find(`${device.id}.${DEVICES[device.kind].output}`), device.id);
  const pick = (net: string, self: string | null): string | null => {
    const found = (feeders.get(net) ?? []).filter((id) => id !== self);
    return found.includes(TREE_ROOT) ? TREE_ROOT : (found[0] ?? null);
  };
  const parent: Record<string, string | null> = {};
  for (const device of panel.devices) parent[device.id] = pick(nets.find(`${device.id}.${DEVICES[device.kind].input}`), device.id);
  for (const leaf of panel.leaves) parent[leaf.id] = pick(nets.find(leaf.L), null);
  const depth: Record<string, number> = { [TREE_ROOT]: 0 };
  const depthOf = (id: string): number => {
    if (id in depth) return depth[id];
    depth[id] = -1; // evita los bucles
    const up = parent[id];
    const above = up ? depthOf(up) : -1;
    depth[id] = above < 0 ? -1 : above + 1;
    return depth[id];
  };
  const order = [...panel.devices.map((device) => device.id), ...panel.leaves.map((leaf) => leaf.id)];
  for (const id of order) depthOf(id);
  const children: Record<string, string[]> = { [TREE_ROOT]: [] };
  for (const id of order) {
    const up = parent[id];
    if (depth[id] > 0 && up) (children[up] ??= []).push(id);
  }
  return { parent, children, depth, orphans: panel.devices.filter((device) => depth[device.id] < 0) };
}
