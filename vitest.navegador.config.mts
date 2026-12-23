import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Pruebas en un navegador de verdad con una cuenta de mentira (base de datos
// de prueba en memoria). Necesitan la web en marcha:
//   npx next dev -p 3111
//   NAV_URL=http://localhost:3111 npx vitest run --config vitest.navegador.config.mts
// El navegador de las pruebas va con la hora de España (entorno.ts). Sin esto, entre la medianoche española
// y la del ordenador «hoy» es un día distinto en cada lado y falla la prueba de los avisos de la agenda.
process.env.TZ = "Europe/Madrid";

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
