"use client";

import { lazy, Suspense, useCallback, useContext, useEffect, useId, useRef, useState, useSyncExternalStore, type ComponentType, type ReactNode } from "react";
import { InputOrigin, MobileDock } from "./calculator-workspace";
import { ChevronUp, Copy, FileDown, FolderPlus, Lightbulb, Share2, TriangleAlert } from "lucide-react";
import { flushSync } from "react-dom";
import { usePathname } from "next/navigation";
import { ReportProblemLink } from "@/components/contacto/aviso-fallo";
import { Disclaimer } from "@/components/confianza/disclaimer";
import { Button } from "@/components/ui/button";
import { pulseLogoContact } from "@/components/layout/logo-contact";
import { features, siteConfig } from "@/config/sitio";
import type { CalcResult } from "@/lib/calc/tipos";
import { formatCompact, formatNumber } from "@/lib/formato";
import { cn } from "@/lib/utils";
import { LimitGauge } from "./limit-gauge";
import { statusMeta } from "./status";
import { StatusStamp } from "./status-stamp";
import { Steps } from "./steps";
import { useToast } from "./toast";
import { calculatorName, useHistoryRecord } from "./use-history-record";
import { buildShareCard } from "@/lib/compartir/tarjeta";
import { useCountUp } from "./use-count-up";
import { useResultGesture } from "./use-result-gesture";
import type { ReportDialogProps } from "./report-dialog";

// La ventana del informe (y todo lo que hace el PDF) se carga al pulsar el botón
const ReportDialog = lazy<ComponentType<ReportDialogProps>>(() =>
  import("./report-dialog")
    .then((module) => ({ default: module.ReportDialog }))
    // Sin conexión y sin copia guardada de esta parte: se avisa y se cierra
    .catch(() => ({ default: ReportUnavailable })),
);

function ReportUnavailable({ onClose, onDone }: ReportDialogProps) {
  useEffect(() => {
    onDone("Sin conexión no se ha podido preparar el informe. Inténtalo con cobertura.", "info");
    onClose();
  }, [onClose, onDone]);
  return null;
}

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
  /**
   * Genera y descarga el informe PDF a su manera. Sin ella, el botón abre la
   * ventana del informe común a todas las calculadoras (si los informes están
   * activados en config/sitio.ts).
   */
  onDownloadReport?: () => Promise<void>;
  /** Guarda el cálculo en un proyecto (fase 5). Sin ella, «Guardar» lo guarda en este móvil. */
  onSaveToProject?: () => void;
  /**
   * Parte de la dirección (sin "?") que vuelve a abrir la calculadora con
   * estos mismos datos, para «Últimos cálculos». Sin ella se abre vacía.
   */
  reopenQuery?: string;
  /** Otra acción bajo «Guardar · Copiar · Imagen»: «Añadir este circuito a la memoria». */
  extraAction?: ReactNode;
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
 * Tamaño de la cifra según su largo: en el móvil cabe en la barra de abajo y
 * en el escritorio deja sitio al sello a su derecha.
 */
function valueSizeClass(text: string): string {
  if (text.length > 9) return "text-2xl lg:text-[2.25rem]";
  if (text.length > 6) return "text-[1.75rem] lg:text-[3rem]";
  if (text.length > 4) return "text-[2.25rem] lg:text-[4rem]";
  return "text-[2.25rem] lg:text-[4.75rem]";
}

/**
 * Resultado de todas las calculadoras. Arriba, la pantalla oscura (como la de
 * un medidor) con la cifra, el sello de estado, la barra con el límite y las
 * otras cifras; debajo, en la tarjeta clara, la recomendación, los avisos, el
 * paso a paso y los botones.
 *  - Escritorio: fijo a la derecha de los datos.
 *  - Móvil: la franja de arriba de la pantalla es una barra pegada abajo con
 *    la cifra y el sello; al tocarla se despliega hacia arriba. Con
 *    `mobileDock="top"` en CalculatorWorkspace va encima de los datos, pegada
 *    bajo la cabecera, con la barra del límite a la vista.
 *
 * Gesto de la casa cada vez que sale un resultado: una línea flúor recorre la
 * pantalla, la cifra cuenta hasta el valor nuevo, la barra se llena, el sello
 * cae si cambia el estado y, si cumple, el contacto del logo se cierra. El
 * resultado se escribe al instante y la animación va detrás.
 */
export function ResultPanel({
  result,
  secondary = [],
  recommendation,
  emptyMessage = "Completa los datos para ver el resultado.",
  onDownloadReport,
  onSaveToProject,
  reopenQuery,
  extraAction,
}: ResultPanelProps) {
  const screenId = useId();
  const origin = useContext(InputOrigin);
  const dockTop = useContext(MobileDock) === "top";
  const actionsId = useId();
  const toast = useToast();
  const isDesktop = useIsDesktop();
  const [expanded, setExpanded] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const sectionRef = useRef<HTMLElement>(null);
  const scrollBeforeDetail = useRef(0);
  const closeReport = useCallback(() => setReportOpen(false), []);
  const pathname = usePathname();
  const animatedValue = useCountUp(result?.value ?? 0);
  const gesture = useResultGesture(result ? `${result.value}|${result.status}` : "", result?.status ?? null);

  // Pegada arriba no es una hoja sobre la página: al desplegarla se abre en su sitio
  const sheetOpen = expanded && !isDesktop && !dockTop;
  const detailsHidden = !isDesktop && !expanded;
  /** Con la pantalla arriba, lo que no se ve hasta desplegarla. */
  const folded = dockTop && !expanded && "max-lg:hidden";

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

  // Si el resultado nuevo cumple, el contacto del logo de la cabecera se cierra un momento.
  useEffect(() => {
    if (gesture.traceRun > 0 && gesture.status === "cumple") pulseLogoContact(900);
  }, [gesture.traceRun, gesture.status]);

  /** Con la pantalla arriba, el detalle se abre en su sitio de la página: hay que ir hasta allí. */
  const showDetail = () => {
    scrollBeforeDetail.current = window.scrollY;
    flushSync(() => setExpanded(true));
    sectionRef.current?.scrollIntoView({ behavior: "instant", block: "start" });
  };

  /** Al plegarlo se vuelve al campo en el que se estaba. */
  const hideDetail = () => {
    flushSync(() => setExpanded(false));
    window.scrollTo({ top: scrollBeforeDetail.current, behavior: "instant" });
  };

  const meta = result ? statusMeta[result.status] : null;
  const formatValue = (value: number) =>
    result?.compactValue ? formatCompact(value, result.decimals) : formatNumber(value, result?.decimals ?? 0);
  const valueText = result ? formatValue(animatedValue) : "—";
  const finalValueText = result ? formatValue(result.value) : "";
  const history = useHistoryRecord({
    result,
    valueText: finalValueText,
    details: secondary.map((item) => `${item.label}: ${item.value}`),
    reopenQuery,
  });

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

  /** Imagen del resultado para mandarla por WhatsApp o donde sea; lleva la marca de la web. */
  const shareResult = async () => {
    if (!result) return;
    setSharing(true);
    try {
      const card = buildShareCard({
        calculator: calculatorName(pathname),
        label: result.label,
        valueText: finalValueText,
        unit: result.unit,
        status: result.status,
        limit: result.limit
          ? {
              valueText: formatCompact(result.limit.value),
              unit: result.limit.unit,
              reference: result.limit.reference,
              label: result.limit.label,
            }
          : undefined,
        secondary,
        siteName: siteConfig.name,
        siteHost: new URL(siteConfig.url).host,
        date: new Date().toLocaleDateString("es-ES"),
      });
      const { shareImage } = await import("./share-image");
      const outcome = await shareImage(card);
      if (outcome === "downloaded") toast.show("Imagen descargada. Mándala desde tu galería o tus descargas.");
    } catch {
      toast.show("No se ha podido hacer la imagen en este navegador.", "info");
    } finally {
      setSharing(false);
    }
  };

  const downloadReport = async () => {
    if (!onDownloadReport) {
      if (features.reports) setReportOpen(true);
      else toast.show("Los informes PDF estarán disponibles próximamente.", "info");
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
      if (history.pin()) toast.show("Guardado en este dispositivo. Lo tienes en «Guardados».");
      else toast.show("Este navegador no deja guardar (¿modo privado?).", "info");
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
          "fixed inset-0 z-30 bg-display/55 transition-opacity duration-[320ms] lg:hidden",
          sheetOpen ? "opacity-100" : "pointer-events-none opacity-0",
        )}
      />

      <section
        ref={sectionRef}
        aria-label="Resultado"
        data-result-bar={dockTop ? "top" : ""}
        className={cn(
          "lg:sticky lg:top-24 lg:z-auto lg:transform-none",
          dockTop
            ? "max-lg:order-1 max-lg:-mx-4 max-lg:scroll-mt-14 sm:max-lg:-mx-6"
            : "fixed inset-x-0 bottom-0 z-30 transition-transform duration-[320ms] ease-out",
          // En pantallas muy bajas no se queda pegada: taparía el campo
          dockTop && !expanded && "max-lg:[@media(min-height:30rem)]:sticky max-lg:top-14 max-lg:z-20",
          !dockTop && !expanded && "max-lg:translate-y-[calc(100%-5.25rem-env(safe-area-inset-bottom))]",
        )}
      >
        <div className={cn("border-border bg-card lg:overflow-y-auto lg:overscroll-contain lg:border lg:max-h-[calc(100dvh-7.5rem)] lg:rounded-card lg:pb-0 lg:shadow-none", dockTop ? "max-lg:border-b" : "max-lg:max-h-[86dvh] max-lg:overflow-y-auto max-lg:overscroll-contain max-lg:rounded-t-xl max-lg:border max-lg:pb-[env(safe-area-inset-bottom)] max-lg:shadow-raised")}>
          {/* Pantalla oscura del resultado: oscura en los dos temas */}
          <div data-theme="dark" className="relative overflow-hidden bg-display text-on-display">
            <span
              key={gesture.traceRun}
              aria-hidden
              className={cn("display-trace", gesture.traceRun > 0 && "is-running")}
            />

            {/* Cifra y sello: en el móvil esta franja es la barra pegada abajo */}
            <div
              className={cn(
                "relative flex items-center justify-between gap-3 px-4 lg:h-auto lg:items-end lg:px-6 lg:pt-6 lg:pb-5",
                dockTop ? "max-lg:min-h-[4.25rem] sm:max-lg:px-6" : expanded ? "min-h-[5.25rem] py-3" : "h-[5.25rem]",
              )}
            >
              <div className="min-w-0 flex-1">
                {/* Un título largo («Potencia instalada del circuito C13») se lee entero en
                    hasta dos líneas; solo en la barra plegada del móvil va en una línea. */}
                <p
                  className={cn(
                    "label-instrument leading-snug break-words text-on-display-muted lg:line-clamp-2 lg:whitespace-normal",
                    expanded ? "line-clamp-2" : "max-lg:truncate",
                  )}
                >
                  {result ? result.label : "Resultado"}
                </p>
                <p className="mt-0.5 flex min-w-0 items-baseline gap-1.5 font-display font-extrabold text-on-display tabular-nums lg:mt-3" aria-live="off">
                  <span className={cn("truncate leading-[0.95]", valueSizeClass(finalValueText))} aria-hidden>
                    {valueText}
                  </span>
                  {result ? (
                    <span className="shrink-0 text-lg font-medium text-on-display-muted lg:text-[1.375rem]" aria-hidden>
                      {result.unit}
                    </span>
                  ) : null}
                  {/* El lector de pantalla recibe la cifra final, no el contador animado */}
                  <span className="sr-only">{result ? `${finalValueText} ${result.unit}` : emptyMessage}</span>
                </p>
              </div>

              <div className="flex shrink-0 items-center gap-1.5 lg:pb-1">
                <div className="flex flex-col items-center gap-1">
                  {origin && <span className="text-xs font-bold text-on-display">{origin}</span>}
                  <StatusStamp
                    key={gesture.stampRun}
                    status={result ? result.status : null}
                    landing={gesture.stampRun > 0}
                  />
                </div>
                <ChevronUp
                  aria-hidden
                  className={cn(
                    "size-6 text-on-display-muted transition-transform duration-[320ms] ease-io lg:hidden",
                    expanded !== dockTop && "rotate-180",
                  )}
                />
              </div>

              <button
                type="button"
                aria-expanded={expanded}
                aria-controls={`${screenId} ${actionsId}`}
                onClick={() => (dockTop ? (expanded ? hideDetail() : showDetail()) : setExpanded(!expanded))}
                className={cn("absolute inset-0 lg:hidden", dockTop ? "focus-visible:outline-offset-[-3px]" : "rounded-t-xl")}
              >
                <span className="sr-only">{expanded ? "Ocultar el detalle del resultado" : "Ver el detalle del resultado"}</span>
              </button>
            </div>

            {/* Anuncio para lectores de pantalla cada vez que cambia el resultado */}
            <p className="sr-only" role="status">
              {origin && origin + ". "}
              {result && meta
                ? `${result.label}: ${finalValueText} ${result.unit}. ${result.status === "informativo" ? "" : meta.label}`
                : emptyMessage}
            </p>

            <div id={screenId} inert={detailsHidden} className={cn("px-4 pt-2 pb-6 lg:px-6 lg:pt-0", dockTop && "sm:max-lg:px-6", dockTop && !expanded && (result?.limit ? "max-lg:pb-4" : "max-lg:hidden"))}>
              {result ? (
                <>
                  {result.limit ? (
                    <>
                      <LimitGauge
                        value={result.value}
                        limit={result.limit.value}
                        unit={result.limit.unit}
                        decimals={result.decimals}
                        status={result.status}
                      />
                      <p className={cn("mt-4 text-sm leading-snug text-on-display-muted", folded)}>
                        {result.limit.label}:{" "}
                        <strong className="font-mono font-semibold text-on-display">
                          {formatCompact(result.limit.value)} {result.limit.unit}
                        </strong>{" "}
                        <span className="whitespace-nowrap">({result.limit.reference})</span>
                      </p>
                    </>
                  ) : null}

                  {/* Otras cifras, unidas por una línea de puntos. Si la cifra es un
                      texto largo («Lo dimensiona el proyectista») y no cabe junto a la
                      etiqueta, sube a la línea de encima de su etiqueta, alineada a la
                      derecha: nunca se monta sobre ella ni queda entre dos filas. */}
                  {secondary.length > 0 ? (
                    <dl className={cn("grid gap-2.5", result.limit && "mt-5", folded)}>
                      {secondary.map((item) => (
                        <div key={item.label} className="flex flex-wrap-reverse items-baseline justify-end gap-x-2 gap-y-0.5">
                          <dt className="flex min-w-0 flex-[1_1_9rem] items-baseline gap-2 text-sm text-on-display-muted">
                            <span className="min-w-0 break-words">{item.label}</span>
                            <span aria-hidden className="min-w-4 flex-1 -translate-y-[3px] border-b border-dotted border-on-display/30" />
                          </dt>
                          <dd className="max-w-full min-w-0 text-right font-mono text-[0.9375rem] font-semibold break-words text-on-display">
                            {item.value}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  ) : null}
                </>
              ) : (
                <p className="text-[0.9375rem] leading-relaxed text-on-display-muted">{emptyMessage}</p>
              )}
            </div>
          </div>

          {/* Tarjeta clara: recomendación, avisos, paso a paso y acciones */}
          <div id={actionsId} inert={detailsHidden} className={cn("divide-y divide-border", folded)}>
            {result && recommendation ? (
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 bg-muted px-4 py-3.5 lg:px-6">
                <p className="flex min-w-0 flex-1 basis-48 items-start gap-2 text-sm leading-snug font-medium text-foreground">
                  <Lightbulb aria-hidden className="mt-0.5 size-4 shrink-0 text-foreground" />
                  {recommendation.text}
                </p>
                {recommendation.actionLabel && recommendation.onAction ? (
                  <Button variant="primary" size="compact" onClick={recommendation.onAction}>
                    {recommendation.actionLabel}
                  </Button>
                ) : null}
              </div>
            ) : null}

            {result && result.warnings.length > 0 ? (
              <ul className="grid gap-2 bg-warn-soft px-4 py-3.5 lg:px-6">
                {result.warnings.map((warning) => (
                  <li key={warning.code} className="flex items-start gap-2 text-sm leading-snug text-warn-text">
                    <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
                    {warning.message}
                  </li>
                ))}
              </ul>
            ) : null}

            {result ? <Steps steps={result.steps} /> : null}

            <div className="grid gap-2.5 p-4 lg:p-6">
              <Button variant="accent" size="lg" block disabled={!result} loading={downloading} onClick={downloadReport}>
                <FileDown aria-hidden />
                {downloading ? "Generando informe…" : "Descargar informe PDF"}
              </Button>
              <div className="grid grid-cols-3 gap-2.5">
                <Button variant="outline" size="compact" disabled={!result} onClick={saveToProject}>
                  <FolderPlus aria-hidden />
                  Guardar
                  <span className="sr-only"> en este dispositivo</span>
                </Button>
                <Button variant="outline" size="compact" disabled={!result} onClick={copyResult}>
                  <Copy aria-hidden />
                  Copiar
                  <span className="sr-only"> resultado</span>
                </Button>
                <Button variant="outline" size="compact" disabled={!result} loading={sharing} onClick={shareResult}>
                  <Share2 aria-hidden />
                  Imagen
                  <span className="sr-only"> para compartir</span>
                </Button>
              </div>
              {result && extraAction ? extraAction : null}
              <Disclaimer className="mt-1.5" />
              <ReportProblemLink
                className="justify-self-start"
                url={() => (reopenQuery ? `${window.location.origin}${pathname}?${reopenQuery}` : window.location.href)}
                details={() => (result ? [`Resultado: ${result.label} ${finalValueText} ${result.unit}`] : [])}
              />
            </div>
          </div>
        </div>
      </section>
      {/* Al acabar de escribir, el detalle queda lejos: se abre también desde aquí */}
      {dockTop && result && !expanded ? (
        <Button variant="outline" size="lg" className="order-2 mt-4 lg:hidden" onClick={showDetail}>
          <FileDown aria-hidden />
          Paso a paso, PDF y guardar
        </Button>
      ) : null}
      {reportOpen && result ? (
        <Suspense fallback={null}>
          <ReportDialog
            result={result}
            valueText={finalValueText}
            secondary={secondary}
            pathname={pathname}
            reopenQuery={reopenQuery}
            anchorRef={sectionRef}
            onClose={closeReport}
            onDone={toast.show}
          />
        </Suspense>
      ) : null}
    </>
  );
}
