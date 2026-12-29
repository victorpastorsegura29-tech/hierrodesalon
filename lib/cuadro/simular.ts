// Simulación del cuadro: saltos de las protecciones, bobinas, telerruptores y
// automáticos de escalera, hasta que todo se queda quieto.
//
// Criterios de la herramienta (simplificados, no son cálculos de la norma):
// - Ante un cortocircuito salta la protección más cercana al fallo que lo
//   despeja; si es a tierra, antes los diferenciales. Con la fase a tierra
//   por encima del diferencial también se baja la palanca, para poder seguir,
//   pero en una red TT la corriente puede no bastar: el mensaje lo avisa.
// - Un neutro unido a tierra después de un diferencial lo hace saltar.
// - Si la fase y el neutro de una salida no pasan los dos por el mismo
//   diferencial, ese diferencial salta en cuanto hay consumo.
// - El telerruptor cambia en cada subida de tensión de su bobina; el
//   automático de escalera vuelve a contar desde el principio mientras se pulsa.

import { DEVICES } from "./aparatos";
import { SOURCE_TERMINALS, type Device, type Leaf, type Panel } from "./modelo";
import { buildFeedTree, buildNets, culprits, faultOf, isOn, type DeviceStates, type Fault, type TripCause, type UnionFind, type Wire } from "./red";

export interface TripEvent {
  device: Device;
  cause: TripCause;
  culprits: Wire[];
  /** Salida desequilibrada (en los saltos por desequilibrio). */
  leaf?: Leaf;
}

export interface Simulation {
  nets: UnionFind;
  /** Red de la fase, del neutro y de la tierra de la llegada; `null` si hay un corto antes de cualquier protección. */
  L: string | null;
  N: string | null;
  PE: string | null;
  /** Cortocircuito que ninguna protección del cuadro despeja (saltarían los fusibles de la CGP). */
  fatal: { fault: Fault; culprits: Wire[] } | null;
}

export interface SettleResult {
  states: DeviceStates;
  events: TripEvent[];
  sim: Simulation;
}

/** Vueltas como mucho para que todo se quede quieto (un relé que se alimenta a sí mismo podría oscilar). */
const MAX_ROUNDS = 24;

export function settle(panel: Panel, wires: readonly Wire[], previous: DeviceStates, now: number): SettleResult {
  const states: DeviceStates = structuredClone(previous);
  const stateOf = (id: string) => (states[id] ??= {});
  const events: TripEvent[] = [];
  const toggled = new Set<string>();
  const depth = buildFeedTree(panel, wires).depth;
  let fatal: Simulation["fatal"] = null;

  for (let round = 0; round < MAX_ROUNDS; round++) {
    const nets = buildNets(panel, wires, states, "actual");
    const fault = faultOf(nets);
    if (fault) {
      const blame = culprits(panel, wires, states, "actual", fault);
      const closed = panel.devices.filter((device) => DEVICES[device.kind].protective && isOn(device, states[device.id]));
      // Un corto entre fase y neutro no lo ve el diferencial
      const pool = fault === "LPE" ? closed : closed.filter((device) => device.kind !== "id");
      const clearing = pool.filter((device) => !faultOf(buildNets(panel, wires, states, "actual", { open: new Set([device.id]) })));
      if (clearing.length === 0) {
        fatal = { fault, culprits: blame };
        break;
      }
      let candidates = clearing;
      if (fault === "LPE" && clearing.some((device) => device.kind === "id")) candidates = clearing.filter((device) => device.kind === "id");
      const tripped = [...candidates].sort((a, b) => (depth[b.id] ?? 0) - (depth[a.id] ?? 0))[0];
      Object.assign(stateOf(tripped.id), { on: false, trip: fault });
      events.push({ device: tripped, cause: fault, culprits: blame });
      continue;
    }

    const L = nets.find(SOURCE_TERMINALS.L);
    const N = nets.find(SOURCE_TERMINALS.N);
    const PE = nets.find(SOURCE_TERMINALS.PE);
    const rcds = panel.devices.filter((device) => device.kind === "id" && isOn(device, states[device.id]));

    // Neutro unido a tierra después de un diferencial
    const bonded = rcds.find((device) => {
      if (nets.find(`${device.id}.Nb`) !== PE || nets.find(`${device.id}.Lb`) !== L) return false;
      const opened = buildNets(panel, wires, states, "actual", { open: new Set([device.id]) });
      return opened.same(`${device.id}.Nb`, SOURCE_TERMINALS.PE);
    });
    if (bonded) {
      Object.assign(stateOf(bonded.id), { on: false, trip: "NPE" });
      events.push({ device: bonded, cause: "NPE", culprits: [] });
      continue;
    }

    // Fase y neutro de una salida que no pasan los dos por el mismo diferencial
    let unbalanced: { device: Device; leaf: Leaf } | null = null;
    for (const leaf of panel.leaves) {
      if (nets.find(leaf.L) !== L || nets.find(leaf.N) !== N) continue;
      for (const device of rcds) {
        const opened = buildNets(panel, wires, states, "actual", { open: new Set([device.id]) });
        const cutsL = !opened.same(leaf.L, SOURCE_TERMINALS.L);
        const cutsN = !opened.same(leaf.N, SOURCE_TERMINALS.N);
        if (cutsL !== cutsN) {
          unbalanced = { device, leaf };
          break;
        }
      }
      if (unbalanced) break;
    }
    if (unbalanced) {
      Object.assign(stateOf(unbalanced.device.id), { on: false, trip: "DES" });
      events.push({ device: unbalanced.device, cause: "DES", culprits: [], leaf: unbalanced.leaf });
      continue;
    }

    // Bobinas, telerruptores y automáticos de escalera
    let changed = false;
    for (const device of panel.devices) {
      const state = stateOf(device.id);
      if (DEVICES[device.kind].coil) {
        const a = nets.find(`${device.id}.A1`);
        const b = nets.find(`${device.id}.A2`);
        const energized = (a === L && b === N) || (a === N && b === L);
        if (energized !== (state.coil === true)) {
          state.coil = energized;
          if (device.kind === "tele") {
            // Cambia solo al subir la tensión, y una vez por pulsación
            if (energized && !toggled.has(device.id)) {
              state.on = !state.on;
              toggled.add(device.id);
              changed = true;
            }
          } else changed = true;
        }
      } else if (device.kind === "mint") {
        const powered = nets.find(`${device.id}.L`) === L && nets.find(`${device.id}.N`) === N;
        if (powered && nets.find(`${device.id}.P`) === L) state.until = now + device.seconds * 1000;
        const run = powered && (state.until ?? 0) > now;
        if (run !== (state.run === true)) {
          state.run = run;
          changed = true;
        }
      }
    }
    if (!changed) break;
  }

  const nets = buildNets(panel, wires, states, "actual");
  const sim: Simulation = fatal
    ? { nets, L: null, N: null, PE: null, fatal }
    : { nets, L: nets.find(SOURCE_TERMINALS.L), N: nets.find(SOURCE_TERMINALS.N), PE: nets.find(SOURCE_TERMINALS.PE), fatal: null };
  return { states, events, sim };
}

/** La borna tiene fase. */
export function isLive(sim: Simulation, terminal: string): boolean {
  return sim.L !== null && sim.nets.find(terminal) === sim.L;
}

/** Le llegan fase y neutro (en cualquier orden): la lámpara luce o la toma funciona. */
export function isPowered(sim: Simulation, leaf: Pick<Leaf, "L" | "N">): boolean {
  if (sim.L === null || sim.N === null) return false;
  const a = sim.nets.find(leaf.L);
  const b = sim.nets.find(leaf.N);
  return (a === sim.L && b === sim.N) || (a === sim.N && b === sim.L);
}

/** Segundos que le quedan a un automático de escalera, o `null` si está parado. */
export function timerLeft(states: DeviceStates, id: string, now: number): number | null {
  const state = states[id];
  if (!state?.run) return null;
  return Math.max(0, Math.ceil(((state.until ?? now) - now) / 1000));
}
