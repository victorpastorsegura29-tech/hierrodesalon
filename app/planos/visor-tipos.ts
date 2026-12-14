// Tipos que comparten la página de la medición y sus dos vistas (3D y planta).

import type { Point3 } from "@/lib/planos/escena";

/**
 * Lo que hay elegido en el modelo: un circuito (y, si se tocó su tubo, en qué
 * punto) o un mecanismo.
 */
export type ModelSelection = { kind: "circuit"; id: string; at: Point3 | null } | { kind: "point"; id: number };

/** Cómo se mira el modelo 3D: desde fuera, como una maqueta, o caminando por dentro. */
export type ViewMode = "orbit" | "walk";

/** Órdenes que la página puede dar a la vista que esté puesta. */
export interface ViewerApi {
  /** Acerca (más de 1) o aleja (menos de 1). */
  zoomBy: (factor: number) => void;
  /** Vuelve al encuadre inicial. */
  reset: () => void;
  /** Lleva la vista junto a lo elegido. */
  closeUp: (selection: ModelSelection) => void;
}
