import type { NextConfig } from "next";

// Sello de esta compilación: hace que el móvil note que hay versión nueva
// de la app y renueve las páginas guardadas para usar sin cobertura.
const buildStamp = new Date().toISOString().replace(/[-:.TZ]/g, "").slice(0, 14);

const nextConfig: NextConfig = {
  env: { BUILD_STAMP: buildStamp },
  async headers() {
    return [
      {
        // El service worker nunca se guarda en cachés intermedias.
        source: "/sw.js",
        headers: [{ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }],
      },
    ];
  },
  cacheComponents: true,
  partialPrefetching: true,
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
