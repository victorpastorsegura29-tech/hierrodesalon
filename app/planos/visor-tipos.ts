// Tipos que comparten la página de la medición y sus dos vistas (3D y planta).

import type { Point3 } from "@/lib/planos/escena";

/**
 * Lo que hay elegido en el modelo: un circuito (y, si se tocó su tubo, en qué
 * punto) o un mecanismo. En un edificio, `floorKey` dice en qué planta (los
 * números de los mecanismos se repiten de una planta a otra).
 */
export type ModelSelection = { kind: "circuit"; id: string; at: Point3 | null; floorKey?: string } | { kind: "point"; id: number; floorKey?: string };

/** Qué instalación se enseña: la eléctrica o la de telecomunicaciones. */
export type BuildingModelKind = "electric" | "telecom";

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
