"use client";

import { Notice } from "@/components/calculadora/notice";
import type { LocalSaveProblem } from "@/lib/dispositivo/guardar";

/**
 * Aviso cuando lo último no se ha podido guardar en el dispositivo. Mientras
 * sale, la línea de «guardado» no se enseña: no sería verdad.
 */
export function LocalSaveNotice({ problem }: { problem: LocalSaveProblem | null }) {
  if (problem === null) return null;
  // Aquí se pierde trabajo si no se hace nada: se anuncia también a los lectores de pantalla
  return <div role="alert">{problem === "lleno" ? <FullNotice /> : <BlockedNotice />}</div>;
}

function FullNotice() {
  return (
    <Notice tone="warn" title="No queda sitio en este dispositivo">
      <p>
        Lo último que has cambiado no se ha guardado: el navegador no tiene más sitio para esta web. Lo que más ocupa son las actas y los partes firmados
        (cada firma es una imagen). Descarga el PDF antes de cerrar y borra actas o partes viejos que ya tengas en PDF para hacer sitio.
      </p>
    </Notice>
  );
}

function BlockedNotice() {
  return <Notice tone="warn">Este navegador no deja guardar (¿modo privado?). Descarga el PDF antes de cerrar.</Notice>;
}
