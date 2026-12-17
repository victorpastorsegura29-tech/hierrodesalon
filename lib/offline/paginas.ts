// Páginas que la app guarda en el móvil para poder usarlas sin cobertura.
// Se calculan a partir del catálogo: al publicar una calculadora nueva
// (available: true) entra sola en la lista, no hay que tocar nada aquí.
// Las herramientas que no son calculadoras del catálogo (/planos, /documentos,
// /proyectos, /presupuesto, /agenda) van a mano en EXTRA_OFFLINE_PAGES. Las piezas que
// cargan al usarlas (lector de PDF, visor 3D) las encuentra solo el service
// worker; los archivos de /public que no salen en el HTML van en offlineAssets.

import { calculatorPath, calculators, categories } from "@/lib/calculadoras";
import { homeImagePaths } from "@/components/inicio/home-images";
import { MTD_VALENCIA_FILES, MTD_VALENCIA_SOURCE } from "@/lib/documentos/modelos/valencia/origen";

/** Página que se enseña si se abre sin cobertura algo que no está guardado. */
export const OFFLINE_FALLBACK_PATH = "/sin-conexion";

/** Páginas fijas de la web que también se guardan. */
const EXTRA_OFFLINE_PAGES = [
  "/",
  "/precios",
  "/instalar",
  "/quienes-somos",
  "/privacidad",
  "/aviso-legal",
  "/condiciones",
  "/calculadoras",
  "/en-la-obra",
  "/preguntas-frecuentes",
  "/planos",
  "/planos/bloques",
  "/documentos",
  "/proyectos",
  "/presupuesto",
  "/agenda",
  "/guardados",
  "/acta-pruebas",
  "/partes",
  OFFLINE_FALLBACK_PATH,
];

/** Lista final, sin repetidos y en orden estable. */
export function offlinePages(): string[] {
  const categoryPages = Object.values(categories).map((category) => category.path);
  const calculatorPages = calculators.filter((entry) => entry.available).map(calculatorPath);
  return [...new Set([...EXTRA_OFFLINE_PAGES, ...categoryPages, ...calculatorPages])];
}

/** Archivos fijos que no salen en el HTML y hacen falta sin cobertura. */
export function offlineAssets(): string[] {
  const pages = Array.from({ length: MTD_VALENCIA_SOURCE.pages }, (_, index) => MTD_VALENCIA_FILES.image(index + 1));
  // Iconos de la app (los del manifest): el navegador solo los pide al
  // instalarla, así que se guardan de antemano.
  const icons = ["/iconos/icon-192.png", "/iconos/icon-512.png", "/iconos/icon-maskable-512.png"];
  // Capturas de la portada: van en <img>, que el service worker no busca en el HTML.
  return [MTD_VALENCIA_FILES.pdf, ...pages, ...icons, ...homeImagePaths];
}
