// Configuración de Vite para la página de prueba de /documentos (ver construir.sh).
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = process.env.REPO;
if (!repo) throw new Error("Falta REPO: usa construir.sh");
const saveShim = path.join(here, "shims/descargar.ts");

export default defineConfig({
  root: here,
  base: "./",
  plugins: [
    {
      // La página usa «./descargar»: se cambia por la versión que guarda dentro de claude.ai
      name: "guardar-en-claude",
      enforce: "pre",
      resolveId(source, importer) {
        if (source === "./descargar" && importer && importer.startsWith(path.join(repo, "app/documentos/"))) return saveShim;
        return null;
      },
    },
  ],
  resolve: {
    alias: [
      { find: /^next\/link$/, replacement: path.join(here, "shims/next-link.tsx") },
      { find: /^@\//, replacement: `${repo}/` },
    ],
  },
  esbuild: { jsx: "automatic" },
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  build: { emptyOutDir: true, chunkSizeWarningLimit: 2000 },
});
