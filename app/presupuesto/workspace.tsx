"use client";

// Presupuesto a partir del último plano medido en /planos: partidas por
// capítulos con las cantidades del plano y los precios del usuario (que se
// guardan en su navegador), partidas añadidas a mano, IVA y descarga en PDF y
// en hoja de cálculo.

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { FileDown, FileSpreadsheet, Plus, RotateCcw, Trash2 } from "lucide-react";
import { Notice } from "@/components/calculadora/notice";
import { usePdfBranding } from "@/components/marca/use-pdf-branding";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { NumberInput, TextInput } from "@/app/documentos/campos";
import { SaveError, saveFile } from "@/app/documentos/descargar";
import { csvNumber, toCsvText } from "@/app/planos/descargar";
import { parseDossier } from "@/lib/documentos/expediente";
import { formatNumber } from "@/lib/formato";
import { hasLetterhead } from "@/lib/marca/pdf";
import { parsePlanExtract, PLAN_EXTRACT_STORAGE_KEY, type PlanExtract } from "@/lib/planos/extracto";
import {
  BUDGET_CHAPTER_NAMES,
  BUDGET_STORAGE_KEY,
  buildBudget,
  parseBudgetSettings,
  type BudgetLine,
  type BudgetSettings,
} from "@/lib/presupuesto/presupuesto";

/** Borrador de /documentos: de ahí se toma el nombre de la empresa instaladora. */
const DOCUMENTS_DRAFT_KEY = "instalacalc:documentos:borrador:v1";

const euros = (value: number) => `${formatNumber(value, 2)} €`;

const noSubscription = () => () => {};

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function BudgetWorkspace() {
  const inBrowser = useSyncExternalStore(
    noSubscription,
    () => true,
    () => false,
  );
  if (!inBrowser) return <Skeleton className="h-[32rem] rounded-card" />;
  const extract = parsePlanExtract(readStorage(PLAN_EXTRACT_STORAGE_KEY));
  if (!extract) {
    return (
      <Card className="p-6">
        <h2 className="text-lg font-semibold">Primero, el plano</h2>
        <p className="mt-2 text-[0.9375rem] leading-relaxed text-muted-foreground">
          El presupuesto sale de lo medido en un plano. Abre la medición sobre plano, sube tu DXF (o prueba con un ejemplo) y pulsa «Hacer el presupuesto».
        </p>
        <Link href="/planos" className="mt-4 inline-flex min-h-12 items-center rounded-control bg-primary px-5 font-semibold text-primary-foreground shadow-card hover:bg-primary-hover">
          Ir a la medición sobre plano
        </Link>
      </Card>
    );
  }
  return <Editor extract={extract} />;
}

function Editor({ extract }: { extract: PlanExtract }) {
  const [settings, setSettings] = useState<BudgetSettings>(() => parseBudgetSettings(readStorage(BUDGET_STORAGE_KEY)));
  const [issuer] = useState(() => parseDossier(readStorage(DOCUMENTS_DRAFT_KEY) ?? "")?.installer.company.trim() || undefined);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const branding = usePdfBranding();
  const budget = useMemo(() => buildBudget(extract, settings), [extract, settings]);

  // Los precios propios se guardan en el dispositivo
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        window.localStorage.setItem(BUDGET_STORAGE_KEY, JSON.stringify(settings));
      } catch {
        // Sin sitio o en modo privado: se sigue sin guardar
      }
    }, 400);
    return () => window.clearTimeout(timer);
  }, [settings]);

  const change = (recipe: (draft: BudgetSettings) => void) =>
    setSettings((current) => {
      const next = structuredClone(current);
      recipe(next);
      return next;
    });

  const setPrice = (id: string, value: number | null) =>
    change((draft) => {
      if (value === null) delete draft.prices[id];
      else draft.prices[id] = value;
    });
  const setQuantity = (line: BudgetLine, value: number | null) =>
    change((draft) => {
      // Las cantidades cambiadas valen solo para este plano
      if (draft.quantitiesFor !== extract.createdAt) {
        draft.quantities = {};
        draft.quantitiesFor = extract.createdAt;
      }
      if (value === null) delete draft.quantities[line.id];
      else draft.quantities[line.id] = value;
    });
  const isExtra = (id: string) => settings.extras.some((extra) => extra.id === id);

  const fileBase = `presupuesto-${(settings.reference || extract.unitName)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")}`;

  const downloadPdf = async () => {
    setError(null);
    setSaving(true);
    try {
      // La librería de PDF pesa mucho: se descarga al pedir el PDF, no al abrir la página.
      const { budgetPdf } = await import("@/lib/presupuesto/pdf");
      const bytes = await budgetPdf({ budget, settings, extract, date: new Date(), issuer, branding });
      await saveFile(`${fileBase}.pdf`, new Blob([bytes as BlobPart], { type: "application/pdf" }));
    } catch (cause) {
      setError(cause instanceof SaveError ? cause.message : "No se ha podido preparar el PDF.");
    } finally {
      setSaving(false);
    }
  };

  const downloadCsv = async () => {
    setError(null);
    const rows: string[][] = [["Capítulo", "Descripción", "Cantidad", "Unidad", "Precio (€)", "Importe (€)"]];
    for (const line of budget.lines) rows.push([BUDGET_CHAPTER_NAMES[line.chapter], line.description, csvNumber(line.quantity, 2), line.unit, csvNumber(line.price), csvNumber(line.amount)]);
    rows.push([], ["", "Base imponible", "", "", "", csvNumber(budget.subtotal)], ["", `IVA (${budget.vatPercent} %)`, "", "", "", csvNumber(budget.vat)], ["", "Total", "", "", "", csvNumber(budget.total)]);
    try {
      await saveFile(`${fileBase}.csv`, new Blob([toCsvText(rows)], { type: "text/csv;charset=utf-8" }));
    } catch (cause) {
      setError(cause instanceof SaveError ? cause.message : "No se ha podido guardar la hoja de cálculo.");
    }
  };

  const customised = Object.keys(settings.prices).length;

  return (
    <div className="space-y-5">
      <Notice title={`Plano: ${extract.unitName}`}>
        {extract.files.join(", ")} · {formatNumber(extract.areaM2, 2)} m² · {extract.circuits.length} circuitos
        {extract.copies > 1 ? ` · se repite ${extract.copies} veces (el presupuesto es de una)` : ""}. Las cantidades salen del plano con un margen del{" "}
        {formatNumber(extract.marginPercent, 0)} %; puedes cambiarlas. Los precios de partida son orientativos y sin IVA: pon los tuyos y se guardarán en este dispositivo.{" "}
        <Link href="/planos" className="font-semibold text-primary-text underline underline-offset-2">
          Cambiar de plano
        </Link>
      </Notice>

      <Card className="p-4 sm:p-6">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <TextInput label="Cliente" value={settings.client} onChange={(value) => change((draft) => void (draft.client = value))} placeholder="Nombre del cliente" />
          <TextInput label="Obra" value={settings.site} onChange={(value) => change((draft) => void (draft.site = value))} placeholder={extract.unitName} />
          <TextInput label="Referencia" value={settings.reference} onChange={(value) => change((draft) => void (draft.reference = value))} placeholder="P-2026-001" />
          <div className="grid grid-cols-2 gap-3">
            <NumberInput label="IVA" unit="%" value={settings.vatPercent} onChange={(value) => change((draft) => void (draft.vatPercent = Math.min(100, Math.max(0, value ?? 0))))} />
            <NumberInput label="Validez" unit="días" value={settings.validityDays} onChange={(value) => change((draft) => void (draft.validityDays = Math.max(1, Math.round(value ?? 30))))} />
          </div>
        </div>
        <p className="mt-2 text-xs leading-snug text-muted-foreground">
          El IVA general es el 21 %. En reformas de vivienda puede aplicarse el 10 % si se cumplen las condiciones de la Ley del IVA (art. 91): compruébalo con tu asesor.
        </p>
      </Card>

      {budget.chapters.map(({ chapter, amount }) => (
        <Card key={chapter} className="overflow-hidden p-4 sm:p-6">
          <div className="mb-3 flex items-baseline justify-between gap-3">
            <h2 className="label-instrument text-muted-foreground">{BUDGET_CHAPTER_NAMES[chapter]}</h2>
            <span className="font-mono text-sm font-semibold whitespace-nowrap">{euros(amount)}</span>
          </div>
          {/* En el móvil cada partida ocupa dos filas: la descripción y, debajo, cantidad, precio e importe */}
          <div className="-mx-4 border-t border-border sm:-mx-6" role="table" aria-label={BUDGET_CHAPTER_NAMES[chapter]}>
            <div role="row" className="hidden grid-cols-[minmax(0,1fr)_7rem_7rem_7rem] gap-3 border-b border-border bg-muted/60 px-6 py-2 text-xs text-muted-foreground sm:grid">
              <span role="columnheader">Partida</span>
              <span role="columnheader" className="text-right">Cantidad</span>
              <span role="columnheader" className="text-right">Precio</span>
              <span role="columnheader" className="text-right">Importe</span>
            </div>
            {budget.lines
              .filter((line) => line.chapter === chapter)
              .map((line) => (
                <div
                  key={line.id}
                  role="row"
                  data-line={line.id}
                  className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)] items-center gap-x-3 gap-y-2 border-b border-border px-4 py-2.5 last:border-b-0 sm:grid-cols-[minmax(0,1fr)_7rem_7rem_7rem] sm:px-6"
                >
                  <div role="cell" className="col-span-3 sm:col-span-1">
                    {isExtra(line.id) ? (
                      <TextInput
                        hideLabel
                        label="Descripción"
                        value={line.description}
                        onChange={(value) => change((draft) => void (draft.extras.find((extra) => extra.id === line.id)!.description = value))}
                      />
                    ) : (
                      <>
                        <span className="text-sm font-medium">{line.description}</span>
                        {line.origin ? <span className="block text-xs text-muted-foreground">{line.origin}</span> : null}
                      </>
                    )}
                  </div>
                  <div role="cell">
                    <NumberInput
                      hideLabel
                      label={`Cantidad (${line.unit})`}
                      unit={line.unit}
                      value={line.quantity}
                      onChange={(value) =>
                        isExtra(line.id) ? change((draft) => void (draft.extras.find((extra) => extra.id === line.id)!.quantity = Math.max(0, value ?? 0))) : setQuantity(line, value)
                      }
                    />
                  </div>
                  <div role="cell">
                    <NumberInput
                      hideLabel
                      label="Precio"
                      unit="€"
                      value={line.price}
                      onChange={(value) => (isExtra(line.id) ? change((draft) => void (draft.extras.find((extra) => extra.id === line.id)!.price = Math.max(0, value ?? 0))) : setPrice(line.id, value))}
                    />
                  </div>
                  <div role="cell" className="flex items-center justify-end gap-1 text-right font-mono text-sm">
                    {euros(line.amount)}
                    {isExtra(line.id) ? (
                      <button
                        type="button"
                        aria-label="Quitar partida"
                        onClick={() => change((draft) => void (draft.extras = draft.extras.filter((extra) => extra.id !== line.id)))}
                        className="rounded-control p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                      >
                        <Trash2 className="size-4" aria-hidden />
                      </button>
                    ) : null}
                  </div>
                </div>
              ))}
          </div>
        </Card>
      ))}

      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          size="compact"
          onClick={() =>
            change((draft) => {
              draft.extras.push({ id: `extra-${Date.now().toString(36)}`, description: "Partida nueva", unit: "ud", quantity: 1, price: 0 });
            })
          }
        >
          <Plus aria-hidden />
          Añadir partida
        </Button>
        {customised > 0 ? (
          <Button variant="ghost" size="compact" onClick={() => change((draft) => void (draft.prices = {}))}>
            <RotateCcw aria-hidden />
            Volver a los precios de partida ({customised})
          </Button>
        ) : null}
      </div>

      <Card className="p-4 sm:p-6">
        <dl className="ml-auto grid max-w-sm grid-cols-[1fr_auto] gap-x-6 gap-y-1.5 text-[0.9375rem]">
          <dt className="text-muted-foreground">Base imponible</dt>
          <dd className="text-right font-mono">{euros(budget.subtotal)}</dd>
          <dt className="text-muted-foreground">IVA ({formatNumber(budget.vatPercent, Number.isInteger(budget.vatPercent) ? 0 : 1)} %)</dt>
          <dd className="text-right font-mono">{euros(budget.vat)}</dd>
          <dt className="border-t border-border pt-1.5 font-semibold">Total</dt>
          <dd data-total className="border-t border-border pt-1.5 text-right font-mono text-lg font-semibold">
            {euros(budget.total)}
          </dd>
        </dl>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <Button variant="outline" onClick={downloadCsv}>
            <FileSpreadsheet aria-hidden />
            Hoja de cálculo
          </Button>
          <Button variant="accent" onClick={downloadPdf} loading={saving}>
            <FileDown aria-hidden />
            Descargar PDF
          </Button>
        </div>
        {error ? (
          <Notice tone="warn" className="mt-4">
            {error}
          </Notice>
        ) : null}
      </Card>
      <p className="text-sm leading-relaxed text-muted-foreground">
        Las cantidades dependen de lo dibujado en el plano y los precios son los tuyos o los de partida de la herramienta, que no salen de ningún catálogo. Revisa el presupuesto antes de enviarlo.
        {hasLetterhead(branding)
          ? ` En el PDF salen los datos de tu empresa${branding.own && branding.brand?.logo ? " y tu logo" : ""}, guardados en tu cuenta.`
          : issuer
            ? ` En el PDF figura la empresa «${issuer}», tomada de la memoria técnica.`
            : " Si guardas los datos de tu empresa en tu cuenta, saldrán también en el PDF."}
      </p>
    </div>
  );
}
