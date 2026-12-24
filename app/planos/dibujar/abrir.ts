// Un plano dibujado aquí, listo para medirlo como cualquier otro DXF.

import { sha256Hex } from "@/lib/cuentas/limites";
import { drawingToDxf } from "@/lib/planos/dibujo/a-dxf";
import type { PlanDrawing } from "@/lib/planos/dibujo/modelo";
import { loadDrawing } from "./usar-dibujos";

/** Lo que va detrás de la almohadilla para abrir un dibujo en la página de los planos. */
export const DRAWING_HASH = /^#dibujo-(.+)$/;

export interface DrawnPlanFile {
  drawing: PlanDrawing;
  text: string;
  /**
   * Huella del plano: la del dibujo, no la de su contenido. Un dibujo que se
   * retoca sigue siendo el mismo plano, con sus correcciones, y no gasta otro.
   */
  print: string;
}

export async function measurableDrawing(drawing: PlanDrawing): Promise<DrawnPlanFile> {
  return { drawing, text: drawingToDxf(drawing), print: await sha256Hex(`dibujo:${drawing.id}`) };
}

/** El dibujo guardado en este dispositivo con ese identificador, o `null` si no está. */
export const storedDrawing = (id: string): PlanDrawing | null => loadDrawing(id);
