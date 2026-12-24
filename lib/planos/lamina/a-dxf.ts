// El plano medido, de vuelta al CAD: los muros, los mecanismos con los bloques
// de la biblioteca y cada circuito en su capa y de su color. Vale también para
// un plano que llegó en PDF, que así sale en DXF. Si el plano se dibujó aquí,
// los muros y los huecos son los del dibujo.

import type { PlanAnalysis, PlanCircuit } from "../analizar";
import type { LibraryBlock } from "../bloques";
import { circuitColor } from "../colores-circuito";
import { drawingToCad, DXF_LAYERS } from "../dibujo/a-dxf";
import type { PlanDrawing } from "../dibujo/modelo";
import type { Point2 } from "../dxf";
import { dxfBytes, writeDxf, type DrawItem, type Drawing } from "../escribir-dxf";
import { formatCompact, formatNumber } from "@/lib/formato";
import { placeOf, sentenceName } from "./de-medicion";

// ---------------------------------------------------------------------------
// Colores de AutoCAD
// ---------------------------------------------------------------------------

/** Brillo de cada pareja de colores de la tabla de AutoCAD (del 10 al 249 van de diez en diez, por tonos). */
const ACI_LEVELS = [255, 165, 127, 76, 38];

function aciRgb(index: number): [number, number, number] {
  const hue = (Math.floor(index / 10) - 1) * 15;
  const level = ACI_LEVELS[Math.floor((index % 10) / 2)];
  const pale = index % 2 === 1;
  const channel = (offset: number): number => {
    const turned = (((hue + offset) % 360) + 360) % 360;
    const pure = turned < 60 ? turned / 60 : turned < 180 ? 1 : turned < 240 ? (240 - turned) / 60 : 0;
    return level * (pale ? 0.5 + pure / 2 : pure);
  };
  return [channel(120), channel(0), channel(-120)];
}

/** Color de AutoCAD más parecido a uno «#rrggbb». */
export function aciOf(hex: string): number {
  const value = Number.parseInt(hex.slice(1), 16);
  const [r, g, b] = [(value >> 16) & 255, (value >> 8) & 255, value & 255];
  let best = { index: 7, gap: Infinity };
  for (let index = 10; index < 250; index++) {
    const [ar, ag, ab] = aciRgb(index);
    const gap = (ar - r) ** 2 + (ag - g) ** 2 + (ab - b) ** 2;
    if (gap < best.gap) best = { index, gap };
  }
  return best.index;
}

// ---------------------------------------------------------------------------
// Dibujo
// ---------------------------------------------------------------------------

/** Lo más largo que admite R12 en el nombre de una capa. */
const MAX_LAYER_NAME = 31;

/** Capa de un circuito: «C7 (2)» → «CIRCUITO_C7_2», sin signos que un CAD no admita en el nombre. */
export function circuitLayer(id: string): string {
  const prefix = "CIRCUITO_";
  const name = id
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  // Si no cabe se corta por delante: lo que distingue un circuito va al final.
  return prefix + name.slice(-(MAX_LAYER_NAME - prefix.length)).replace(/^_+/, "");
}

export interface MeasuredFloor {
  analysis: PlanAnalysis;
  /** Nombre de la planta, si hay varias. */
  name?: string;
}

const LAYER_COLORS: Record<string, number> = { [DXF_LAYERS.walls]: 7, [DXF_LAYERS.doors]: 8, [DXF_LAYERS.windows]: 8, [DXF_LAYERS.texts]: 7, [DXF_LAYERS.electrical]: 7, [DXF_LAYERS.telecom]: 5 };
/** Lo que se separan dos plantas puestas una al lado de otra, y la leyenda del plano, en metros. */
const APART_M = 2;
const TEXT_M = 0.15;
const LEGEND_STEP_M = 0.3;

const describe = (circuit: PlanCircuit): string =>
  `${circuit.id}  ${circuit.name}  -  ${circuit.breakerA} A, ${formatCompact(circuit.sectionMm2)} mm², tubo ${circuit.conduitMm} mm, ${formatNumber(circuit.whole?.conduitOrderM ?? circuit.conduitOrderM, 0)} m`;

/** El plano medido como dibujo de CAD, en metros. Varias plantas van una al lado de otra. */
export function measuredCad(floors: ReadonlyArray<MeasuredFloor>, drawing: PlanDrawing | null = null): Drawing {
  const items: DrawItem[] = [];
  const blocks = new Map<string, LibraryBlock>();
  const colors = new Map<string, number>();
  let left = 0;
  floors.forEach(({ analysis, name }, index) => {
    const { angleDeg, pivot } = analysis.alignment;
    const angle = (angleDeg * Math.PI) / 180;
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    /** De vuelta a la postura en la que estaba el plano. */
    const posed = (p: Point2): Point2 => ({ x: pivot.x + (p.x - pivot.x) * cos - (p.y - pivot.y) * sin, y: pivot.y + (p.x - pivot.x) * sin + (p.y - pivot.y) * cos });
    const base = floors.length === 1 && drawing ? drawingToCad(drawing, false) : null;
    const lines = [...analysis.geometry.walls, ...analysis.geometry.openings];
    const xs = lines.flatMap((line) => [posed(line.a).x, posed(line.b).x]);
    const [minX, maxX] = xs.length > 0 ? [xs.reduce((a, b) => Math.min(a, b)), xs.reduce((a, b) => Math.max(a, b))] : [0, 0];
    // La primera se queda donde estaba, para poder ponerla encima del plano de partida.
    const shift = index === 0 ? 0 : left - minX;
    left = maxX + shift + APART_M;
    const put = (p: Point2): Point2 => {
      const at = posed(p);
      return { x: at.x + shift, y: at.y };
    };
    const line = (layer: string, a: Point2, b: Point2) => items.push({ type: "line", layer, a: put(a), b: put(b) });

    if (base) items.push(...base.items.filter((item) => item.type !== "insert"));
    else {
      for (const wall of analysis.geometry.walls) line(DXF_LAYERS.walls, wall.a, wall.b);
      for (const opening of [...analysis.geometry.openings, ...analysis.geometry.doorLeaves]) line(DXF_LAYERS.doors, opening.a, opening.b);
      for (const room of analysis.rooms) items.push({ type: "text", layer: DXF_LAYERS.texts, position: put(room.center), height: TEXT_M, text: sentenceName(room.name), centered: true });
    }

    // ----- Mecanismos -----
    for (const point of analysis.points) {
      const placed = placeOf(analysis, point);
      if (!placed) continue;
      const { block, at, facing } = placed;
      blocks.set(block.name, block);
      items.push({
        type: "insert",
        layer: "telecom" in block.meaning ? DXF_LAYERS.telecom : DXF_LAYERS.electrical,
        name: block.name,
        position: put(at),
        // El eje Y del bloque mira hacia dentro de la estancia.
        rotationDeg: facing ? (Math.atan2(facing.y, facing.x) * 180) / Math.PI - 90 + angleDeg : 0,
        ...(point.circuitId !== null ? { attributes: { CIRCUITO: point.circuitId.replace(/^.* · /, "") } } : {}),
      });
    }

    // ----- Circuitos -----
    const legend = left;
    const ys = lines.flatMap((item) => [posed(item.a).y, posed(item.b).y]);
    const top = ys.length > 0 ? ys.reduce((a, b) => Math.max(a, b)) : 0;
    analysis.circuits.forEach((circuit, order) => {
      const layer = circuitLayer(circuit.id);
      colors.set(layer, aciOf(circuitColor(circuit.code)));
      for (const segment of circuit.segments) line(layer, segment.a, segment.b);
      items.push({ type: "text", layer, position: { x: legend, y: top - TEXT_M - order * LEGEND_STEP_M }, height: TEXT_M, text: describe(circuit) });
    });
    if (floors.length > 1 && name) items.push({ type: "text", layer: DXF_LAYERS.texts, position: { x: minX + shift, y: top + 0.6 }, height: TEXT_M * 2, text: name });
    // Sitio de la leyenda, para que la planta siguiente no la pise.
    if (analysis.circuits.length > 0) left += Math.max(...analysis.circuits.map((circuit) => describe(circuit).length)) * TEXT_M * 0.9 + APART_M;
  });
  return {
    insUnits: 6,
    layers: [...Object.values(DXF_LAYERS).map((name) => ({ name, color: LAYER_COLORS[name] })), ...[...colors].map(([name, color]) => ({ name, color }))],
    blocks: [...blocks.values()].map((block) => ({ name: block.name, base: { x: 0, y: 0 }, items: block.items })),
    items,
  };
}

/** Archivo para abrir en un CAD: R12, que lo leen todos. */
export const measuredDxfFile = (floors: ReadonlyArray<MeasuredFloor>, drawing: PlanDrawing | null = null): Uint8Array<ArrayBuffer> => dxfBytes(writeDxf(measuredCad(floors, drawing), "\r\n", { r12: true }));
