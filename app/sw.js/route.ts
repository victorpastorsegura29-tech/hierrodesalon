import { buildServiceWorker } from "@/lib/offline/service-worker";

// Sirve el service worker en /sw.js (tiene que estar en la raíz para poder
// encargarse de toda la web). El sello cambia en cada compilación.
export function GET() {
  return new Response(buildServiceWorker(process.env.BUILD_STAMP ?? "dev"), {
    headers: {
      "Content-Type": "application/javascript; charset=utf-8",
      // El navegador debe comprobar siempre si hay versión nueva.
      "Cache-Control": "no-cache, no-store, must-revalidate",
    },
  });
}
