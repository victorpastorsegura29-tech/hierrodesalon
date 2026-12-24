// Cómo se llama cada cosa que se puede tocar en el cuadro en 3D. Son los mismos
// nombres que en el esquema, para que el lector de pantalla diga lo mismo en
// los dos.

import { WIRE_COLORS } from "@/lib/cuadro/aparatos";
import type { Panel } from "@/lib/cuadro/modelo";
import { isOn, type DeviceStates, type Wire } from "@/lib/cuadro/red";
import { deviceKindName, deviceLines } from "@/lib/cuadro/rotulo";
import { isPowered, timerLeft, type Simulation } from "@/lib/cuadro/simular";
import type { Target } from "./tocar";

export interface TextInput {
  panel: Panel;
  wires: readonly Wire[];
  states: DeviceStates;
  sim: Simulation;
  now: number;
}

/** Nombre de un botón del cuadro, como en el esquema. */
export function actionLabel(target: Exclude<Target, { kind: "wire" } | { kind: "door" }>, { panel, states, sim, now }: TextInput): string {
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
  return `${deviceLines(device, device.kind === "mint" ? timerLeft(states, id, now) : null).join(" ")}: ${deviceKindName(device)}. Ver sus cables`;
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

/** Lo que el subtítulo de la imagen añade al nombre del cuadro, que ya va de título. */
export function captionUnder(name: string, caption: string): string {
  if (!name || !caption.startsWith(name)) return caption;
  const rest = caption.slice(name.length);
  // «Vivienda de 85 m²» no es el principio de «Vivienda de 850 m²»
  if (rest && !/^[\s·,]/.test(rest)) return caption;
  const added = rest.replace(/^[\s·,]+/, "");
  return added.charAt(0).toUpperCase() + added.slice(1);
}
