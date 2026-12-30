"use client";

import { useCallback, useEffect, useState } from "react";
import { isLoadError, serverAnswers, tabStorage, takeReload } from "@/lib/errores/carga";

/**
 * - `mirando`: comprobando si la web contesta para recargar sola.
 * - `parada`: hay que esperar a la persona (o a que vuelva la cobertura).
 * - `sin-red`: se ha pulsado «Probar otra vez» y la web sigue sin contestar.
 */
export type RecoveryState = "mirando" | "parada" | "sin-red";

/** Recuperar una página caída: sola si faltaba una pieza por descargar, o al pulsar el botón. */
export function useRecovery(error: unknown): { loadError: boolean; state: RecoveryState; tryAgain: () => void } {
  const loadError = isLoadError(error);
  const [state, setState] = useState<RecoveryState>(loadError ? "mirando" : "parada");

  useEffect(() => {
    if (!loadError) return;
    let cancelled = false;
    const recover = async () => {
      const path = window.location.pathname;
      const answers = await serverAnswers(path);
      if (cancelled) return;
      if (answers && takeReload(tabStorage(), path, Date.now())) {
        window.location.reload();
        return;
      }
      // Si ya contesta, deja de decir que no hay conexión
      setState((current) => (answers || current === "mirando" ? "parada" : current));
    };
    void recover();
    // Al volver la cobertura se intenta otra vez sin tener que tocar nada
    window.addEventListener("online", recover);
    return () => {
      cancelled = true;
      window.removeEventListener("online", recover);
    };
  }, [loadError]);

  const tryAgain = useCallback(() => {
    void (async () => {
      setState("mirando");
      // Sin cobertura, la página solo se puede volver a abrir si está guardada en el dispositivo
      const saved = !loadError && Boolean(navigator.serviceWorker?.controller);
      if (saved || (await serverAnswers(window.location.pathname))) window.location.reload();
      else setState("sin-red");
    })();
  }, [loadError]);

  return { loadError, state, tryAgain };
}
