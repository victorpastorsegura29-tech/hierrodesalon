// Cómo se llama cada cosa que se puede tocar en el cuadro en 3D. Son los mismos
// nombres que en el esquema, para que el lector de pantalla diga lo mismo en
// los dos.

import { DEVICES, WIRE_COLORS } from "@/lib/cuadro/aparatos";
import type { Panel } from "@/lib/cuadro/modelo";
import { isOn, type DeviceStates, type Wire } from "@/lib/cuadro/red";
import { isPowered, type Simulation } from "@/lib/cuadro/simular";
import type { Target } from "./tocar";

export interface TextInput {
  panel: Panel;
  wires: readonly Wire[];
  states: DeviceStates;
  sim: Simulation;
}

const PROTECTIVE_NAMES: Record<string, string> = { iga: "Interruptor general automático", id: "Interruptor diferencial", pia: "Interruptor automático (PIA)" };

/** Nombre de un botón del cuadro, como en el esquema. */
export function actionLabel(target: Exclude<Target, { kind: "wire" } | { kind: "door" }>, { panel, states, sim }: TextInput): string {
  const { id } = target;
  if (target.kind === "terminal") return panel.terminals[id]?.long ?? id;
  if (target.kind === "push") return `Pulsar ${panel.field.find((item) => item.id === id)?.name ?? id}`;
  if (target.kind === "outlet") {
    const circuit = panel.setup.circuits.find((item) => item.id === id);
    return circuit ? `${circuit.name}, ${circuit.use}: ver su recorrido` : id;
  }
  if (target.kind === "lamp") {
    const on = isPowered(sim, { L: `${id}.L`, N: `${id}.N` });
    return `${panel.field.find((item) => item.id === id)?.name ?? id}, punto de luz ${on ? "encendido" : "apagado"}: ver su recorrido`;
  }
  const device = panel.devices.find((item) => item.id === id);
  if (!device) return id;
  if (target.kind === "test") return `Botón de prueba de ${device.name}`;
  if (target.kind === "lever") return `${device.name}: ${isOn(device, states[id]) ? "subido, bajarlo" : "bajado, subirlo"}`;
  return `${device.name}: ${PROTECTIVE_NAMES[device.kind] ?? DEVICES[device.kind].name}. Ver sus cables`;
}

/** Lo que dice la ficha que sigue al ratón. */
export function hoverText(target: Target, input: TextInput): string {
  if (target.kind === "door") return "Abrir la puerta";
  if (target.kind === "wire") {
    const wire = input.wires[target.index];
    if (!wire) return "";
    const short = (id: string) => input.panel.terminals[id]?.short ?? id;
    return `${short(wire.a)} → ${short(wire.b)} (${WIRE_COLORS[wire.color].name})`;
  }
  const label = actionLabel(target, input);
  if (target.kind === "lever") return label.replace(", bajarlo", ", toca para bajarlo").replace(", subirlo", ", toca para subirlo");
  return label;
}
