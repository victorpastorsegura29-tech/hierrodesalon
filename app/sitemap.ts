import type { MetadataRoute } from "next";
import { siteConfig } from "@/config/sitio";
import { GUIDES_PATH, guidePath, guides } from "@/content/guias/guias";
import { calculatorPath, calculators, categories } from "@/lib/calculadoras";

// Se genera una sola vez al compilar: la web se publica como archivos estáticos.
export const dynamic = "force-static";

/**
 * Páginas fijas que se ofrecen a los buscadores. Quedan fuera las que llevan
 * noindex: /agenda, /guardados y /copia (guardan datos en el navegador de cada uno),
 * /cuenta y /proyectos (son de cada usuario), /verificar (cada comprobación es de un informe) y /sin-conexion. Al crear una página nueva que deba salir en Google, se
 * añade aquí (las calculadoras y las guías entran solas).
 */
const STATIC_PAGES = [
  "/",
  "/calculadoras",
  "/planos",
  "/planos/dibujar",
  "/planos/bloques",
  "/documentos",
  "/presupuesto",
  "/cuadro",
  "/en-la-obra",
  "/acta-pruebas",
  "/partes",
  "/precios",
  "/preguntas-frecuentes",
  "/quienes-somos",
  "/contacto",
  "/novedades",
  "/privacidad",
  "/aviso-legal",
  "/condiciones",
  "/desistir",
  "/instalar",
  GUIDES_PATH,
];

export default function sitemap(): MetadataRoute.Sitemap {
  const absolute = (path: string) => (path === "/" ? siteConfig.url : `${siteConfig.url}${path}`);

  const categoryPages = Object.values(categories).map((category) => category.path);
  // Las calculadoras que aún dicen «Próximamente» no se ofrecen.
  const calculatorPages = calculators.filter((entry) => entry.available).map(calculatorPath);

  const pages: MetadataRoute.Sitemap = [...new Set([...STATIC_PAGES, ...categoryPages, ...calculatorPages])].map((path) => ({
    url: absolute(path),
  }));

  const guidePages: MetadataRoute.Sitemap = guides.map((guide) => ({
    url: absolute(guidePath(guide)),
    lastModified: guide.updated,
  }));

  return [...pages, ...guidePages];
}
