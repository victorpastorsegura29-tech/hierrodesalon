import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Pruebas en un navegador de verdad con una cuenta de mentira (base de datos
// de prueba en memoria). Necesitan la web en marcha:
//   npx next dev -p 3111
//   NAV_URL=http://localhost:3111 npx vitest run --config vitest.navegador.config.mts
export default defineConfig({
  test: {
    include: ["tests/navegador/**/*.nav.ts"],
    environment: "node",
    testTimeout: 240_000,
    hookTimeout: 240_000,
    fileParallelism: false,
  },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./", import.meta.url)),
    },
  },
});
