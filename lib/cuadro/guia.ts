// Guía de cableado: qué cables faltan para que el cuadro quede como el del
// reparto, respetando los que ya ha puesto la persona.
//
// La referencia es el cableado completo (`autoWire`). Un cable de la
// referencia «ya está» si sus dos bornas están unidas por cables, aunque sea
// por otro camino: quien puentea de otra manera no tiene que rehacerlo.

import type { WireColor } from "./aparatos";
import { autoWire, terminalCapacity } from "./cablear";
import type { ExtraItem, Panel } from "./modelo";
import { buildNets, type Wire } from "./red";

export interface GuidePlan {
  /** Cables que se pueden poner, en el orden en que se cablea un cuadro: llegada, IGA, diferenciales, PIA, salidas y tierras. */
  wires: Wire[];
  /** Cables que faltan y no caben: sus bornas ya llevan dos cables y no hay otra de la misma red con sitio. */
  blocked: number;
}

/**
 * Cables que faltan. Si la borna de la referencia ya está llena, se usa otra
 * del cuadro que esté unida a ella por cables y tenga sitio.
 */
export function planGuide(panel: Panel, wires: readonly Wire[], extras: readonly ExtraItem[]): GuidePlan {
  const reference = autoWire(panel, extras);
  const nets = buildNets(panel, wires, {}, "wires");
  const used = new Map<string, number>();
  for (const wire of wires) for (const id of [wire.a, wire.b]) used.set(id, (used.get(id) ?? 0) + 1);
  const free = (id: string) => (used.get(id) ?? 0) < terminalCapacity(panel, id);
  // Bornas de aparatos del cuadro y de la llegada: de ahí se puede sacar un puente
  const sources = Object.values(panel.terminals).filter((terminal) => terminal.device !== undefined || terminal.id.startsWith("S."));
  const stand = (id: string): string | null => {
    if (free(id)) return id;
    const role = panel.terminals[id]?.role;
    return sources.find((terminal) => terminal.role === role && free(terminal.id) && nets.same(terminal.id, id))?.id ?? null;
  };
  const out: Wire[] = [];
  let blocked = 0;
  for (const wire of reference) {
    if (!panel.terminals[wire.a] || !panel.terminals[wire.b] || nets.same(wire.a, wire.b)) continue;
    const a = stand(wire.a);
    const b = stand(wire.b);
    if (!a || !b || a === b) {
      blocked++;
      continue;
    }
    const color: WireColor = wire.color;
    out.push({ a, b, color });
    nets.union(a, b);
    used.set(a, (used.get(a) ?? 0) + 1);
    used.set(b, (used.get(b) ?? 0) + 1);
  }
  return { wires: out, blocked };
}

/** El siguiente cable que toca poner, o `null` si no falta ninguno. */
export function nextGuideWire(panel: Panel, wires: readonly Wire[], extras: readonly ExtraItem[]): Wire | null {
  return planGuide(panel, wires, extras).wires[0] ?? null;
}
