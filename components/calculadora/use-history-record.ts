"use client";

import { useCallback, useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { calculatorPath, calculators } from "@/lib/calculadoras";
import type { CalcResult } from "@/lib/calc/tipos";
import { recordCalc, updateHistory, type SavedCalc } from "@/lib/historial/historial";

/** Tiempo sin tocar los datos antes de apuntar el cálculo, en ms. */
const SETTLE_MS = 2500;

interface RecordSource {
  result: CalcResult | null;
  valueText: string;
  details: string[];
  /** Parte de la dirección que vuelve a abrir la calculadora con estos datos. */
  reopenQuery?: string;
}

/** Nombre de la calculadora de una dirección (o el título de la página). */
export function calculatorName(path: string): string {
  const entry = calculators.find((candidate) => calculatorPath(candidate) === path);
  return entry?.name ?? (typeof document === "undefined" ? path : document.title.split("·")[0].trim());
}

/**
 * Apunta el cálculo en «Últimos cálculos» cuando el usuario deja de tocar
 * los datos. El resultado con el que se abre la página no se apunta (son los
 * valores de partida), salvo que se pulse «Guardar». Devuelve `pin`, que
 * guarda y fija el cálculo al momento.
 */
export function useHistoryRecord({ result, valueText, details, reopenQuery = "" }: RecordSource) {
  const path = usePathname();
  // Una visita a la página = una entrada; se va actualizando con el último estado
  // Se crea al apuntar por primera vez (nunca al generar la página en el servidor)
  const visitId = useRef<string | null>(null);
  const firstKey = useRef<string | null>(null);
  const edited = useRef(false);
  const pending = useRef<Omit<SavedCalc, "pinned"> | null>(null);

  const key = result ? `${result.label}|${valueText}|${result.status}|${result.pending ?? ""}|${reopenQuery}|${details.join("|")}` : "";

  const entry = (): Omit<SavedCalc, "pinned"> | null => {
    if (!result) return null;
    visitId.current ??= `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    return {
      id: visitId.current,
      path,
      query: reopenQuery,
      name: calculatorName(path),
      label: result.label,
      valueText,
      unit: result.unit,
      status: result.status,
      pending: result.pending,
      details: details.slice(0, 4),
      savedAt: new Date().toISOString(),
    };
  };

  // Guarda una sola entrada por visita, también si se abandona la página
  // antes de que venza el plazo de autoguardado.
  const flush = useCallback(() => {
    const current = pending.current;
    if (current && updateHistory((list) => recordCalc(list, current))) {
      pending.current = null;
    }
  }, []);

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") flush();
    };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      flush();
    };
  }, [flush]);

  useEffect(() => {
    if (!key) return;
    if (firstKey.current === null) {
      firstKey.current = key;
      return;
    }
    if (key === firstKey.current && !edited.current) return;
    edited.current = true;
    pending.current = entry();
    const timer = window.setTimeout(flush, SETTLE_MS);
    return () => window.clearTimeout(timer);
    // `entry` se recrea en cada pintado; basta con la clave
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const pin = (): boolean => {
    const current = entry();
    if (!current || !updateHistory((list) => recordCalc(list, current, true))) return false;
    pending.current = null;
    return true;
  };

  return { pin };
}
