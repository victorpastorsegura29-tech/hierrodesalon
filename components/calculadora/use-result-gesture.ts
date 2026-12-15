"use client";

import { useState } from "react";
import type { ComplianceStatus } from "@/lib/calc/tipos";

interface GestureState {
  signature: string;
  status: ComplianceStatus | null;
  /** Veces que ha salido un resultado nuevo desde que se abrió la página. */
  traceRun: number;
  /** Veces que ha cambiado el estado (cumple, al límite, no cumple). */
  stampRun: number;
}

/**
 * Cuenta los resultados nuevos para lanzar el gesto de la casa: la línea flúor
 * que recorre la pantalla (`traceRun`) y el sello que cae si cambia el estado
 * (`stampRun`). Con el primer resultado, el que ya trae la página, no se
 * anima nada: los contadores empiezan en 0.
 *
 * `signature` resume el resultado (por ejemplo, cifra y estado); cuando cambia,
 * se cuenta un resultado nuevo. Una cadena vacía significa "sin resultado".
 */
export function useResultGesture(signature: string, status: ComplianceStatus | null): GestureState {
  const [state, setState] = useState<GestureState>({ signature, status, traceRun: 0, stampRun: 0 });

  // Se ajusta durante el render (patrón de React para estado que depende de
  // una prop que cambia): así la animación sale en el mismo pintado.
  if (state.signature !== signature) {
    const next: GestureState = {
      signature,
      status,
      traceRun: signature ? state.traceRun + 1 : state.traceRun,
      stampRun: status && status !== state.status ? state.stampRun + 1 : state.stampRun,
    };
    setState(next);
    return next;
  }
  return state;
}
