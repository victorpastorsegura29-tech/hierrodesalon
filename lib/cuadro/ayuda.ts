// La línea de debajo del dibujo del cuadro, en el esquema y en 3D: qué está
// pasando y qué botón toca ahora.

import { WIRE_COLORS } from "./aparatos";
import type { EditorMessage } from "./editor";
import type { Panel } from "./modelo";
import type { Wire } from "./red";
import type { Simulation } from "./simular";

export interface HelpInput {
  panel: Panel;
  wires: readonly Wire[];
  sim: Simulation;
  selected: string | null;
  selectedWire: number;
  /** Hay un recorrido resaltado. */
  focused: boolean;
  /** Cable que propone la guía y los que quedan contando ese. */
  guide: Wire | null;
  left: number;
  missing: number;
  message: EditorMessage | null;
  /** Está cerrado con la puerta: solo se puede abrir. */
  closed?: boolean;
}

export interface HelpLine {
  text: string;
  tone: "plain" | "ok" | "err";
  /** El botón que toca ahora: pedir el siguiente cable, poner el propuesto o quitar el elegido. */
  action: "next" | "place" | "remove" | null;
}

/** Qué se dice en cada momento. En el móvil el cuadro llena la pantalla y los avisos de arriba no se ven. */
export function helpLine({ panel, wires, sim, selected, selectedWire, focused, guide, left, missing, message, closed }: HelpInput): HelpLine {
  const long = (id: string) => panel.terminals[id]?.long ?? id;
  const chosen = wires[selectedWire];
  if (chosen) return { text: `Cable ${WIRE_COLORS[chosen.color].name}: de «${long(chosen.a)}» a «${long(chosen.b)}».`, tone: "plain", action: "remove" };
  if (sim.fatal?.fault === "LPE") return { text: "Fase unida a tierra antes de cualquier protección. Quita el cable que parpadea.", tone: "err", action: null };
  if (sim.fatal) return { text: "Cortocircuito antes de cualquier protección. Quita el cable que parpadea.", tone: "err", action: null };
  if (selected) return { text: `Has cogido «${long(selected)}». Toca ahora la otra borna del cable.`, tone: "plain", action: null };
  if (message?.tone === "err") return { text: message.text, tone: "err", action: null };
  if (guide) {
    // Al lado va el botón: cuanto más corto, mejor se lee en el móvil
    const brief = (id: string) => long(id).replace(", borna ", ", ");
    return { text: `De «${brief(guide.a)}» a «${brief(guide.b)}», ${WIRE_COLORS[guide.color].name}. ${left > 1 ? `${left === 2 ? "Queda" : "Quedan"} ${left - 1} más.` : "Es el último."}`, tone: "plain", action: "place" };
  }
  const next = missing > 0 ? "next" : null;
  if (message) return { text: message.text, tone: message.tone === "ok" ? "ok" : "plain", action: next };
  if (focused) return { text: "Recorrido resaltado. Toca el fondo para ver todos los cables.", tone: "plain", action: null };
  if (closed) return { text: "Toca la puerta para abrirla.", tone: "plain", action: null };
  if (missing > 0) return { text: "Toca una borna y luego otra para poner un cable.", tone: "plain", action: next };
  return { text: "Toca una palanca, la T de un diferencial o un circuito para ver su recorrido.", tone: "plain", action: null };
}
