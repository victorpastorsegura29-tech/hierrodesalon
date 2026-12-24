import { formatNumber } from "@/lib/formato";
import { roomArea } from "@/lib/planos/dibujo/estancias";
import { ROOM_KINDS, type PlanDrawing } from "@/lib/planos/dibujo/modelo";

/** Superficie útil, sin contar terrazas ni patios, en m². */
export const usefulArea = (drawing: PlanDrawing): number => drawing.rooms.filter((room) => !ROOM_KINDS[room.kind].open).reduce((sum, room) => sum + roomArea(room), 0);

/** «6 estancias, 78,4 m²». */
export function summaryOf(drawing: PlanDrawing): string {
  const count = drawing.rooms.length;
  if (count === 0) return "En blanco";
  return `${count === 1 ? "1 estancia" : `${count} estancias`}, ${formatNumber(usefulArea(drawing), 1)} m²`;
}
