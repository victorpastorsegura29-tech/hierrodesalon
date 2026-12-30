"use client";

import { useEffect } from "react";
import { useRecovery } from "@/components/errores/use-recuperar";
import { siteConfig } from "@/config/sitio";
import { countError, flushMetrics } from "@/lib/medida/cliente";

// Último recurso: cuando falla lo que envuelve a todas las páginas (cabecera,
// menú...). Sustituye a la web entera y puede quedarse sin sus estilos, así que
// lleva todos los suyos, sin depender de nada más que se pueda haber caído.
const STYLES = `
  :root { color-scheme: light dark; }
  body { margin: 0; font-family: system-ui, sans-serif; background: #f4f5f0; color: #0e1110; }
  main { max-width: 36rem; margin: 0 auto; padding: 4rem 1rem; }
  .marca { font-weight: 700; margin: 0 0 2rem; }
  h1 { font-size: 1.75rem; line-height: 1.15; font-weight: 800; margin: 0 0 0.75rem; }
  p { font-size: 1.0625rem; line-height: 1.6; margin: 0 0 1rem; }
  .acciones { display: flex; flex-wrap: wrap; gap: 0.75rem; margin-top: 1.5rem; }
  button, a { box-sizing: border-box; min-height: 2.75rem; padding: 0.65rem 1.25rem; border-radius: 0.5rem; border: 2px solid currentColor; font: inherit; font-weight: 700; text-decoration: none; cursor: pointer; background: transparent; color: inherit; }
  button { background: #0e1110; color: #f4f5f0; border-color: #0e1110; }
  button:disabled { opacity: 0.6; }
  @media (prefers-color-scheme: dark) {
    body { background: #0b0d0c; color: #f4f5f0; }
    button { background: #f4f5f0; color: #0b0d0c; border-color: #f4f5f0; }
  }
`;

export default function GlobalError({ error }: { error: unknown }) {
  const { state, tryAgain } = useRecovery(error);

  useEffect(() => {
    console.error(error);
    countError(error);
    // Aquí ya no está Medida para mandarlo al salir
    flushMetrics();
  }, [error]);

  return (
    <html lang="es">
      <head>
        <title>{`La web ha fallado | ${siteConfig.name}`}</title>
        <style>{STYLES}</style>
      </head>
      <body>
        <main>
          <p className="marca">{siteConfig.name}</p>
          <h1>No se ha podido abrir la web</h1>
          <p>
            Suele pasar al quedarse sin cobertura o justo cuando actualizamos la web. Lo que ya estaba guardado en este dispositivo no se
            pierde.
          </p>
          <p role="status">
            {state === "mirando" ? "Comprobando la conexión…" : null}
            {state === "sin-red" ? "La web sigue sin contestar. Comprueba la cobertura y vuelve a probar." : null}
          </p>
          <div className="acciones">
            <button type="button" onClick={tryAgain} disabled={state === "mirando"}>
              Probar otra vez
            </button>
            {/* Enlace normal, no el de Next: la navegación de la web puede ser justo lo que se ha caído. */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href="/">Ir al inicio</a>
          </div>
        </main>
      </body>
    </html>
  );
}
