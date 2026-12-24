// Sección con la que se dibuja cada cable, en el esquema y en el 3D: los de un
// circuito, con la suya; los puentes y la llegada, según lo que tienen delante.

import type { WireEnds } from "./encaminado";
import type { Panel } from "./modelo";

/**
 * Sección con la que se dibujan los puentes y la llegada, según el calibre de
 * lo que tienen delante. Solo sirve para el grueso del dibujo: la sección de
 * verdad de esos cables la da su cálculo.
 */
const DRAWN_BY_RATING: ReadonlyArray<readonly [ratingA: number, sectionMm2: number]> = [
  [10, 1.5],
  [16, 2.5],
  [20, 4],
  [32, 6],
  [50, 10],
  [Infinity, 16],
];

const byRating = (ratingA: number) => (DRAWN_BY_RATING.find(([rating]) => rating >= ratingA) ?? DRAWN_BY_RATING[DRAWN_BY_RATING.length - 1])[1];

/** Sección de un cable si es de un circuito (la que lleva el circuito); `null` en puentes, llegada y mando. */
export function circuitSection(panel: Panel, wire: WireEnds): number | null {
  for (const id of [wire.a, wire.b]) {
    const outlet = panel.terminals[id]?.outlet ?? (id.startsWith("TB.") ? id.slice(3) : undefined);
    const circuit = panel.setup.circuits.find((item) => item.id === outlet);
    if (circuit) return circuit.sectionMm2;
  }
  return null;
}

/** Sección con la que se dibuja un cable, en mm². */
export function drawnSection(panel: Panel, wire: WireEnds): number {
  const own = circuitSection(panel, wire);
  if (own !== null) return own;
  const sections = [wire.a, wire.b].flatMap((id) => {
    const terminal = panel.terminals[id];
    if (!terminal) return [];
    if (terminal.field || id.startsWith("TB.X")) return [1.5];
    const device = panel.devices.find((item) => item.id === terminal.device);
    if (!device) return [byRating(panel.setup.mainBreakerA)];
    if (device.kind === "pia") return terminal.side === "top" ? [] : [byRating(device.ratingA)];
    return [device.kind === "iga" || device.kind === "id" ? byRating(device.ratingA) : 1.5];
  });
  return sections.length ? Math.min(...sections) : byRating(panel.setup.rcdRatingA);
}
