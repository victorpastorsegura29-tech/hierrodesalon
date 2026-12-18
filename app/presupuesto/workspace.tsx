"use client";

// Presupuestos: partidas por capítulos con los precios del usuario, partidas
// escritas a mano, IVA y descarga en PDF y en hoja de cálculo. Las cantidades
// salen del último plano medido en /planos o, sin plano, se escriben a mano.
// Cada presupuesto se guarda solo en este dispositivo y, si el plan lo
// permite, también en la cuenta.

import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { FileDown, FileSpreadsheet, Plus, RotateCcw, Trash2 } from "lucide-react";
import { Notice } from "@/components/calculadora/notice";
import { usePdfBranding } from "@/components/marca/use-pdf-branding";
import { LocalSaveNotice } from "@/components/nube/local-save-notice";
import { OtherAccountNotice, SyncNote, type SyncWords } from "@/components/nube/sync-note";
import { useListSync } from "@/components/nube/use-list-sync";
import { useTariff } from "@/components/presupuesto/use-tariff";
import { ProjectSelect } from "@/components/proyectos/project-select";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { NumberInput, TextInput } from "@/app/documentos/campos";
import { SaveError, saveFile } from "@/app/documentos/descargar";
import { csvNumber, toCsvText } from "@/app/planos/descargar";
import { todayIso } from "@/lib/agenda/fechas";
import { saveLocal, type LocalSaveProblem } from "@/lib/dispositivo/guardar";
import { DOSSIER_DRAFT_KEY, parseDossier } from "@/lib/documentos/expediente";
import { formatNumber } from "@/lib/formato";
import { hasLetterhead } from "@/lib/marca/pdf";
import { stamp } from "@/lib/nube/api";
import { isoAt } from "@/lib/nube/fusion";
import { LIST_SYNC_EVENT, noteDeletion, type ListSyncDetail } from "@/lib/nube/listas";
import { parsePlanExtract, PLAN_EXTRACT_STORAGE_KEY } from "@/lib/planos/extracto";
import {
  BUDGET_DETAILS_KEY,
  budgetForPlan,
  budgetFromLegacy,
  budgetTitle,
  initialBudget,
  isTouched,
  newBudget,
  OPEN_BUDGET_KEY,
  parseBudgetDetails,
  parseSavedBudgets,
  SAVED_BUDGETS_KEY,
  SEEN_EXTRACT_KEY,
  upsertBudget,
  withDossierDetails,
  withTotal,
  type SavedBudget,
} from "@/lib/presupuesto/guardados";
import { savedBudgetsAdapter } from "@/lib/presupuesto/nube";
import { BUDGET_STORAGE_KEY, BUDGET_UNITS, budgetChapterName, buildBudget, type BudgetLine, type BudgetUnit, type ExtraLine } from "@/lib/presupuesto/presupuesto";
import { readTariff, type Prices } from "@/lib/presupuesto/tarifa";
import { projectsSnapshot } from "@/lib/proyectos/almacen";
import { isProjectId, type ProjectSummary } from "@/lib/proyectos/proyectos";

/** Borrador de /documentos: de ahí se toma el nombre de la empresa instaladora. */
const DOCUMENTS_DRAFT_KEY = DOSSIER_DRAFT_KEY;

const WORDS: SyncWords = { thisOne: "Este presupuesto", saved: "guardado", alone: "solo", it: "lo", all: "los presupuestos", adopt: "Pasarlos a mi cuenta" };

const UNIT_NAMES: Record<BudgetUnit, string> = { ud: "Unidades", m: "Metros", h: "Horas" };

const euros = (value: number) => `${formatNumber(value, 2)} €`;
const day = (iso: string) => iso.split("-").reverse().join("/");

const noSubscription = () => () => {};

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): boolean {
  try {
    window.localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export function BudgetWorkspace() {
  const inBrowser = useSyncExternalStore(
    noSubscription,
    () => true,
    () => false,
  );
  if (!inBrowser) return <Skeleton className="h-[32rem] rounded-card" />;
  return <Editor />;
}

function loadList(): SavedBudget[] {
  return parseSavedBudgets(readStorage(SAVED_BUDGETS_KEY));
}

interface Start {
  list: SavedBudget[];
  budget: SavedBudget;
  /** El presupuesto a medias de la versión antigua (de antes de la lista), si se acaba de pasar a la lista. */
  legacy: SavedBudget | null;
  /** Sale de un plano recién medido: aún no se ha tocado. */
  fromNewPlan: boolean;
  /** Fecha del resumen del plano que hay en el dispositivo, para apuntarlo como ya usado. */
  extractAt: string | null;
}

/** Lo que hay al abrir la página. Solo lee: lo que haya que apuntar se apunta después, ya con la página puesta. */
function loadStart(prices: Prices): Start {
  const today = todayIso();
  const now = new Date().toISOString();
  const extract = parsePlanExtract(readStorage(PLAN_EXTRACT_STORAGE_KEY));
  let list = loadList();
  let legacy: SavedBudget | null = null;
  if (readStorage(SAVED_BUDGETS_KEY) === null) {
    // Primera vez con la lista: se conserva el presupuesto que hubiera a medias
    legacy = budgetFromLegacy(readStorage(BUDGET_STORAGE_KEY), extract, today, now);
    if (legacy) list = [legacy];
  }
  const params = new URLSearchParams(window.location.search);
  const project = params.get("proyecto");
  const projectId = project && isProjectId(project) ? project : null;
  // Desde /documentos («Abrir el presupuesto»): el presupuesto de ese plano, con el cliente y la obra del expediente
  const details = parseBudgetDetails(readStorage(BUDGET_DETAILS_KEY));
  const forPlan = details ? budgetForPlan(list, details.extractAt) : undefined;
  const initial = initialBudget({
    list,
    extract,
    // Si ese plano aún no tiene presupuesto (o se borró), se hace aunque el plano ya se hubiera usado
    seenExtract: details && !forPlan && extract?.createdAt === details.extractAt ? null : readStorage(SEEN_EXTRACT_KEY),
    openId: params.get("abrir") ?? forPlan?.id ?? null,
    lastOpenId: readStorage(OPEN_BUDGET_KEY),
    projectId,
    prices,
    today,
    now,
  });
  let { budget } = initial;
  if (projectId && budget.projectId === projectId && !list.some((item) => item.id === budget.id)) {
    // Nuevo para un proyecto: empieza con su cliente y su dirección
    const summary = projectsSnapshot().list?.find((item) => item.id === projectId);
    if (summary) budget = { ...budget, settings: { ...budget.settings, client: summary.client, site: summary.address } };
  }
  const detailed = withDossierDetails(budget, details);
  // Uno ya guardado que cambia se marca como cambiado ahora, para que llegue a la cuenta
  if (detailed !== budget) budget = list.some((item) => item.id === budget.id) ? { ...detailed, updatedAt: stamp(budget.updatedAt) } : detailed;
  return { list, budget, legacy, fromNewPlan: initial.fromNewPlan, extractAt: extract?.createdAt ?? null };
}

function Editor() {
  const [start] = useState(() => loadStart(readTariff()));
  const [list, setList] = useState<SavedBudget[]>(start.list);
  const [budget, setBudget] = useState<SavedBudget>(start.budget);
  // Si llegan de la cuenta los precios propios y el presupuesto recién sacado del plano está sin tocar, los toma
  const pristine = useRef(false);
  const onTariff = useCallback((prices: Prices) => {
    if (!pristine.current) return;
    setBudget((current) => ({ ...current, settings: { ...current.settings, prices: { ...prices } }, updatedAt: stamp(current.updatedAt) }));
  }, []);
  const tariff = useTariff(onTariff);
  const [issuer] = useState(() => parseDossier(readStorage(DOCUMENTS_DRAFT_KEY) ?? "")?.installer.company.trim() || undefined);
  const [error, setError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<LocalSaveProblem | null>(null);
  const [saving, setSaving] = useState(false);
  const listId = useId();
  const sync = useListSync(savedBudgetsAdapter);
  const branding = usePdfBranding(sync.inPaidProject(budget));
  const { changed: syncChanged } = sync;
  const { settings, extract } = budget;
  const manual = extract === null;
  const totals = useMemo(() => buildBudget(extract, settings), [extract, settings]);

  useEffect(() => {
    // El presupuesto de la versión antigua se guarda ya en la lista, aunque se abra otro:
    // si no, al guardar el otro se perdería
    if (start.legacy && readStorage(SAVED_BUDGETS_KEY) === null && saveLocal(SAVED_BUDGETS_KEY, JSON.stringify(start.list)) === null) {
      syncChanged(start.legacy);
    }
  }, [start, syncChanged]);

  useEffect(() => {
    pristine.current = start.fromNewPlan;
    // El plano que hay en el dispositivo ya tiene su presupuesto: no se vuelve a crear otro al entrar
    if (start.extractAt) writeStorage(SEEN_EXTRACT_KEY, start.extractAt);
    // Los datos del expediente ya se han puesto: recargar no los vuelve a poner
    try {
      window.localStorage.removeItem(BUDGET_DETAILS_KEY);
    } catch {
      // Nada que quitar
    }
  }, [start]);

  // Se guarda solo, un momento después de cada cambio
  useEffect(() => {
    const timer = window.setTimeout(() => {
      // Uno nuevo a mano y sin tocar no se guarda: no hay nada en él
      if (!isTouched(budget)) return;
      const next = upsertBudget(loadList(), withTotal(budget));
      const problem = saveLocal(SAVED_BUDGETS_KEY, JSON.stringify(next));
      setSaveError(problem);
      if (problem !== null) return;
      writeStorage(OPEN_BUDGET_KEY, budget.id);
      setList(next);
      syncChanged(budget);
    }, 400);
    return () => window.clearTimeout(timer);
  }, [budget, syncChanged]);

  // Lo que llega de la cuenta (otro dispositivo): se vuelve a leer la lista y, si toca al presupuesto abierto, se cambia
  useEffect(() => {
    const onSync = (event: Event) => {
      const detail = (event as CustomEvent<ListSyncDetail>).detail;
      if (detail?.kind !== "presupuesto") return;
      const next = loadList();
      setList(next);
      setBudget((current) => {
        if (detail.removed.includes(current.id)) return next[0] ?? newBudget(null, tariff.prices, todayIso(), new Date().toISOString());
        if (!detail.updated.includes(current.id)) return current;
        const stored = next.find((item) => item.id === current.id);
        return stored && isoAt(stored.updatedAt) > isoAt(current.updatedAt) ? stored : current;
      });
    };
    window.addEventListener(LIST_SYNC_EVENT, onSync);
    return () => window.removeEventListener(LIST_SYNC_EVENT, onSync);
  }, [tariff.prices]);

  const change = (recipe: (draft: SavedBudget) => void) => {
    pristine.current = false;
    setBudget((current) => {
      const next = structuredClone(current);
      recipe(next);
      next.updatedAt = stamp(current.updatedAt);
      return next;
    });
  };
  const changeExtra = (id: string, recipe: (extra: ExtraLine) => void) =>
    change((draft) => {
      const extra = draft.settings.extras.find((item) => item.id === id);
      if (extra) recipe(extra);
    });

  const setPrice = (id: string, value: number | null) => {
    change((draft) => {
      if (value === null) delete draft.settings.prices[id];
      else draft.settings.prices[id] = value;
    });
    // El precio queda también como propio, para los presupuestos siguientes
    const next = { ...tariff.prices };
    if (value === null) delete next[id];
    else next[id] = value;
    tariff.save(next);
  };
  const setQuantity = (line: BudgetLine, value: number | null) =>
    change((draft) => {
      // Las cantidades cambiadas son siempre las del plano de este presupuesto
      draft.settings.quantitiesFor = draft.extract?.createdAt ?? "";
      if (value === null) delete draft.settings.quantities[line.id];
      else draft.settings.quantities[line.id] = value;
    });
  const resetPrices = () => {
    change((draft) => void (draft.settings.prices = {}));
    tariff.save({});
  };
  const isExtra = (id: string) => settings.extras.some((extra) => extra.id === id);

  const open = (next: SavedBudget) => {
    pristine.current = false;
    setError(null);
    setBudget(next);
    if (isTouched(next)) writeStorage(OPEN_BUDGET_KEY, next.id);
  };
  const startNew = () => open(newBudget(null, tariff.prices, todayIso(), new Date().toISOString()));
  const remove = () => {
    const next = loadList().filter((item) => item.id !== budget.id);
    writeStorage(SAVED_BUDGETS_KEY, JSON.stringify(next));
    // Si estaba en la cuenta, se borra también de allí y de los demás dispositivos
    noteDeletion("presupuesto", budget.id, budget.updatedAt);
    syncChanged();
    setList(next);
    open(next[0] ?? newBudget(null, tariff.prices, todayIso(), new Date().toISOString()));
  };

  const pickProject = (project: ProjectSummary | null) =>
    change((draft) => {
      draft.projectId = project?.id ?? null;
      if (project) {
        draft.settings.client ||= project.client;
        draft.settings.site ||= project.address;
      }
    });

  const fileBase = `presupuesto-${
    (settings.reference || settings.site || settings.client || extract?.unitName || "")
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || budget.date
  }`;

  const downloadPdf = async () => {
    setError(null);
    setSaving(true);
    try {
      // La librería de PDF pesa mucho: se descarga al pedir el PDF, no al abrir la página.
      const { budgetPdf } = await import("@/lib/presupuesto/pdf");
      const bytes = await budgetPdf({ budget: totals, settings, extract, date: new Date(`${budget.date}T12:00:00`), issuer, branding });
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
    for (const line of totals.lines) rows.push([budgetChapterName(line.chapter, manual), line.description, csvNumber(line.quantity, 2), line.unit, csvNumber(line.price), csvNumber(line.amount)]);
    rows.push([], ["", "Base imponible", "", "", "", csvNumber(totals.subtotal)], ["", `IVA (${totals.vatPercent} %)`, "", "", "", csvNumber(totals.vat)], ["", "Total", "", "", "", csvNumber(totals.total)]);
    try {
      await saveFile(`${fileBase}.csv`, new Blob([toCsvText(rows)], { type: "text/csv;charset=utf-8" }));
    } catch (cause) {
      setError(cause instanceof SaveError ? cause.message : "No se ha podido guardar la hoja de cálculo.");
    }
  };

  const addLine = () =>
    change((draft) => {
      draft.settings.extras.push({ id: `extra-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`, description: manual ? "" : "Partida nueva", unit: "ud", quantity: 1, price: 0 });
    });

  const customised = Object.keys(settings.prices).length;
  const saved = list.some((item) => item.id === budget.id);
  const empty = totals.lines.length === 0;
  const otherAccount = { ...sync, adopt: () => (sync.adopt(), tariff.adopt()) };

  return (
    <div className="space-y-5">
      <LocalSaveNotice problem={saveError} />
      <OtherAccountNotice sync={otherAccount} words={WORDS} />

      {/* Presupuestos guardados */}
      <div className="flex flex-wrap items-end gap-3">
        {list.length > 0 ? (
          <div className="grid min-w-0 flex-1 basis-60 gap-1">
            <label htmlFor={listId} className="text-[0.8125rem] font-medium text-muted-foreground">
              Presupuestos guardados
            </label>
            <select
              id={listId}
              value={budget.id}
              onChange={(event) => {
                const found = list.find((item) => item.id === event.target.value);
                if (found) open(found);
              }}
              className="h-11 rounded-control border-[1.5px] border-input bg-card px-3 text-[0.9375rem] font-medium text-foreground"
            >
              {saved ? null : <option value={budget.id}>Presupuesto nuevo</option>}
              {list.map((item) => (
                <option key={item.id} value={item.id}>
                  {day(item.date)} · {budgetTitle(item)} · {euros(item.total)}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        <Button variant="outline" size="compact" onClick={startNew}>
          <Plus aria-hidden />
          Nuevo presupuesto
        </Button>
      </div>

      {extract ? (
        <Notice title={`Plano: ${extract.unitName}`}>
          {extract.files.join(", ")} · {formatNumber(extract.areaM2, 2)} m² · {extract.circuits.length} circuitos
          {extract.copies > 1 ? ` · se repite ${extract.copies} veces (el presupuesto es de una)` : ""}. Las cantidades salen del plano con un margen del{" "}
          {formatNumber(extract.marginPercent, 0)} %; puedes cambiarlas. Los precios de partida son orientativos y sin IVA: pon los tuyos y valdrán también para los
          presupuestos siguientes.{" "}
          <Link href="/planos" className="font-semibold text-primary-text underline underline-offset-2">
            Medir otro plano
          </Link>
        </Notice>
      ) : (
        <Notice title="Presupuesto a mano">
          Escribe tus partidas con «Añadir partida»: descripción, cantidad y precio sin IVA. Si mides un plano, las partidas de cable, tubo, mecanismos y cuadro salen
          solas con sus metros.{" "}
          <Link href="/planos" className="font-semibold text-primary-text underline underline-offset-2">
            Medir un plano
          </Link>
        </Notice>
      )}

      <Card className="p-4 sm:p-6">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <TextInput label="Cliente" value={settings.client} onChange={(value) => change((draft) => void (draft.settings.client = value))} placeholder="Nombre del cliente" />
          <TextInput label="Obra" value={settings.site} onChange={(value) => change((draft) => void (draft.settings.site = value))} placeholder={extract?.unitName ?? "Dirección o nombre de la obra"} />
          <TextInput label="Referencia" value={settings.reference} onChange={(value) => change((draft) => void (draft.settings.reference = value))} placeholder="P-2026-001" />
          <TextInput label="Fecha" type="date" value={budget.date} onChange={(value) => change((draft) => void (draft.date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : draft.date))} />
          <div className="grid grid-cols-2 gap-3">
            <NumberInput label="IVA" unit="%" value={settings.vatPercent} onChange={(value) => change((draft) => void (draft.settings.vatPercent = Math.min(100, Math.max(0, value ?? 0))))} />
            <NumberInput label="Validez" unit="días" value={settings.validityDays} onChange={(value) => change((draft) => void (draft.settings.validityDays = Math.max(1, Math.round(value ?? 30))))} />
          </div>
          {sync.signedIn ? (
            <ProjectSelect compact className="lg:col-span-2" value={budget.projectId} projects={sync.projects} loading={sync.projectsLoading} onChange={pickProject} />
          ) : null}
        </div>
        <p className="mt-2 text-xs leading-snug text-muted-foreground">
          El IVA general es el 21 %. En reformas de vivienda puede aplicarse el 10 % si se cumplen las condiciones de la Ley del IVA (art. 91): compruébalo con tu asesor.
        </p>
      </Card>

      {totals.chapters.map(({ chapter, amount }) => (
        <Card key={chapter} className="overflow-hidden p-4 sm:p-6">
          <div className="mb-3 flex items-baseline justify-between gap-3">
            <h2 className="label-instrument text-muted-foreground">{budgetChapterName(chapter, manual)}</h2>
            <span className="font-mono text-sm font-semibold whitespace-nowrap">{euros(amount)}</span>
          </div>
          {/* En el móvil cada partida ocupa dos filas: la descripción y, debajo, cantidad, precio e importe */}
          <div className="-mx-4 border-t border-border sm:-mx-6" role="table" aria-label={budgetChapterName(chapter, manual)}>
            <div role="row" className="hidden grid-cols-[minmax(0,1fr)_7rem_7rem_7rem] gap-3 border-b border-border bg-muted/60 px-6 py-2 text-xs text-muted-foreground sm:grid">
              <span role="columnheader">Partida</span>
              <span role="columnheader" className="text-right">Cantidad</span>
              <span role="columnheader" className="text-right">Precio</span>
              <span role="columnheader" className="text-right">Importe</span>
            </div>
            {totals.lines
              .filter((line) => line.chapter === chapter)
              .map((line) => (
                <div
                  key={`${budget.id}-${line.id}`}
                  role="row"
                  data-line={line.id}
                  className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)] items-center gap-x-3 gap-y-2 border-b border-border px-4 py-2.5 last:border-b-0 sm:grid-cols-[minmax(0,1fr)_7rem_7rem_7rem] sm:px-6"
                >
                  <div role="cell" className="col-span-3 sm:col-span-1">
                    {isExtra(line.id) ? (
                      <div className="flex gap-2">
                        <TextInput
                          hideLabel
                          className="min-w-0 flex-1"
                          label="Descripción"
                          placeholder="Qué se presupuesta"
                          value={line.description}
                          onChange={(value) => changeExtra(line.id, (extra) => void (extra.description = value))}
                        />
                        <label className="shrink-0">
                          <span className="sr-only">Se mide en</span>
                          <select
                            value={line.unit}
                            onChange={(event) => changeExtra(line.id, (extra) => void (extra.unit = event.target.value as BudgetUnit))}
                            className="h-11 rounded-control border-[1.5px] border-input bg-card px-2 text-[0.9375rem] font-medium text-foreground"
                          >
                            {BUDGET_UNITS.map((unit) => (
                              <option key={unit} value={unit}>
                                {UNIT_NAMES[unit]}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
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
                      onChange={(value) => (isExtra(line.id) ? changeExtra(line.id, (extra) => void (extra.quantity = Math.max(0, value ?? 0))) : setQuantity(line, value))}
                    />
                  </div>
                  <div role="cell">
                    <NumberInput
                      hideLabel
                      label="Precio"
                      unit="€"
                      value={line.price}
                      onChange={(value) => (isExtra(line.id) ? changeExtra(line.id, (extra) => void (extra.price = Math.max(0, value ?? 0))) : setPrice(line.id, value))}
                    />
                  </div>
                  <div role="cell" className="flex items-center justify-end gap-1 text-right font-mono text-sm">
                    {euros(line.amount)}
                    {isExtra(line.id) ? (
                      <button
                        type="button"
                        aria-label={`Quitar la partida ${line.description || "sin nombre"}`}
                        onClick={() => change((draft) => void (draft.settings.extras = draft.settings.extras.filter((extra) => extra.id !== line.id)))}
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

      {empty ? (
        <div className="rounded-card border border-dashed border-border bg-card p-6">
          <p className="text-[0.9375rem] font-semibold text-foreground">Aún no hay partidas</p>
          <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">Añade la primera: por ejemplo, «Instalación de punto de luz», 4 unidades a tu precio.</p>
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <Button variant={empty ? "primary" : "outline"} size="compact" onClick={addLine}>
          <Plus aria-hidden />
          Añadir partida
        </Button>
        {customised > 0 && !manual ? (
          <Button variant="ghost" size="compact" onClick={resetPrices}>
            <RotateCcw aria-hidden />
            Volver a los precios de partida ({customised})
          </Button>
        ) : null}
      </div>

      <Card className="p-4 sm:p-6">
        <dl className="ml-auto grid max-w-sm grid-cols-[1fr_auto] gap-x-6 gap-y-1.5 text-[0.9375rem]">
          <dt className="text-muted-foreground">Base imponible</dt>
          <dd className="text-right font-mono">{euros(totals.subtotal)}</dd>
          <dt className="text-muted-foreground">IVA ({formatNumber(totals.vatPercent, Number.isInteger(totals.vatPercent) ? 0 : 1)} %)</dt>
          <dd className="text-right font-mono">{euros(totals.vat)}</dd>
          <dt className="border-t border-border pt-1.5 font-semibold">Total</dt>
          <dd data-total className="border-t border-border pt-1.5 text-right font-mono text-lg font-semibold">
            {euros(totals.total)}
          </dd>
        </dl>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          {saved ? (
            <Button variant="ghost" onClick={remove}>
              <Trash2 aria-hidden />
              Borrar este presupuesto
            </Button>
          ) : null}
          <Button variant="outline" onClick={downloadCsv} disabled={empty}>
            <FileSpreadsheet aria-hidden />
            Hoja de cálculo
          </Button>
          <Button variant="accent" onClick={downloadPdf} loading={saving} disabled={empty}>
            <FileDown aria-hidden />
            Descargar PDF
          </Button>
        </div>
        {isTouched(budget) && saveError === null ? (
          <SyncNote sync={sync} item={budget} words={WORDS} unsaved={list.find((item) => item.id === budget.id)?.updatedAt !== budget.updatedAt} className="mt-4 justify-end" />
        ) : null}
        {error ? (
          <Notice tone="warn" className="mt-4">
            {error}
          </Notice>
        ) : null}
      </Card>
      <p className="text-sm leading-relaxed text-muted-foreground">
        {manual
          ? "Los precios y las cantidades son los que tú escribes. Revisa el presupuesto antes de enviarlo."
          : "Las cantidades dependen de lo dibujado en el plano y los precios son los tuyos o los de partida de la herramienta, que no salen de ningún catálogo. Revisa el presupuesto antes de enviarlo."}
        {hasLetterhead(branding)
          ? ` En el PDF salen los datos de tu empresa${branding.own && branding.brand?.logo ? " y tu logo" : ""}, guardados en tu cuenta.`
          : issuer
            ? ` En el PDF figura la empresa «${issuer}», tomada de la memoria técnica.`
            : " Si guardas los datos de tu empresa en tu cuenta, saldrán también en el PDF."}
      </p>
    </div>
  );
}
