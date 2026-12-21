// Esquema unifilar que se dibuja solo a partir de los cables: cada aparato
// cuelga del que le da la fase, y las salidas quedan abajo.

import type { Panel } from "./modelo";
import { TREE_ROOT, type FeedTree } from "./red";

export const SINGLE_LINE = {
  /** Ancho de cada salida. */
  column: 66,
  /** Alto de cada nivel. */
  level: 100,
  margin: 40,
} as const;

export interface SingleLineLayout {
  /** Posición horizontal y nivel de cada aparato y salida (y de la llegada). */
  pos: Record<string, { x: number; depth: number }>;
  /** Nivel de las salidas (debajo del aparato más bajo). */
  outDepth: number;
  width: number;
  height: number;
  /** Altura de la parte de arriba de un nivel. */
  yOf: (depth: number) => number;
}

export function layoutSingleLine(panel: Panel, tree: FeedTree): SingleLineLayout | null {
  if ((tree.children[TREE_ROOT] ?? []).length === 0) return null;
  const { column, level, margin } = SINGLE_LINE;
  const pos: SingleLineLayout["pos"] = {};
  let next = margin;
  const place = (id: string, depth: number) => {
    const children = tree.children[id] ?? [];
    if (children.length === 0) {
      pos[id] = { x: next + column / 2, depth };
      next += column;
      return;
    }
    for (const child of children) place(child, depth + 1);
    const xs = children.map((child) => pos[child].x);
    pos[id] = { x: (Math.min(...xs) + Math.max(...xs)) / 2, depth };
  };
  place(TREE_ROOT, 0);
  const deviceIds = new Set(panel.devices.map((device) => device.id));
  let deepest = 0;
  for (const id in pos) if (deviceIds.has(id)) deepest = Math.max(deepest, pos[id].depth);
  const yOf = (depth: number) => 34 + (depth - 1) * level;
  const outDepth = deepest + 1;
  return { pos, outDepth, width: Math.max(next + margin + 60, 320), height: yOf(outDepth) + 250, yOf };
}
