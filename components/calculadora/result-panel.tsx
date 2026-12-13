"use client";

import { useEffect, useId, useState, useSyncExternalStore } from "react";
import { ChevronUp, Copy, FileDown, FolderPlus, Lightbulb, TriangleAlert } from "lucide-react";
import { Disclaimer } from "@/components/confianza/disclaimer";
import { Button } from "@/components/ui/button";
import { siteConfig } from "@/config/sitio";
import type { CalcResult } from "@/lib/calc/tipos";
import { formatCompact, formatNumber } from "@/lib/formato";
import { cn } from "@/lib/utils";
import { LimitGauge } from "./limit-gauge";
import { statusMeta } from "./status";
import { StatusLight } from "./status-light";
import { Steps } from "./steps";
import { useToast } from "./toast";
import { useCountUp } from "./use-count-up";

export interface SecondaryValue {
  label: string;
  value: string;
}

/** Recomendación destacada bajo el resultado, con una acción opcional. */
export interface Recommendation {
  text: string;
  actionLabel?: string;
  onAction?: () => void;
}

interface ResultPanelProps {
  /** `null` cuando faltan datos o alguno no es válido. */
  result: CalcResult | null;
  /** Otras cifras del resultado: "Caída en voltios · 5,4 V". */
  secondary?: SecondaryValue[];
  /** Por ejemplo: "Con 4 mm² cumpliría", con un botón para aplicarlo. */
  recommendation?: Recommendation;
  /** Qué falta para poder calcular. */
  emptyMessage?: string;
  /** Genera y descarga el informe PDF (fase 6). Sin ella, el botón avisa de que llegará pronto. */
  onDownloadReport?: () => Promise<void>;
  /** Guarda el cálculo en un proyecto (fase 5). */
  onSaveToProject?: () => void;
}

const DESKTOP_QUERY = "(min-width: 1024px)";

function subscribeDesktop(callback: () => void): () => void {
  const media = window.matchMedia(DESKTOP_QUERY);
  media.addEventListener("change", callback);
  return () => media.removeEventListener("change", callback);
}

/** `true` en pantallas de escritorio (donde el resultado va fijo a la derecha). */
function useIsDesktop(): boolean {
  return useSyncExternalStore(
    subscribeDesktop,
    () => window.matchMedia(DESKTOP_QUERY).matches,
    () => true, // en el servidor se asume escritorio: el contenido nunca queda bloqueado
  );
}

/**
 * Tarjeta de resultado de todas las calculadoras.
 *  - Escritorio: fija a la derecha de los datos.
 *  - Móvil: barra pegada abajo con la cifra y el semáforo; al tocarla se
 *    despliega hacia arriba con el detalle completo.
 */
export function ResultPanel({
  result,
  secondary = [],
  recommendation,
  emptyMessage = "Completa los datos para ver el resultado.",
  onDownloadReport,
  onSaveToProject,
}: ResultPanelProps) {
  const detailsId = useId();
  const toast = useToast();
  const isDesktop = useIsDesktop();
  const [expanded, setExpanded] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const animatedValue = useCountUp(result?.value ?? 0);

  const sheetOpen = expanded && !isDesktop;

  // Con el panel desplegado en el móvil: Escape lo cierra y el fondo no se desplaza.
  useEffect(() => {
    if (!sheetOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setExpanded(false);
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [sheetOpen]);

  const meta = result ? statusMeta[result.status] : null;
  const formatValue = (value: number) =>
    result?.compactValue ? formatCompact(value, result.decimals) : formatNumber(value, result?.decimals ?? 0);
  const valueText = result ? formatValue(animatedValue) : "—";
  const finalValueText = result ? formatValue(result.value) : "";

  const copyResult = async () => {
    if (!result) return;
    const parts = [`${result.label}: ${finalValueText} ${result.unit}`];
    for (const item of secondary) parts.push(`${item.label}: ${item.value}`);
    if (result.limit && meta) {
      parts.push(
        `${meta.label} (límite ${formatCompact(result.limit.value)} ${result.limit.unit}, ${result.limit.reference})`,
      );
    }
    const text = `${parts.join(" · ")} · Calculado con ${siteConfig.name}`;
    try {
      await navigator.clipboard.writeText(text);
      toast.show("Resultado copiado");
    } catch {
      toast.show("No se ha podido copiar. Selecciona el resultado a mano.", "info");
    }
  };

  const downloadReport = async () => {
    if (!onDownloadReport) {
      toast.show("Los informes PDF estarán disponibles próximamente.", "info");
      return;
    }
    setDownloading(true);
    try {
      await onDownloadReport();
    } finally {
      setDownloading(false);
    }
  };

  const saveToProject = () => {
    if (!onSaveToProject) {
      toast.show("Guardar en proyectos estará disponible próximamente.", "info");
      return;
    }
    onSaveToProject();
  };

  return (
    <>
      {/* Fondo oscurecido cuando el panel está desplegado en el móvil */}
      <div
        aria-hidden
        onClick={() => setExpanded(false)}
        className={cn(
          "fixed inset-0 z-30 bg-slate-950/50 transition-opacity duration-300 lg:hidden",
          sheetOpen ? "opacity-100" : "pointer-events-none opacity-0",
        )}
      />

      <section
        aria-label="Resultado"
        className={cn(
          "fixed inset-x-0 bottom-0 z-30 transition-transform duration-300 ease-out lg:sticky lg:top-24 lg:z-auto lg:transform-none",
          !expanded && "max-lg:translate-y-[calc(100%-5.25rem-env(safe-area-inset-bottom))]",
        )}
      >
        <div className="max-h-[86dvh] overflow-y-auto overscroll-contain rounded-t-[20px] border border-border bg-card pb-[env(safe-area-inset-bottom)] shadow-raised lg:max-h-[calc(100dvh-7.5rem)] lg:rounded-card lg:pb-0 lg:shadow-card">
          {/* Cifra y semáforo: en el móvil esta franja es la barra pegada abajo */}
          <div className="relative flex h-[5.25rem] items-center justify-between gap-3 px-4 lg:h-auto lg:flex-col lg:items-start lg:gap-4 lg:p-6">
            <div className="min-w-0 flex-1 lg:w-full lg:flex-none">
              <p className="label-instrument truncate text-muted-foreground">{result ? result.label : "Resultado"}</p>
              <p
                className="mt-0.5 flex min-w-0 items-baseline gap-1.5 font-mono font-bold text-foreground lg:mt-2"
                aria-live="off"
              >
                <span
                  className={cn(
                    "truncate leading-none tracking-tight",
                    // Las cifras largas se reducen para caber en la barra del móvil
                    finalValueText.length > 9
                      ? "text-xl lg:text-4xl"
                      : finalValueText.length > 6
                        ? "text-2xl lg:text-5xl"
                        : "text-[2rem] lg:text-6xl",
                  )}
                  aria-hidden
                >
                  {valueText}
                </span>
                {result ? (
                  <span className="shrink-0 text-lg text-muted-foreground lg:text-2xl" aria-hidden>
                    {result.unit}
                  </span>
                ) : null}
                {/* El lector de pantalla recibe la cifra final, no el contador animado */}
                <span className="sr-only">{result ? `${finalValueText} ${result.unit}` : emptyMessage}</span>
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <StatusLight status={result ? result.status : null} />
              <ChevronUp
                aria-hidden
                className={cn(
                  "size-6 text-muted-foreground transition-transform duration-300 lg:hidden",
                  expanded && "rotate-180",
                )}
              />
            </div>

            <button
              type="button"
              aria-expanded={expanded}
              aria-controls={detailsId}
              onClick={() => setExpanded((value) => !value)}
              className="absolute inset-0 rounded-t-[20px] lg:hidden"
            >
              <span className="sr-only">{expanded ? "Ocultar el detalle del resultado" : "Ver el detalle del resultado"}</span>
            </button>
          </div>

          {/* Anuncio para lectores de pantalla cada vez que cambia el resultado */}
          <p className="sr-only" role="status">
            {result && meta
              ? `${result.label}: ${finalValueText} ${result.unit}. ${result.status === "informativo" ? "" : meta.label}`
              : emptyMessage}
          </p>

          <div id={detailsId} inert={!isDesktop && !expanded}>
            {result ? (
              <>
                {result.limit ? (
                  <div className="px-4 pt-2 pb-5 lg:px-6 lg:pt-0">
                    <LimitGauge
                      value={result.value}
                      limit={result.limit.value}
                      unit={result.limit.unit}
                      decimals={result.decimals}
                      status={result.status}
                    />
                    <p className="mt-3 text-sm leading-snug text-muted-foreground">
                      {result.limit.label}:{" "}
                      <strong className="font-mono font-semibold text-foreground">
                        {formatCompact(result.limit.value)} {result.limit.unit}
                      </strong>{" "}
                      <span className="whitespace-nowrap">({result.limit.reference})</span>
                    </p>
                  </div>
                ) : null}

                {recommendation ? (
                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border-t border-border bg-primary-soft px-4 py-3.5 lg:px-6">
                    <p className="flex min-w-0 flex-1 basis-48 items-start gap-2 text-sm leading-snug font-medium text-foreground">
                      <Lightbulb aria-hidden className="mt-0.5 size-4 shrink-0 text-primary-text" />
                      {recommendation.text}
                    </p>
                    {recommendation.actionLabel && recommendation.onAction ? (
                      <Button variant="primary" size="compact" onClick={recommendation.onAction}>
                        {recommendation.actionLabel}
                      </Button>
                    ) : null}
                  </div>
                ) : null}

                {secondary.length > 0 ? (
                  <dl className="grid gap-px border-t border-border bg-border">
                    {secondary.map((item) => (
                      <div key={item.label} className="flex items-baseline justify-between gap-4 bg-card px-4 py-3 lg:px-6">
                        <dt className="text-sm text-muted-foreground">{item.label}</dt>
                        <dd className="font-mono text-[0.9375rem] font-semibold text-foreground">{item.value}</dd>
                      </div>
                    ))}
                  </dl>
                ) : null}

                {result.warnings.length > 0 ? (
                  <ul className="grid gap-2 border-t border-border bg-warn-soft px-4 py-3.5 lg:px-6">
                    {result.warnings.map((warning) => (
                      <li key={warning.code} className="flex items-start gap-2 text-sm leading-snug text-warn-text">
                        <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
                        {warning.message}
                      </li>
                    ))}
                  </ul>
                ) : null}

                <Steps steps={result.steps} />
              </>
            ) : (
              <p className="px-4 pb-5 text-[0.9375rem] leading-relaxed text-muted-foreground lg:px-6">{emptyMessage}</p>
            )}

            <div className="grid gap-2.5 border-t border-border p-4 lg:p-6">
              <Button variant="accent" size="lg" block disabled={!result} loading={downloading} onClick={downloadReport}>
                <FileDown aria-hidden />
                {downloading ? "Generando informe…" : "Descargar informe PDF"}
              </Button>
              <div className="grid grid-cols-2 gap-2.5">
                <Button variant="outline" size="compact" disabled={!result} onClick={saveToProject}>
                  <FolderPlus aria-hidden />
                  Guardar
                  <span className="sr-only"> en proyecto</span>
                </Button>
                <Button variant="outline" size="compact" disabled={!result} onClick={copyResult}>
                  <Copy aria-hidden />
                  Copiar
                  <span className="sr-only"> resultado</span>
                </Button>
              </div>
              <Disclaimer className="mt-1.5" />
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
