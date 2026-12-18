"use client";

import { useCallback, useEffect, useState } from "react";
import type { ImportedTariff } from "@/lib/presupuesto/importar/tarifa-importada";
import { IMPORTED_TARIFFS_EVENT, loadImportedTariffs } from "@/lib/presupuesto/tarifas-importadas";

export interface ImportedTariffsState {
  /** null mientras se leen. */
  tariffs: ImportedTariff[] | null;
  error: string | null;
  reload(): void;
}

/** Tarifas importadas en este dispositivo, con sus artículos; se vuelven a leer cuando cambian. */
export function useImportedTariffs(enabled = true): ImportedTariffsState {
  const [tariffs, setTariffs] = useState<ImportedTariff[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((value) => value + 1), []);

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    loadImportedTariffs()
      .then((list) => {
        if (!alive) return;
        setTariffs(list);
        setError(null);
      })
      .catch((cause: unknown) => {
        if (!alive) return;
        setTariffs([]);
        setError(cause instanceof Error ? cause.message : "No se han podido leer las tarifas guardadas.");
      });
    return () => {
      alive = false;
    };
  }, [enabled, version]);

  useEffect(() => {
    window.addEventListener(IMPORTED_TARIFFS_EVENT, reload);
    return () => window.removeEventListener(IMPORTED_TARIFFS_EVENT, reload);
  }, [reload]);

  return { tariffs, error, reload };
}
