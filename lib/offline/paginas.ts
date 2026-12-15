// Páginas que la app guarda en el móvil para poder usarlas sin cobertura.
// Se calculan a partir del catálogo: al publicar una calculadora nueva
// (available: true) entra sola en la lista, no hay que tocar nada aquí.
// Cuando se unan /planos o /documentos, añadirlas a EXTRA_OFFLINE_PAGES.

import { calculatorPath, calculators, categories } from "@/lib/calculadoras";

/** Página que se enseña si se abre sin cobertura algo que no está guardado. */
export const OFFLINE_FALLBACK_PATH = "/sin-conexion";

/** Páginas fijas de la web que también se guardan. */
const EXTRA_OFFLINE_PAGES = ["/", "/precios", "/instalar", OFFLINE_FALLBACK_PATH];

/** Lista final, sin repetidos y en orden estable. */
export function offlinePages(): string[] {
  const categoryPages = Object.values(categories).map((category) => category.path);
  const calculatorPages = calculators.filter((entry) => entry.available).map(calculatorPath);
  return [...new Set([...EXTRA_OFFLINE_PAGES, ...categoryPages, ...calculatorPages])];
}
