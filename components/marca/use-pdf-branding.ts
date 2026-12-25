"use client";

import { useMemo } from "react";
import { useAccount } from "@/components/cuentas/use-account";
import type { PdfBranding } from "@/lib/marca/membrete";
import { useBrand } from "./use-brand";

/**
 * Con qué marca salen los PDF de quien ha entrado: sus datos de empresa
 * siempre; su logo, y sin la marca de InstalaCalc, con Pro o si el documento
 * es de un proyecto con el expediente pagado (`paidProject`).
 */
export function usePdfBranding(paidProject = false): PdfBranding {
  const { account } = useAccount();
  const { brand } = useBrand();
  const own = account?.pro === true || (account !== null && paidProject);
  return useMemo(() => ({ brand, own }), [brand, own]);
}
