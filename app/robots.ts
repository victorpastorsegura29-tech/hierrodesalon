import type { MetadataRoute } from "next";
import { siteConfig } from "@/config/sitio";

// Se genera una sola vez al compilar: la web se publica como archivos estáticos.
export const dynamic = "force-static";

/**
 * robots.txt: todo se puede rastrear y se indica dónde está el sitemap.
 * Las páginas que no deben salir en Google (agenda, guardados, sin conexión)
 * llevan su propio noindex: si se bloquearan aquí, Google no llegaría a ver
 * ese noindex.
 * Ojo: Cloudflare añade delante sus «content signals» (robots.txt
 * gestionado), que no cambian estas reglas.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/" },
    sitemap: `${siteConfig.url}/sitemap.xml`,
  };
}
