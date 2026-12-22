"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAccount } from "@/components/cuentas/use-account";
import { canStoreInAccount } from "@/lib/cuentas/cuenta";
import { catalogStart, type CatalogData, type LineMaterial } from "@/lib/presupuesto/catalogo";
import { readTariffData, saveTariffData, syncTariff, TARIFF_EVENT, type Prices, type TariffData, type TariffSyncStatus } from "@/lib/presupuesto/tarifa";

export interface BudgetStart {
  prices: Prices;
  materials: Record<string, LineMaterial>;
  /** Condiciones propias que salen en cada presupuesto nuevo; vacías si no se han guardado. */
  conditions: string;
}

/** Cuánto se espera tras el último cambio de precio antes de hablar con la cuenta. */
const SAVE_DELAY_MS = 2500;

export interface TariffHandle {
  /** Precios de venta puestos a mano, por artículo de la lista básica. */
  prices: Prices;
  /** Margen, precios de compra y artículos propios. */
  catalog: CatalogData;
  /** Con qué empieza cada presupuesto nuevo: los precios puestos a mano y los de compra más margen, y el material elegido para las partidas del plano. */
  start: BudgetStart;
  /** Guarda los precios propios en este dispositivo y, con Pro, en la cuenta. */
  save(prices: Prices): void;
  /** Guarda el catálogo (y, si se dan, los precios) en este dispositivo y, con Pro, en la cuenta. Devuelve false si no hay sitio. */
  saveCatalog(catalog: CatalogData, prices?: Prices): boolean;
  /** Pasa a esta cuenta la tarifa que hay en el dispositivo, aunque se guardara con otra. */
  adopt(): void;
  /** Cómo fue la última vez que se habló con la cuenta (null si aún no se ha hablado). */
  status: TariffSyncStatus | null;
}

/**
 * Los precios propios y el catálogo del instalador, al día con su cuenta: se
 * leen de este dispositivo al momento y, si llegan otros de la cuenta,
 * `onArrive` recibe con qué empieza un presupuesto.
 */
export function useTariff(onArrive?: (start: BudgetStart) => void): TariffHandle {
  const { user, account } = useAccount();
  const userId = user?.id ?? null;
  const canStore = canStoreInAccount("tarifa", account);
  const [data, setData] = useState<TariffData>(readTariffData);
  const [status, setStatus] = useState<TariffSyncStatus | null>(null);

  const canStoreNow = useRef(canStore);
  const arrive = useRef(onArrive);
  useEffect(() => {
    canStoreNow.current = canStore;
    arrive.current = onArrive;
  }, [canStore, onArrive]);

  const busy = useRef(false);
  const again = useRef(false);
  const adoptNext = useRef(false);
  const timer = useRef<number | null>(null);

  const run = useCallback(async () => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
    if (busy.current) {
      again.current = true;
      return;
    }
    busy.current = true;
    try {
      do {
        again.current = false;
        const adopt = adoptNext.current;
        adoptNext.current = false;
        const outcome = await syncTariff({ canStore: canStoreNow.current, adopt });
        setStatus(outcome.status);
      } while (again.current);
    } finally {
      busy.current = false;
    }
  }, []);

  // Al abrir, al entrar en la cuenta y cuando se sabe el plan
  useEffect(() => {
    if (userId) void run();
  }, [userId, canStore, run]);

  useEffect(() => {
    const onChange = () => {
      const next = readTariffData();
      setData(next);
      arrive.current?.(catalogStart(next.prices, next.catalog));
    };
    const onOnline = () => void run();
    const flush = () => {
      if (timer.current !== null) void run();
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    window.addEventListener(TARIFF_EVENT, onChange);
    window.addEventListener("online", onOnline);
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener(TARIFF_EVENT, onChange);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onVisibility);
      flush();
    };
  }, [run]);

  const schedule = useCallback(() => {
    if (!userId || !canStoreNow.current) return;
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void run(), SAVE_DELAY_MS);
  }, [userId, run]);

  const save = useCallback(
    (prices: Prices) => {
      saveTariffData({ prices });
      setData(readTariffData());
      schedule();
    },
    [schedule],
  );

  const saveCatalog = useCallback(
    (catalog: CatalogData, prices?: Prices) => {
      const ok = saveTariffData({ prices: prices ?? readTariffData().prices, catalog });
      setData(readTariffData());
      schedule();
      return ok;
    },
    [schedule],
  );

  const adopt = useCallback(() => {
    if (!userId) return;
    adoptNext.current = true;
    void run();
  }, [userId, run]);

  const start = useMemo(() => catalogStart(data.prices, data.catalog), [data]);
  return { prices: data.prices, catalog: data.catalog, start, save, saveCatalog, adopt, status };
}
