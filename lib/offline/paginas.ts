// Páginas que la app guarda en el móvil para poder usarlas sin cobertura.
// Se calculan a partir del catálogo: al publicar una calculadora nueva
// (available: true) entra sola en la lista, no hay que tocar nada aquí.
// Las herramientas que no son calculadoras del catálogo (/planos, /documentos,
// /proyectos, /presupuesto, /agenda) van a mano en EXTRA_OFFLINE_PAGES. Las piezas que
// cargan al usarlas (lector de PDF, visor 3D) las encuentra solo el service
// worker; los archivos de /public que no salen en el HTML van en offlineAssets.
// Los impresos oficiales (offlineForms) no se guardan al entrar: pesan unos
// 9 MB entre todas las comunidades. Se guardan los de la comunidad de cada uno
// al abrir Memorias, y todos si se pide en /instalar.

import { calculatorPath, calculators, categories } from "@/lib/calculadoras";
import { homeImagePaths } from "@/components/inicio/home-images";
import { previewPaths } from "@/lib/planos/portada";
import { MTD_VALENCIA_FILES, MTD_VALENCIA_SOURCE } from "@/lib/documentos/modelos/valencia/origen";
import { MTD_MADRID_FILES, MTD_MADRID_SOURCE } from "@/lib/documentos/modelos/madrid/origen";
import { MTD_ANDALUCIA_FILES, MTD_ANDALUCIA_SOURCE } from "@/lib/documentos/modelos/andalucia/origen";
import { MTD_ARAGON_FILES, MTD_ARAGON_SOURCE } from "@/lib/documentos/modelos/aragon/origen";
import { MTD_GALICIA_FILES, MTD_GALICIA_SOURCE } from "@/lib/documentos/modelos/galicia/origen";
import { MTD_CANARIAS_FILES, MTD_CANARIAS_SOURCE } from "@/lib/documentos/modelos/canarias/origen";
import { MTD_ASTURIAS_FILES, MTD_ASTURIAS_SOURCE } from "@/lib/documentos/modelos/asturias/origen";
import { CERT_CANTABRIA_FILES, CERT_CANTABRIA_SOURCE, MTD_CANTABRIA_FILES, MTD_CANTABRIA_SOURCE } from "@/lib/documentos/modelos/cantabria/origen";
import { CERT_CLM_FILES, CERT_CLM_SOURCE, MTD_CLM_FILES, MTD_CLM_SOURCE } from "@/lib/documentos/modelos/castilla-la-mancha/origen";
import { CERT_EUSKADI_FILES, CERT_EUSKADI_SOURCE, MTD_EUSKADI_FILES, MTD_EUSKADI_SOURCE } from "@/lib/documentos/modelos/euskadi/origen";
import { CERT_MURCIA_FILES, CERT_MURCIA_SOURCE, MTD_MURCIA_FILES, MTD_MURCIA_SOURCE } from "@/lib/documentos/modelos/murcia/origen";
import { CERT_LA_RIOJA_FILES, CERT_LA_RIOJA_SOURCE, MTD_LA_RIOJA_FILES, MTD_LA_RIOJA_SOURCE } from "@/lib/documentos/modelos/la-rioja/origen";
import { CERT_NAVARRA_FILES, CERT_NAVARRA_SOURCE, MTD_NAVARRA_FILES, MTD_NAVARRA_SOURCE } from "@/lib/documentos/modelos/navarra/origen";
import { MTD_BALEARES_FILES, MTD_BALEARES_SOURCE } from "@/lib/documentos/modelos/baleares/origen";
import { ELEC2_FILES, ELEC3_FILES, MTD_CATALUNA_SOURCE } from "@/lib/documentos/modelos/cataluna/origen";

/** Página que se enseña si se abre sin cobertura algo que no está guardado. */
export const OFFLINE_FALLBACK_PATH = "/sin-conexion";

/** Páginas fijas de la web que también se guardan. */
const EXTRA_OFFLINE_PAGES = [
  "/",
  "/precios",
  "/instalar",
  "/quienes-somos",
  "/contacto",
  "/novedades",
  "/privacidad",
  "/aviso-legal",
  "/condiciones",
  "/desistir",
  "/calculadoras",
  "/en-la-obra",
  "/preguntas-frecuentes",
  "/planos",
  "/planos/dibujar",
  "/planos/bloques",
  "/documentos",
  "/proyectos",
  "/presupuesto",
  "/presupuesto/catalogo",
  "/agenda",
  "/obras",
  "/guardados",
  "/copia",
  "/acta-pruebas",
  "/partes",
  "/cuadro",
  OFFLINE_FALLBACK_PATH,
];

/** Lista final, sin repetidos y en orden estable. */
export function offlinePages(): string[] {
  const categoryPages = Object.values(categories).map((category) => category.path);
  const calculatorPages = calculators.filter((entry) => entry.available).map(calculatorPath);
  return [...new Set([...EXTRA_OFFLINE_PAGES, ...categoryPages, ...calculatorPages])];
}

/**
 * Impresos oficiales de las comunidades: el PDF de fondo y una imagen por
 * página de cada uno. No se guardan al instalarse (ver arriba).
 */
export function offlineForms(): string[] {
  const forms = [MTD_VALENCIA_FILES, MTD_ANDALUCIA_FILES, MTD_MADRID_FILES, MTD_BALEARES_FILES, MTD_ARAGON_FILES, MTD_GALICIA_FILES, MTD_CANARIAS_FILES, MTD_EUSKADI_FILES, MTD_CLM_FILES, MTD_ASTURIAS_FILES, MTD_NAVARRA_FILES, MTD_CANTABRIA_FILES, MTD_MURCIA_FILES, MTD_LA_RIOJA_FILES, ELEC3_FILES, ELEC2_FILES, CERT_EUSKADI_FILES, CERT_CLM_FILES, CERT_CANTABRIA_FILES, CERT_NAVARRA_FILES, CERT_MURCIA_FILES, CERT_LA_RIOJA_FILES];
  const formPages = [MTD_VALENCIA_SOURCE.pages, MTD_ANDALUCIA_SOURCE.pages, MTD_MADRID_SOURCE.pages, MTD_BALEARES_SOURCE.pages, MTD_ARAGON_SOURCE.pages, MTD_GALICIA_SOURCE.pages, MTD_CANARIAS_SOURCE.pages, MTD_EUSKADI_SOURCE.pages, MTD_CLM_SOURCE.pages, MTD_ASTURIAS_SOURCE.pages, MTD_NAVARRA_SOURCE.pages, MTD_CANTABRIA_SOURCE.pages, MTD_MURCIA_SOURCE.pages, MTD_LA_RIOJA_SOURCE.pages, MTD_CATALUNA_SOURCE.elec3.pages, MTD_CATALUNA_SOURCE.elec2.pages, CERT_EUSKADI_SOURCE.pages, CERT_CLM_SOURCE.pages, CERT_CANTABRIA_SOURCE.pages, CERT_NAVARRA_SOURCE.pages, CERT_MURCIA_SOURCE.pages, CERT_LA_RIOJA_SOURCE.pages];
  return forms.flatMap((files, form) => [files.pdf, ...Array.from({ length: formPages[form] }, (_, index) => files.image(index + 1))]);
}

/** Archivos fijos que no salen en el HTML y hacen falta sin cobertura (sin los impresos). */
export function offlineAssets(): string[] {
  // Iconos de la app (los del manifest): el navegador solo los pide al
  // instalarla, así que se guardan de antemano.
  const icons = ["/iconos/icon-192.png", "/iconos/icon-512.png", "/iconos/icon-maskable-512.png"];
  // Capturas de la portada (van en <img>, que el service worker no busca en el HTML)
  // y los dos ejemplos 3D precalculados, que el visor de portada pide por fetch.
  return [...icons, ...homeImagePaths, ...Object.values(previewPaths)];
}
