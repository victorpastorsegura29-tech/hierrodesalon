// Calidad con la que se dibujan los modelos en 3D (el visor de /planos y el
// cuadro de /cuadro), decidida una vez según el equipo.

export interface RenderQuality {
  /** Resolución máxima (píxeles del lienzo por píxel CSS). */
  maxPixelRatio: number;
  /** Suavizado de bordes (MSAA): solo cuando la resolución es baja y hace falta. */
  antialias: boolean;
  /** Nombre para las pruebas (`data-quality` en el visor). */
  name: "normal" | "movil" | "ligera";
}

/**
 * Elige la calidad según el equipo:
 * - Ordenador (ratón o panel táctil): resolución hasta 2 y MSAA.
 * - Móvil o tableta: sin MSAA a partir de resolución 1,5 (los dientes casi no se
 *   ven y es lo que más le cuesta a su tarjeta gráfica).
 * - Móvil o tableta con pocos núcleos o poca memoria: además, resolución como
 *   mucho 1,5.
 */
export function chooseRenderQuality(): RenderQuality {
  // Para probar en un equipo concreto: localStorage «instalacalc-visor-calidad» = normal, movil o ligera.
  let forced: string | null = null;
  try {
    forced = window.localStorage.getItem("instalacalc-visor-calidad");
  } catch {
    forced = null;
  }
  if (forced === "ligera") return { maxPixelRatio: 1.5, antialias: window.devicePixelRatio < 1.5, name: "ligera" };
  if (forced === "movil") return { maxPixelRatio: 2, antialias: window.devicePixelRatio < 1.5, name: "movil" };
  if (forced === "normal") return { maxPixelRatio: 2, antialias: true, name: "normal" };
  const touchOnly = window.matchMedia("(pointer: coarse)").matches && !window.matchMedia("(any-pointer: fine)").matches;
  if (!touchOnly) return { maxPixelRatio: 2, antialias: true, name: "normal" };
  const cores = navigator.hardwareConcurrency || 8;
  const memoryGb = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
  const weak = cores <= 4 || memoryGb <= 4;
  const maxPixelRatio = weak ? 1.5 : 2;
  const pixelRatio = Math.min(window.devicePixelRatio, maxPixelRatio);
  return { maxPixelRatio, antialias: pixelRatio < 1.5, name: weak ? "ligera" : "movil" };
}
