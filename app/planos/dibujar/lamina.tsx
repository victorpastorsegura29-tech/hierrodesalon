"use client";

// El plano en PDF: qué hojas, en qué papel, a qué escala y lo que va en el
// cajetín, con la hoja a la vista tal como se descarga. Lo usan el editor y
// cualquier plano ya medido.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, Download, X } from "lucide-react";
import { PagePreview } from "@/app/documentos/vista-pagina";
import { SaveError, saveFile } from "@/app/documentos/descargar";
import { SendButton } from "@/components/compartir/send-button";
import { usePdfBranding } from "@/components/marca/use-pdf-branding";
import { Button } from "@/components/ui/button";
import { todayIso } from "@/lib/agenda/fechas";
import { pdfFile } from "@/lib/compartir/archivo";
import type { DocFile } from "@/lib/documentos/pagina";
import { issuerName } from "@/lib/marca/marca";
import { buildPlanSheets, fitSheet, PAPERS, SCALES, type Paper, type SheetKind, type SheetSource, type SheetSpec } from "@/lib/planos/lamina/hoja";
import { cn } from "@/lib/utils";
import { planFileName } from "./archivos";
import { rememberedTitleBlock, rememberTitleBlock } from "./cajetin";
import { Choice, TextInput } from "./piezas";

/** Un plano listo para ponerlo en papel. */
export interface PrintablePlan {
  /** Con qué se recuerda la obra y el promotor. */
  id: string;
  name: string;
  sources: ReadonlyArray<SheetSource>;
  /** Hojas que se pueden sacar de él. */
  kinds: ReadonlyArray<SheetKind>;
}

/** Como se llaman en los botones: la hoja lleva el nombre entero. */
const SHORT_NAMES: Record<SheetKind, string> = { distribucion: "Distribución", instalacion: "Instalación" };

/** Escalas que se ofrecen además de la automática. */
const MAX_SCALES = 6;
/** Lo que espera la vista previa a que se deje de escribir. */
const TYPING_MS = 250;

/** El valor cuando lleva un momento sin cambiar. */
function useSettled<T>(value: T): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    if (settled === value) return;
    const timer = window.setTimeout(() => setSettled(value), TYPING_MS);
    return () => window.clearTimeout(timer);
  }, [settled, value]);
  return settled;
}

async function pdfOf(file: DocFile, author: string, unbranded: boolean): Promise<Uint8Array> {
  // pdf-lib solo se descarga cuando se pide el primer PDF
  const { renderPdf } = await import("@/lib/documentos/pdf");
  const noTemplates = () => Promise.reject(new Error("El plano no lleva impreso de fondo"));
  return renderPdf([file], noTemplates, { author: author.trim() || undefined, subject: "Plano de la instalación", unbranded });
}

export function PlanSheetDialog({ plan, onClose }: { plan: PrintablePlan; onClose: () => void }) {
  const { brand, own } = usePdfBranding();
  const [start] = useState(() => rememberedTitleBlock(plan.id));
  const [kinds, setKinds] = useState<ReadonlyArray<SheetKind>>(plan.kinds);
  const [paper, setPaper] = useState<Paper>(start.paper);
  const [wantedScale, setWantedScale] = useState<number | "auto">("auto");
  const [site, setSite] = useState(start.site);
  const [holder, setHolder] = useState(start.holder);
  const [typedAuthor, setTypedAuthor] = useState<string | null>(null);
  const [date, setDate] = useState(() => todayIso());
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  // Lo que escriba manda; si no, la empresa de su cuenta o la última que puso aquí.
  const author = typedAuthor ?? (issuerName(brand) || start.author);
  const logo = own ? (brand?.logo ?? null) : null;

  // Escalas en las que caben todas las plantas con este papel.
  const dimensioned = kinds.includes("distribucion");
  const { scales, automatic } = useMemo(() => {
    const fitsAll = (scale: number) => plan.sources.every(({ sketch, dimensions }) => fitSheet(sketch, paper, scale, dimensioned && dimensions !== undefined).fits);
    const own = [...new Set(plan.sources.map(({ sketch, dimensions }) => fitSheet(sketch, paper, "auto", dimensioned && dimensions !== undefined).scale))];
    return { scales: SCALES.filter(fitsAll).slice(0, MAX_SCALES), automatic: own.length === 1 ? `Automática (1:${own[0]})` : "Automática, la de cada planta" };
  }, [plan.sources, paper, dimensioned]);
  const scale = wantedScale !== "auto" && scales.includes(wantedScale as (typeof scales)[number]) ? wantedScale : "auto";

  const info = useMemo(() => ({ site, holder, author, date, logo }), [site, holder, author, date, logo]);
  const settledInfo = useSettled(info);
  const spec = useMemo<SheetSpec>(() => ({ paper, scale, kinds, info: settledInfo }), [paper, scale, kinds, settledInfo]);
  const shown = useMemo(() => buildPlanSheets(plan.sources, spec), [plan.sources, spec]);

  const close = useCallback(() => {
    rememberTitleBlock(plan.id, { author, paper, site, holder });
    onClose();
  }, [plan.id, author, paper, site, holder, onClose]);

  const fileName = planFileName(plan.name, "pdf");
  const make = async (): Promise<Uint8Array> => {
    rememberTitleBlock(plan.id, { author, paper, site, holder });
    return pdfOf(buildPlanSheets(plan.sources, { paper, scale, kinds, info }), author, own);
  };
  const download = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const bytes = await make();
      await saveFile(fileName, new Blob([bytes.slice().buffer as ArrayBuffer], { type: "application/pdf" }));
    } catch (cause) {
      setProblem(cause instanceof SaveError ? cause.message : "No se ha podido hacer el PDF. Comprueba la conexión y vuelve a intentarlo.");
    } finally {
      setBusy(false);
    }
  };

  const toggle = (kind: SheetKind) => {
    const next = plan.kinds.filter((item) => (item === kind ? !kinds.includes(item) : kinds.includes(item)));
    if (next.length > 0) setKinds(next);
  };

  return (
    <SheetWindow title="Plano en PDF" onClose={close}>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain lg:flex-row lg:overflow-hidden">
        <ol tabIndex={0} aria-label="Hojas del plano" className="flex shrink-0 snap-x snap-mandatory items-center gap-3 overflow-x-auto bg-muted p-4 lg:order-2 lg:block lg:min-h-0 lg:flex-1 lg:space-y-5 lg:overflow-y-auto lg:p-6">
          {shown.pages.map((page, index) => (
            <li key={index} className={cn("shrink-0 snap-center lg:w-auto", page.width > page.height ? "w-[min(88%,36rem)]" : "w-[min(62%,24rem)] lg:mx-auto lg:max-w-xl")}>
              <PagePreview page={page} assetBase="" unbranded={own} className="shadow-raised" />
              <p className="mt-1.5 text-center font-mono text-xs text-muted-foreground">
                Hoja {index + 1} de {shown.pages.length}
              </p>
            </li>
          ))}
        </ol>

        <form
          className="flex flex-col gap-4 p-4 lg:w-84 lg:shrink-0 lg:overflow-y-auto lg:border-r lg:border-border lg:p-5"
          onSubmit={(event) => {
            event.preventDefault();
            void download();
          }}
        >
          {plan.kinds.length > 1 ? (
            <div role="group" aria-label="Hojas">
              <p className="mb-1 text-sm font-medium text-foreground">Hojas</p>
              <div className="flex flex-wrap gap-2">
                {plan.kinds.map((kind) => {
                  const chosen = kinds.includes(kind);
                  return (
                    <button
                      key={kind}
                      type="button"
                      aria-pressed={chosen}
                      onClick={() => toggle(kind)}
                      className={cn("inline-flex min-h-11 items-center gap-1.5 rounded-control border-[1.5px] px-3 text-sm font-medium transition-colors", chosen ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-foreground hover:border-input")}
                    >
                      {chosen ? <Check aria-hidden className="size-4" /> : null}
                      {SHORT_NAMES[kind]}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}
          <div className="grid grid-cols-[7rem_1fr] gap-3">
            <Choice label="Papel" value={paper} options={(Object.keys(PAPERS) as Paper[]).map((name) => ({ value: name, label: name }))} onChange={(value) => setPaper(value as Paper)} />
            <Choice
              label="Escala"
              value={String(scale)}
              options={[{ value: "auto", label: automatic }, ...scales.map((value) => ({ value: String(value), label: `1:${value}` }))]}
              onChange={(value) => setWantedScale(value === "auto" ? "auto" : Number(value))}
            />
          </div>
          <TextInput label="Obra o dirección" value={site} onChange={setSite} maxLength={120} placeholder="C/ Mayor, 12, 3.º B" />
          <TextInput label="Promotor o cliente" value={holder} onChange={setHolder} maxLength={80} />
          <TextInput label="Empresa instaladora" value={author} onChange={setTypedAuthor} maxLength={80} />
          <TextInput label="Fecha" type="date" value={date} onChange={setDate} />
          <button type="submit" className="hidden" tabIndex={-1} aria-hidden />
        </form>
      </div>

      <div className="border-t border-border px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:px-5">
        {problem ? (
          <p role="alert" className="mb-2 text-sm font-medium text-bad-text">
            {problem}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center justify-end gap-2.5">
          <p className="mr-auto hidden max-w-md text-sm text-muted-foreground sm:block">Al imprimirlo, elige «tamaño real» para que salga a escala.{own ? "" : " Con Pro sale con tu logo y sin la marca de InstalaCalc."}</p>
          <SendButton label="Enviar" stamp={JSON.stringify([paper, scale, kinds, site, holder, author, date, own])} prepare={async () => pdfFile(await make(), fileName)} />
          <Button variant="accent" loading={busy} onClick={download} className="max-sm:flex-1">
            <Download aria-hidden />
            Descargar PDF
          </Button>
        </div>
      </div>
    </SheetWindow>
  );
}

/** Ventana ancha: a toda la pantalla en el móvil y centrada en el ordenador. Se cierra con Escape, con la X o tocando fuera. */
function SheetWindow({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const panelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";
    panelRef.current?.focus();
    return () => {
      document.body.style.overflow = overflow;
      previous?.focus?.();
    };
  }, []);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center lg:items-center lg:p-6">
      <div aria-hidden className="absolute inset-0 bg-slate-950/50 backdrop-blur-[2px]" onClick={onClose} />
      <div ref={panelRef} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} className="relative flex h-dvh w-full flex-col bg-background text-foreground shadow-raised outline-none lg:h-[min(54rem,100%)] lg:max-w-7xl lg:overflow-hidden lg:rounded-card lg:border lg:border-border">
        <div className="flex items-center justify-between gap-3 border-b border-border py-1.5 pr-1.5 pl-4 lg:pl-5">
          <h2 className="text-lg font-bold tracking-tight">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="inline-flex size-11 items-center justify-center rounded-control text-muted-foreground hover:bg-muted hover:text-foreground">
            <X aria-hidden className="size-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
