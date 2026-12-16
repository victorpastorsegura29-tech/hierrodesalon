import type { NextConfig } from "next";

// Sello de esta compilación: hace que el móvil note que hay versión nueva
// de la app y renueve las páginas guardadas para usar sin cobertura.
const buildStamp = new Date().toISOString().replace(/[-:.TZ]/g, "").slice(0, 14);

const nextConfig: NextConfig = {
  // La web se publica como archivos estáticos en Cloudflare Pages (carpeta
  // "out"). Las cabeceras de /sw.js van en public/_headers, que lee Cloudflare.
  output: "export",
  env: { BUILD_STAMP: buildStamp },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
