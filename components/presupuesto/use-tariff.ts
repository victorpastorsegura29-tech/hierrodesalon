"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useAccount } from "@/components/cuentas/use-account";
import { canStoreInAccount } from "@/lib/cuentas/cuenta";
import { readTariff, saveTariff, syncTariff, TARIFF_EVENT, type Prices } from "@/lib/presupuesto/tarifa";

/** Cuánto se espera tras el último cambio de precio antes de hablar con la cuenta. */
const SAVE_DELAY_MS = 2500;

export interface TariffHandle {
  /** Precios propios con los que empieza cada presupuesto nuevo. */
  prices: Prices;
  /** Guarda los precios propios en este dispositivo y, con Pro, en la cuenta. */
  save(prices: Prices): void;
  /** Pasa a esta cuenta la tarifa que hay en el dispositivo, aunque se guardara con otra. */
  adopt(): void;
}

/**
 * Los precios propios del instalador, al día con su cuenta: se leen de este
 * dispositivo al momento y, si llegan otros de la cuenta, `onArrive` los
 * recibe.
 */
export function useTariff(onArrive?: (prices: Prices) => void): TariffHandle {
  const { user, account } = useAccount();
  const userId = user?.id ?? null;
  const canStore = canStoreInAccount("tarifa", account);
  const [prices, setPrices] = useState<Prices>(readTariff);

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
        await syncTariff({ canStore: canStoreNow.current, adopt });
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
      const next = readTariff();
      setPrices(next);
      arrive.current?.(next);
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

  const save = useCallback(
    (next: Prices) => {
      saveTariff(next);
      setPrices(next);
      if (!userId || !canStoreNow.current) return;
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => void run(), SAVE_DELAY_MS);
    },
    [userId, run],
  );

  const adopt = useCallback(() => {
    if (!userId) return;
    adoptNext.current = true;
    void run();
  }, [userId, run]);

  return { prices, save, adopt };
}
