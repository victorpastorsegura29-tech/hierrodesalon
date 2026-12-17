"use client";

import { useEffect, useState } from "react";
import { LIST_SYNC_EVENT, type ListAdapter, type ListSyncDetail } from "@/lib/nube/listas";

function read<T>(adapter: ListAdapter<T>): T[] {
  try {
    return adapter.parseList(window.localStorage.getItem(adapter.storageKey));
  } catch {
    return [];
  }
}

/**
 * La lista guardada en este dispositivo (actas, partes o presupuestos), al día:
 * se vuelve a leer cuando la sincronización con la cuenta la cambia o cuando
 * se guarda algo desde otra pestaña. Solo para componentes que se pintan en el
 * navegador.
 */
export function useDeviceList<T>(adapter: ListAdapter<T>): T[] {
  const [items, setItems] = useState<T[]>(() => read(adapter));
  useEffect(() => {
    const onSync = (event: Event) => {
      if ((event as CustomEvent<ListSyncDetail>).detail?.kind === adapter.kind) setItems(read(adapter));
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === adapter.storageKey || event.key === null) setItems(read(adapter));
    };
    window.addEventListener(LIST_SYNC_EVENT, onSync);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(LIST_SYNC_EVENT, onSync);
      window.removeEventListener("storage", onStorage);
    };
  }, [adapter]);
  return items;
}
