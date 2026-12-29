// Cableado automático del cuadro y ejemplos ya cableados (escalera con
// automático, pasillo con telerruptor).

import { type ExtraKind, type WireColor } from "./aparatos";
import { buildPanel, type Device, type ExtraItem, type Panel } from "./modelo";
import type { Wire } from "./red";
import { DWELLING_RCD } from "@/lib/normativa/rebt";

export type KitKind = "esc" | "tel";

interface KitSpec {
  name: string;
  /** Lo que trae, en este orden. */
  items: ReadonlyArray<{ kind: ExtraKind; ratingA?: number; seconds?: number }>;
  /** Cables, a partir de los ids de lo que trae y de las dos bornas (fase y neutro) de las que se cuelga. */
  wires: (ids: string[], feed: readonly [string, string]) => Array<readonly [string, string, WireColor]>;
}

export const KITS: Record<KitKind, KitSpec> = {
  esc: {
    name: "Escalera con automático",
    items: [{ kind: "pia", ratingA: 10 }, { kind: "mint", seconds: 20 }, { kind: "push" }, { kind: "push" }, { kind: "lamp" }],
    wires: ([q, ae, s1, s2, e], [fl, fn]) => [
      [fl, `${q}.Lt`, "L"],
      [fn, `${q}.Nt`, "N"],
      [`${q}.Lb`, `${ae}.L`, "L"],
      [`${q}.Nb`, `${ae}.N`, "N"],
      [`${ae}.L`, `${s1}.a`, "L"],
      [`${s1}.a`, `${s2}.a`, "L"],
      [`${s1}.b`, `${ae}.P`, "L"],
      [`${s1}.b`, `${s2}.b`, "L"],
      [`${ae}.O`, `${e}.L`, "L"],
      [`${ae}.N`, `${e}.N`, "N"],
      [`TB.${e}`, `${e}.PE`, "PE"],
    ],
  },
  tel: {
    name: "Pasillo con telerruptor",
    items: [{ kind: "pia", ratingA: 10 }, { kind: "tele" }, { kind: "push" }, { kind: "push" }, { kind: "lamp" }, { kind: "lamp" }],
    wires: ([q, tl, s1, s2, e1, e2], [fl, fn]) => [
      [fl, `${q}.Lt`, "L"],
      [fn, `${q}.Nt`, "N"],
      [`${q}.Lb`, `${s1}.a`, "L"],
      [`${s1}.a`, `${s2}.a`, "L"],
      [`${s1}.b`, `${tl}.A1`, "L"],
      [`${s1}.b`, `${s2}.b`, "L"],
      [`${q}.Nb`, `${tl}.A2`, "N"],
      [`${q}.Lb`, `${tl}.1`, "L"],
      [`${tl}.2`, `${e1}.L`, "L"],
      [`${e1}.L`, `${e2}.L`, "L"],
      [`${tl}.A2`, `${e1}.N`, "N"],
      [`${e1}.N`, `${e2}.N`, "N"],
      [`TB.${e1}`, `${e1}.PE`, "PE"],
      [`TB.${e2}`, `${e2}.PE`, "PE"],
    ],
  },
};

export function kitKindOf(kit: string): KitKind | null {
  const kind = kit.split("-")[0];
  return kind === "esc" || kind === "tel" ? kind : null;
}

/** Cables por borna como mucho: dos con puntera doble; uno por agujero de la borna de tierra. */
export function terminalCapacity(panel: Panel, terminal: string): number {
  return panel.terminals[terminal]?.bar ? 1 : 2;
}

/**
 * Cuadro cableado entero: llegada, IGA, diferenciales en puente, PIA en puente, salidas, tierras y los ejemplos.
 * `previous` son los cables que ya había: solo se aprovechan los de los ejemplos a los que se les ha quitado alguna pieza.
 */
export function autoWire(panel: Panel, extras: readonly ExtraItem[], previous: readonly Wire[] = []): Wire[] {
  const wires: Wire[] = [];
  const add = (a: string, b: string, color: WireColor) => wires.push({ a, b, color });
  add("S.L", "IGA.Lt", "L");
  add("S.N", "IGA.Nt", "N");
  add("S.PE", "TB.0", "PE");
  const rcds = panel.devices.filter((device) => device.kind === "id" && !device.extra);
  rcds.forEach((rcd, index) => {
    const before = index > 0 ? rcds[index - 1] : null;
    add(before ? `${before.id}.Lt` : "IGA.Lb", `${rcd.id}.Lt`, "L");
    add(before ? `${before.id}.Nt` : "IGA.Nb", `${rcd.id}.Nt`, "N");
    const group = rcd.id === "IDVE" ? "VE" : Number(rcd.id.slice(2));
    const breakers = panel.devices.filter((device) => device.kind === "pia" && device.circuit && device.circuit.rcd === group);
    breakers.forEach((breaker, order) => {
      const previous = order > 0 ? breakers[order - 1] : null;
      add(previous ? `${previous.id}.Lt` : `${rcd.id}.Lb`, `${breaker.id}.Lt`, "L");
      add(previous ? `${previous.id}.Nt` : `${rcd.id}.Nb`, `${breaker.id}.Nt`, "N");
      const circuit = breaker.circuit;
      if (circuit) {
        add(`${breaker.id}.Lb`, `O-${circuit.id}.L`, "L");
        add(`${breaker.id}.Nb`, `O-${circuit.id}.N`, "N");
      }
    });
  });
  for (const circuit of panel.setup.circuits) add(`TB.${circuit.id}`, `O-${circuit.id}.PE`, "PE");
  const wired = [...wires, ...allKitWires(panel, extras, wires)];
  return [...wired, ...keptWires(panel, extras, previous, wired)];
}

/** Ejemplos a los que se les ha quitado alguna pieza: no se sabe cablearlos solos. */
function brokenKits(extras: readonly ExtraItem[]): Array<{ kit: string; kind: KitKind }> {
  return [...new Set(extras.flatMap((item) => (item.kit ? [item.kit] : [])))].flatMap((kit) => {
    const kind = kitKindOf(kit);
    const pieces = extras.filter((item) => item.kit === kit && item.kind !== "id").length;
    return kind && pieces !== KITS[kind].items.length ? [{ kit, kind }] : [];
  });
}

export const incompleteKits = (extras: readonly ExtraItem[]): KitKind[] => brokenKits(extras).map(({ kind }) => kind);

/** Los cables que ya tenían los ejemplos incompletos. Si el hueco del que colgaban se ha ocupado, su PIA busca otro. */
function keptWires(panel: Panel, extras: readonly ExtraItem[], previous: readonly Wire[], wired: readonly Wire[]): Wire[] {
  const out: Wire[] = [];
  if (previous.length === 0) return out;
  const count = (terminal: string) => [...wired, ...out].filter((wire) => wire.a === terminal || wire.b === terminal).length;
  const fits = (wire: Wire) => [wire.a, wire.b].every((id) => panel.terminals[id] && count(id) < terminalCapacity(panel, id));
  for (const { kit } of brokenKits(extras)) {
    const mine = new Set(extras.flatMap((item) => (item.kit === kit ? [item.id] : [])));
    const inside = (id: string) => mine.has(id.startsWith("TB.") ? id.slice(3) : id.split(".")[0]);
    const own = previous.filter((wire) => inside(wire.a) || inside(wire.b));
    const internal = own.filter((wire) => inside(wire.a) && inside(wire.b));
    // Primero lo de dentro del ejemplo: así un cable de fuera no le quita el sitio
    for (const wire of internal) if (fits(wire)) out.push(wire);
    const breaker = extras.find((item) => item.kit === kit && item.kind === "pia");
    const feeds = own.filter((wire) => !internal.includes(wire));
    const isFeed = (wire: Wire, terminal: string) => wire.a === terminal || wire.b === terminal;
    const feedL = breaker && feeds.find((wire) => isFeed(wire, `${breaker.id}.Lt`));
    const feedN = breaker && feeds.find((wire) => isFeed(wire, `${breaker.id}.Nt`));
    for (const wire of feeds) if (wire !== feedL && wire !== feedN && fits(wire)) out.push(wire);
    if (!breaker || !feedL || !feedN) {
      for (const wire of [feedL, feedN]) if (wire && fits(wire)) out.push(wire);
    } else if (fits(feedL) && fits(feedN)) out.push(feedL, feedN);
    else {
      const pair = freePair(panel, extras, [...wired, ...out], breaker.host ?? null);
      if (pair) out.push({ a: pair[0], b: `${breaker.id}.Lt`, color: "L" }, { a: pair[1], b: `${breaker.id}.Nt`, color: "N" });
    }
  }
  return out;
}

/** Diferenciales de los que se puede colgar un ejemplo: los del cuadro (no el de la recarga) y los que trajo otro ejemplo. */
function hostRcds(panel: Panel): Device[] {
  return panel.devices.filter((device) => device.kind === "id" && device.id !== "IDVE" && (!device.extra || device.kit !== null));
}

/** Diferencial del que cuelga un PIA según el reparto (no según los cables). */
function hostOf(device: Device, extras: readonly ExtraItem[]): string | null {
  if (device.circuit) return typeof device.circuit.rcd === "number" ? `ID${device.circuit.rcd}` : null;
  return extras.find((item) => item.id === device.id)?.host ?? null;
}

/**
 * Circuitos que ya cuelgan de cada diferencial, para no pasar de cinco
 * (ITC-BT-25, apdo. 2.3.2). El que solo lleva circuitos conflictivos
 * (lavadora, calefacción, aire, secadora) se da por lleno: se deja para ellos.
 */
export function rcdLoads(panel: Panel, extras: readonly ExtraItem[]): Record<string, number> {
  const loads: Record<string, number> = {};
  const hosts = hostRcds(panel);
  const general = hosts.filter((device) => !device.extra);
  for (const device of hosts) {
    if (device.extra) {
      loads[device.id] = 0;
      continue;
    }
    const group = Number(device.id.slice(2));
    const circuits = panel.setup.circuits.filter((circuit) => circuit.rcd === group);
    const onlyConflictive = general.length > 1 && circuits.length > 0 && circuits.every((circuit) => circuit.conflictive);
    loads[device.id] = onlyConflictive ? DWELLING_RCD.circuitsPerRcd : new Set(circuits.map((circuit) => circuit.unit)).size;
  }
  for (const item of extras) if (item.kind === "pia" && item.kit && item.host && loads[item.host] !== undefined) loads[item.host]++;
  return loads;
}

/** Dos bornas libres (fase y neutro) de las que colgar algo: debajo de un diferencial o en el puente de arriba de un PIA. */
export function freePair(panel: Panel, extras: readonly ExtraItem[], wires: readonly Wire[], host: string | null = null): readonly [string, string] | null {
  const count = (terminal: string) => wires.filter((wire) => wire.a === terminal || wire.b === terminal).length;
  const pairs: Array<readonly [string, string]> = [];
  for (const device of hostRcds(panel)) if (!host || device.id === host) pairs.push([`${device.id}.Lb`, `${device.id}.Nb`]);
  for (const device of panel.devices) {
    if (device.kind !== "pia" || device.circuit?.ev) continue;
    if (!host || hostOf(device, extras) === host) pairs.push([`${device.id}.Lt`, `${device.id}.Nt`]);
  }
  return pairs.find(([l, n]) => panel.terminals[l] && panel.terminals[n] && count(l) < 2 && count(n) < 2) ?? null;
}

/** Cables de un ejemplo: primero su diferencial propio, si lo trae, y luego el ejemplo colgado de su diferencial. */
export function kitWires(panel: Panel, extras: readonly ExtraItem[], kit: string, wires: readonly Wire[]): Wire[] {
  const kind = kitKindOf(kit);
  if (!kind) return [];
  const spec = KITS[kind];
  const mine = extras.filter((item) => item.kit === kit);
  const ownRcd = mine.find((item) => item.kind === "id");
  const items = mine.filter((item) => item.kind !== "id");
  if (items.length !== spec.items.length) return [];
  const out: Wire[] = [];
  const count = (terminal: string) => [...wires, ...out].filter((wire) => wire.a === terminal || wire.b === terminal).length;
  if (ownRcd && count(`${ownRcd.id}.Lt`) === 0 && count(`${ownRcd.id}.Nt`) === 0) {
    // Se alimenta del puente de arriba del último diferencial, o de debajo del IGA
    const feeds: Array<readonly [string, string]> = [
      ...hostRcds(panel)
        .filter((device) => device.id !== ownRcd.id)
        .reverse()
        .map((device) => [`${device.id}.Lt`, `${device.id}.Nt`] as const),
      ["IGA.Lb", "IGA.Nb"],
    ];
    const feed = feeds.find(([l, n]) => panel.terminals[l] && panel.terminals[n] && count(l) < 2 && count(n) < 2);
    if (feed) out.push({ a: feed[0], b: `${ownRcd.id}.Lt`, color: "L" }, { a: feed[1], b: `${ownRcd.id}.Nt`, color: "N" });
  }
  let host = items.find((item) => item.kind === "pia")?.host ?? ownRcd?.id ?? null;
  if (host && !panel.devices.some((device) => device.id === host)) host = null;
  const pair = freePair(panel, extras, [...wires, ...out], host);
  if (!pair) return out;
  for (const [a, b, color] of spec.wires(
    items.map((item) => item.id),
    pair,
  ))
    if (panel.terminals[a] && panel.terminals[b]) out.push({ a, b, color });
  return out;
}

function allKitWires(panel: Panel, extras: readonly ExtraItem[], wires: readonly Wire[]): Wire[] {
  const out: Wire[] = [];
  const kits = [...new Set(extras.flatMap((item) => (item.kit ? [item.kit] : [])))];
  for (const kit of kits) out.push(...kitWires(panel, extras, kit, [...wires, ...out]));
  return out;
}

export interface KitPlan {
  extras: ExtraItem[];
  seq: number;
  kit: string;
  /** Diferencial que trae el ejemplo porque los demás están llenos, o `null`. */
  ownRcd: string | null;
}

/** Añade un ejemplo: lo cuelga del primer diferencial con menos de cinco circuitos; si no hay, le pone uno propio. */
export function planKit(panel: Panel, extras: readonly ExtraItem[], kind: KitKind, seq: number): KitPlan {
  const loads = rcdLoads(panel, extras);
  const kit = `${kind}-${seq + 1}`;
  const added: ExtraItem[] = [];
  let next = seq;
  const newId = () => `X${++next}`;
  let host = Object.keys(loads).find((id) => loads[id] < DWELLING_RCD.circuitsPerRcd) ?? null;
  let ownRcd: string | null = null;
  if (!host) {
    ownRcd = newId();
    host = ownRcd;
    added.push({ id: ownRcd, kind: "id", kit });
  }
  for (const item of KITS[kind].items) {
    added.push({
      id: newId(),
      kind: item.kind,
      kit,
      ...(item.ratingA !== undefined ? { ratingA: item.ratingA } : {}),
      ...(item.seconds !== undefined ? { seconds: item.seconds } : {}),
      ...(item.kind === "pia" ? { host } : {}),
    });
  }
  return { extras: [...extras, ...added], seq: next, kit, ownRcd };
}

/** Añade un ejemplo y lo cablea. Devuelve lo añadido, los cables nuevos y si ha quedado colgado. */
export function addKit(panel: Panel, extras: readonly ExtraItem[], wires: readonly Wire[], kind: KitKind, seq: number) {
  const plan = planKit(panel, extras, kind, seq);
  const next = buildPanel(panel.setup, plan.extras);
  const added = kitWires(next, plan.extras, plan.kit, wires);
  const breaker = plan.extras.find((item) => item.kit === plan.kit && item.kind === "pia");
  const hung = breaker ? added.some((wire) => wire.b === `${breaker.id}.Lt`) : false;
  return { ...plan, panel: next, wires: [...wires, ...added], hung };
}
