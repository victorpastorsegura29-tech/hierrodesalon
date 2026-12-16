import type { MetadataRoute } from "next";
import { siteConfig } from "@/config/sitio";

// Se genera una sola vez al compilar: la web se publica como archivos estáticos.
export const dynamic = "force-static";

// Ficha de la app: es lo que lee el móvil para ofrecer "Instalar" o
// "Añadir a pantalla de inicio" y para abrirla a pantalla completa.
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: siteConfig.name,
    short_name: siteConfig.name,
    description: siteConfig.description,
    lang: "es",
    dir: "ltr",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#f4f5f0",
    theme_color: "#0e1110",
    categories: ["utilities", "productivity", "business"],
    icons: [
      { src: "/iconos/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/iconos/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/iconos/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    // Accesos directos al mantener pulsado el icono (Android y escritorio).
    shortcuts: [
      { name: "Caída de tensión", url: "/electricidad/caida-de-tension" },
      { name: "Previsión de cargas", url: "/electricidad/prevision-de-cargas" },
      { name: "Circuitos de vivienda", url: "/electricidad/circuitos-vivienda" },
      { name: "Niveles de señal", url: "/ict/niveles-de-senal" },
    ].map((shortcut) => ({
      ...shortcut,
      icons: [{ src: "/iconos/icon-192.png", sizes: "192x192", type: "image/png" }],
    })),
  };
}
