"use client";

import { useSyncExternalStore } from "react";
import { brandSnapshot, serverBrandSnapshot, subscribeBrand, type BrandSnapshot } from "@/lib/marca/almacen";

/** El logo y los datos de la empresa de quien ha entrado (null si no tiene o es invitado). */
export function useBrand(): BrandSnapshot {
  return useSyncExternalStore(subscribeBrand, brandSnapshot, serverBrandSnapshot);
}
