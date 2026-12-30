"use client";

// Presupuestos: partidas por capítulos con los precios del usuario, partidas
// escritas a mano o elegidas de su catálogo, IVA y descarga en PDF y en hoja
// de cálculo. Las cantidades salen del último plano medido en /planos o, sin
// plano, se escriben a mano; a cada partida del plano se le puede elegir el
// material del catálogo, y la elección se recuerda para los siguientes.
// Cada presupuesto se guarda solo en este dispositivo y, si el plan lo
// permite, también en la cuenta. Lleva sus condiciones, su estado con el
// cliente y, si lo firma, su aceptación: firmado, ya no se cambia. También
// aquí: duplicar, plantillas y los costes, que solo ve el instalador.

import { useCallback, useEffect, useLayoutEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Versiones } from "@/components/nube/versiones";
import { deleteVersionsOf } from "@/lib/dispositivo/versiones";
import Link from "next/link";
import { BookOpen, Copy, FileDown, FileSpreadsheet, LayoutTemplate, PackageSearch, Plus, RotateCcw, Trash2 } from "lucide-react";
import { Notice } from "@/components/calculadora/notice";
import { SendButton } from "@/components/compartir/send-button";
import { usePdfBranding } from "@/components/marca/use-pdf-branding";
import { LocalSaveNotice } from "@/components/nube/local-save-notice";
import { OtherAccountNotice, SyncNote, type SyncWords } from "@/components/nube/sync-note";
import { useListSync } from "@/components/nube/use-list-sync";
import { BudgetAcceptanceCard } from "@/components/presupuesto/acceptance";
import { CatalogPicker } from "@/components/presupuesto/catalog-picker";
import { BudgetConditions } from "@/components/presupuesto/conditions";
import { BudgetCostsCard } from "@/components/presupuesto/costs";
import { BudgetTemplates } from "@/components/presupuesto/templates";
import { useTariff, type BudgetStart } from "@/components/presupuesto/use-tariff";
import { ProjectSelect } from "@/components/proyectos/project-select";
import { Button, buttonVariants } from "@/components/ui/button";
import { DeleteButton } from "@/components/ui/delete-button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { NumberInput, TextInput } from "@/app/documentos/campos";
import { SaveError, saveFile } from "@/app/documentos/descargar";
import { csvNumber, toCsvText } from "@/app/planos/descargar";
import { loadAgenda } from "@/lib/agenda/almacen";
import { todayIso } from "@/lib/agenda/fechas";
import { countError } from "@/lib/medida/cliente";
import { browserStorage } from "@/lib/obras/agenda-obras";
import { agendaChoiceFor, budgetClientFromAgenda } from "@/lib/obras/obra";
import { useDropParam } from "@/components/obras/use-drop-param";
import { BudgetClientTools } from "@/components/obras/budget-client";
import { pdfFile } from "@/lib/compartir/archivo";
import { budgetShareText } from "@/lib/compartir/textos";
import { saveLocal, type LocalSaveProblem } from "@/lib/dispositivo/guardar";
import { DOSSIER_DRAFT_KEY, parseDossier } from "@/lib/documentos/expediente";
import { formatNumber } from "@/lib/formato";
import { shownDecimals } from "@/lib/presupuesto/redondeo";
import { cn } from "@/lib/utils";
import { brandTrader } from "@/lib/marca/marca";
import { hasLetterhead } from "@/lib/marca/membrete";
import { stamp } from "@/lib/nube/api";
import { isoAt } from "@/lib/nube/fusion";
import { LIST_SYNC_EVENT, noteDeletion, type ListSyncDetail } from "@/lib/nube/listas";
import { parseWorkOrders, WORK_ORDERS_STORAGE_KEY } from "@/lib/partes/partes";
import { parsePlanExtract, PLAN_EXTRACT_STORAGE_KEY } from "@/lib/planos/extracto";
import { isSigned, signBudget, statusNote, unsignBudget, withStatus } from "@/lib/presupuesto/aceptacion";
import {
  BUDGET_DETAILS_KEY,
  budgetForPlan,
  budgetFromLegacy,
  budgetTitle,
  initialBudget,
  isTouched,
  newBudget,
  onlyBudgets,
  MAX_EXTRAS,
  OPEN_BUDGET_KEY,
  parseBudgetDetails,
  parseSavedBudget,
  parseSavedBudgets,
  SAVED_BUDGETS_KEY,
  SEEN_EXTRACT_KEY,
  upsertBudget,
  withDossierDetails,
  withTotal,
  type SavedBudget,
} from "@/lib/presupuesto/guardados";
import { installerTrader, mergeTrader, missingTraderFields, parseTrader } from "@/lib/presupuesto/desistimiento";
import { savedBudgetsAdapter } from "@/lib/presupuesto/nube";
import { baseArticle, canonicalPriceId, catalogStart, findArticle, isCostPriced, lineMaterial, MAX_OWN_ARTICLES, planLineUnit, type CatalogData, type CatalogFamily } from "@/lib/presupuesto/catalogo";
import type { CatalogEntry } from "@/lib/presupuesto/entradas";
import { budgetMargin } from "@/lib/presupuesto/margen";
import { budgetFromTemplate, duplicateBudget, templateFrom, templateNamed, templatesIn, withoutClient } from "@/lib/presupuesto/plantillas";
import {
  BUDGET_STORAGE_KEY,
  BUDGET_UNITS,
  budgetChapterName,
  budgetGaps,
  buildBudget,
  defaultPrice,
  deliverableBudget,
  unitLabel,
  type BudgetLine,
  type BudgetUnit,
  type ExtraLine,
} from "@/lib/presupuesto/presupuesto";
import { readTariffData } from "@/lib/presupuesto/tarifa";
import { adoptImported } from "@/lib/presupuesto/tarifas-importadas";
import { projectsSnapshot } from "@/lib/proyectos/almacen";
import { isProjectId, type ProjectSummary } from "@/lib/proyectos/proyectos";

/** Borrador de /documentos: de ahí se toma el nombre de la empresa instaladora. */
const DOCUMENTS_DRAFT_KEY = DOSSIER_DRAFT_KEY;

const WORDS: SyncWords = { thisOne: "Este presupuesto", saved: "guardado", alone: "solo", it: "lo", all: "los presupuestos", adopt: "Pasarlos a mi cuenta" };

const UNIT_NAMES: Record<BudgetUnit, string> = { ud: "unidades", m: "metros", h: "horas", m2: "metros cuadrados", kg: "kilos" };

const EACH_UNIT: Record<BudgetUnit, string> = { ud: "cada unidad", m: "cada metro", h: "cada hora", m2: "cada metro cuadrado", kg: "cada kilo" };

const euros = (value: number) => `${formatNumber(value, 2)} €`;
const day = (iso: string) => iso.split("-").reverse().join("/");

const noSubscription = () => () => {};

/** Por dónde empieza a buscar el material de una partida del plano: su familia y, si la hay, su medida. */
function materialSearch(lineId: string): { query: string; family: CatalogFamily | undefined } {
  const canonical = canonicalPriceId(lineId);
  const family = baseArticle(canonical)?.family;
  const at = canonical.lastIndexOf(":");
  const size = at < 0 ? "" : canonical.slice(at + 1).replace(".", ",");
  const words: Record<string, string> = { rcd: "diferencial", "mech-socket": "enchufe", "mech-switch": "interruptor", "mech-cooker": "25", "box-mechanism": "caja", "box-junction": "registro" };
  return { query: words[canonical] ?? size, family };
}

/** Papelera de una partida, en dos toques: junto a los números es fácil darle sin querer y no hay «Deshacer». */
function RemoveLine({ name, onConfirm }: { name: string; onConfirm: () => void }) {
  const [armed, setArmed] = useState(false);
  return (
    <button
      type="button"
      aria-label={armed ? `Pulsa otra vez para quitar la partida ${name}` : `Quitar la partida ${name}`}
      onClick={() => (armed ? onConfirm() : setArmed(true))}
      onBlur={() => setArmed(false)}
      className={cn(
        "-mr-2 inline-flex min-h-11 min-w-11 items-center justify-center rounded-control px-2 font-sans text-sm font-semibold",
        armed ? "bg-bad-soft text-bad-text" : "text-muted-foreground hover:bg-muted hover:text-foreground",
      )}
    >
      {armed ? "¿Quitar?" : <Trash2 className="size-4" aria-hidden />}
    </button>
  );
}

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
  if (!inBrowser) {
    return (
      // La altura es la de un presupuesto vacío: si es menos, lo de debajo salta al montarlo
      <div className="min-h-[110rem] sm:min-h-[78rem]">
        <Skeleton className="h-[32rem] rounded-card" />
      </div>
    );
  }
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
function loadStart({ prices, materials, conditions }: BudgetStart): Start {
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
  // Desde la ficha de una obra: presupuesto nuevo con su cliente y su dirección
  const obra = params.get("obra");
  const choice = obra && isProjectId(obra) ? agendaChoiceFor(loadAgenda(browserStorage()).data, obra) : null;
  if (choice?.installation) {
    const fromAgenda = budgetClientFromAgenda(choice);
    const fresh = newBudget(null, prices, today, now, projectId, {}, conditions);
    const budget: SavedBudget = {
      ...fresh,
      installationId: choice.installation.id,
      settings: { ...fresh.settings, ...fromAgenda, site: fromAgenda.site ?? "" },
      // Ya lleva el cliente: se guarda aunque no se toque nada más
      updatedAt: now,
    };
    return { list, budget, legacy, fromNewPlan: false, extractAt: extract?.createdAt ?? null };
  }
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
    materials,
    conditions,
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
  const [start] = useState(() => {
    const data = readTariffData();
    return loadStart(catalogStart(data.prices, data.catalog));
  });
  const [list, setList] = useState<SavedBudget[]>(start.list);
  const [budget, setBudget] = useState<SavedBudget>(start.budget);
  // «?obra=» ya ha hecho su presupuesto: recargar no debe hacer otro
  useDropParam("obra");
  // Si llegan de la cuenta los precios propios y el presupuesto recién sacado del plano está sin tocar, los toma
  const pristine = useRef(false);
  const onTariff = useCallback(({ prices, materials, conditions }: BudgetStart) => {
    if (!pristine.current) return;
    setBudget((current) => ({
      ...current,
      settings: { ...current.settings, prices: { ...prices }, materials: current.extract ? structuredClone(materials) : {}, conditions: current.settings.conditions || conditions },
      updatedAt: stamp(current.updatedAt),
    }));
  }, []);
  const tariff = useTariff(onTariff);
  /** Buscador del catálogo abierto: para añadir partidas o para elegir el material de una partida del plano. */
  const [picker, setPicker] = useState<{ mode: "add" } | { mode: "material"; line: BudgetLine } | null>(null);
  const [catalogNote, setCatalogNote] = useState<string | null>(null);
  const [showTemplates, setShowTemplates] = useState(false);
  /** Copia recién hecha y de cuál: se avisa de que lleva los datos del otro cliente. */
  const [copied, setCopied] = useState<{ id: string; from: string } | null>(null);
  /** La empresa de la memoria técnica, para quien no la tiene en su cuenta. */
  const [dossierTrader] = useState(() => {
    return installerTrader(parseDossier(readStorage(DOCUMENTS_DRAFT_KEY) ?? "")?.installer);
  });
  const [error, setError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<LocalSaveProblem | null>(null);
  const [saving, setSaving] = useState(false);
  const listId = useId();
  const sync = useListSync(savedBudgetsAdapter);
  const branding = usePdfBranding(sync.inPaidProject(budget));
  const { changed: syncChanged } = sync;
  // Los datos de la empresa: los de la cuenta y, si falta alguno, el escrito aquí o el de la memoria técnica
  const accountTrader = brandTrader(branding.brand);
  const ownTrader = tariff.catalog.trader ?? dossierTrader;
  const trader = mergeTrader(accountTrader, ownTrader);
  const issuer = ownTrader.name.trim() || undefined;
  const { settings, extract } = budget;
  const manual = extract === null;
  const totals = useMemo(() => buildBudget(extract, settings), [extract, settings]);
  const gaps = extract ? budgetGaps(extract) : [];
  const signed = isSigned(budget);
  const budgets = useMemo(() => onlyBudgets(list), [list]);
  const templates = useMemo(() => templatesIn(list), [list]);
  // Partes que ya han salido de este presupuesto (se leen al abrirlo: se hacen en otra página)
  const orders = useMemo(() => parseWorkOrders(readStorage(WORK_ORDERS_STORAGE_KEY)).filter((order) => order.budgetId === budget.id), [budget.id]);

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
  const saveBudget = useCallback(
    (current: SavedBudget) => {
      // Uno nuevo a mano y sin tocar no se guarda: no hay nada en él
      if (!isTouched(current)) return;
      const next = upsertBudget(loadList(), withTotal(current));
      const problem = saveLocal(SAVED_BUDGETS_KEY, JSON.stringify(next));
      setSaveError(problem);
      if (problem !== null) return;
      writeStorage(OPEN_BUDGET_KEY, current.id);
      setList(next);
      syncChanged(current);
    },
    [syncChanged],
  );
  /** Cambio que aún no se ha guardado (se guarda al momento si se sale de la página antes). */
  const unsaved = useRef<SavedBudget | null>(null);
  useEffect(() => {
    // Se ha abierto otro: lo que quedara por guardar del anterior se guarda ya
    if (unsaved.current && unsaved.current.id !== budget.id) saveBudget(unsaved.current);
    unsaved.current = budget;
    const timer = window.setTimeout(() => {
      unsaved.current = null;
      saveBudget(budget);
    }, 400);
    return () => window.clearTimeout(timer);
  }, [budget, saveBudget]);
  // Antes de que aparezca la página siguiente: con useEffect, en un móvil lento, se guardaba un instante después
  useLayoutEffect(() => {
    const flush = () => {
      const pending = unsaved.current;
      unsaved.current = null;
      if (pending) saveBudget(pending);
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onVisibility);
      // Al ir a otra herramienta (o a «Tu catálogo») sin esperar
      flush();
    };
  }, [saveBudget]);

  const startPrices = tariff.start.prices;
  const startConditions = tariff.start.conditions;
  /** Presupuesto nuevo a mano, con los precios y las condiciones del instalador. */
  const blank = useCallback(() => newBudget(null, startPrices, todayIso(), new Date().toISOString(), null, {}, startConditions), [startPrices, startConditions]);

  // Lo que llega de la cuenta (otro dispositivo): se vuelve a leer la lista y, si toca al presupuesto abierto, se cambia
  useEffect(() => {
    const onSync = (event: Event) => {
      const detail = (event as CustomEvent<ListSyncDetail>).detail;
      if (detail?.kind !== "presupuesto") return;
      const next = loadList();
      setList(next);
      setBudget((current) => {
        if (detail.removed.includes(current.id)) return onlyBudgets(next)[0] ?? blank();
        if (!detail.updated.includes(current.id)) return current;
        const stored = next.find((item) => item.id === current.id);
        return stored && isoAt(stored.updatedAt) > isoAt(current.updatedAt) ? stored : current;
      });
    };
    window.addEventListener(LIST_SYNC_EVENT, onSync);
    return () => window.removeEventListener(LIST_SYNC_EVENT, onSync);
  }, [blank]);

  /** Cambia algo que el cliente no ve ni firma: el proyecto, los costes... También vale con el presupuesto firmado. */
  const changeOwn = (recipe: (draft: SavedBudget) => SavedBudget | void) => {
    pristine.current = false;
    setBudget((current) => {
      const draft = structuredClone(current);
      const next = recipe(draft) ?? draft;
      next.updatedAt = stamp(current.updatedAt);
      return next;
    });
  };
  /** Cambia el contenido del presupuesto. Firmado, no se cambia nada. */
  const change = (recipe: (draft: SavedBudget) => void) => {
    if (signed) return;
    changeOwn((draft) => (isSigned(draft) ? draft : void recipe(draft)));
  };
  const changeExtra = (id: string, recipe: (extra: ExtraLine) => void) =>
    change((draft) => {
      const extra = draft.settings.extras.find((item) => item.id === id);
      if (extra) recipe(extra);
    });

  /**
   * El precio cambiado en el presupuesto queda también en el catálogo, para
   * los siguientes; salvo si el artículo tiene precio de compra: entonces sigue
   * saliendo de la compra y el margen, y el cambio vale solo para este.
   */
  const rememberPrice = (articleId: string, value: number | null, unit?: BudgetUnit) => {
    // Lo que aquí vale cada metro no es lo que vale en el catálogo cada unidad
    if (unit && articleUnit(articleId, unit) !== unit) return;
    const own = tariff.catalog.items.find((item) => item.id === articleId);
    if (own) {
      if (own.cost !== null) return;
      tariff.saveCatalog({ ...tariff.catalog, items: tariff.catalog.items.map((item) => (item.id === own.id ? { ...item, price: value, updatedAt: stamp(item.updatedAt) } : item)) });
      return;
    }
    if (isCostPriced(articleId, tariff.prices, tariff.catalog)) return;
    const id = canonicalPriceId(articleId);
    const next = { ...tariff.prices };
    if (value === null) delete next[id];
    else next[id] = value;
    tariff.save(next);
  };

  /** Unidad de un artículo en el catálogo (`fallback` si ya no está en él). */
  const articleUnit = (catalogId: string, fallback: BudgetUnit): BudgetUnit => findArticle(catalogId, tariff.prices, tariff.catalog)?.unit ?? fallback;
  /** El artículo elegido se mide de otra forma que la partida (un rollo para una partida en metros): su precio no vale aquí. */
  const otherUnit = (line: Pick<BudgetLine, "catalogId" | "unit">): BudgetUnit | null => {
    if (!line.catalogId) return null;
    const unit = articleUnit(line.catalogId, line.unit);
    return unit === line.unit ? null : unit;
  };

  /** Precio que pone el catálogo a una partida del plano (con su material, si se le eligió). */
  const catalogLinePrice = (lineId: string, catalogId?: string): number => {
    if (catalogId) {
      const article = findArticle(catalogId, tariff.prices, tariff.catalog);
      if (article && article.origin !== "none" && article.unit === planLineUnit(lineId)) return article.price;
    }
    return startPrices[lineId] ?? defaultPrice(lineId);
  };

  /** Ni precios ni cantidades por debajo de 0: al volver a abrir, un presupuesto con uno negativo no se puede leer. */
  const notNegative = (value: number | null) => (value === null ? null : Math.max(0, value));
  const setPrice = (line: BudgetLine, typed: number | null) => {
    const value = notNegative(typed);
    change((draft) => {
      // Al vaciar el precio vuelve el del catálogo
      if (value === null) {
        delete draft.settings.prices[line.id];
        const back = catalogLinePrice(line.id, draft.settings.materials[line.id]?.catalogId);
        if (back !== defaultPrice(line.id)) draft.settings.prices[line.id] = back;
      } else draft.settings.prices[line.id] = value;
    });
    rememberPrice(line.catalogId ?? line.id, value, line.unit);
  };
  const setExtraPrice = (line: BudgetLine, typed: number | null) => {
    const value = notNegative(typed);
    changeExtra(line.id, (extra) => void (extra.price = value ?? 0));
    if (line.catalogId) rememberPrice(line.catalogId, value, line.unit);
  };
  const setQuantity = (line: BudgetLine, typed: number | null) =>
    change((draft) => {
      const value = notNegative(typed);
      // Las cantidades cambiadas son siempre las del plano de este presupuesto
      draft.settings.quantitiesFor = draft.extract?.createdAt ?? "";
      if (value === null) delete draft.settings.quantities[line.id];
      else draft.settings.quantities[line.id] = value;
    });

  /** Precio de cada partida según el catálogo de ahora (las que no salen del catálogo no están). */
  const catalogNow = new Map<string, number>();
  for (const line of totals.lines) {
    if (otherUnit(line)) continue;
    const extra = settings.extras.find((item) => item.id === line.id);
    if (extra) {
      const article = extra.catalogId ? findArticle(extra.catalogId, tariff.prices, tariff.catalog) : undefined;
      if (article && article.origin !== "none") catalogNow.set(line.id, article.price);
    } else catalogNow.set(line.id, catalogLinePrice(line.id, line.catalogId));
  }
  const outdated = totals.lines.filter((line) => catalogNow.has(line.id) && catalogNow.get(line.id) !== line.price).length;
  const applyCatalogPrices = () =>
    change((draft) => {
      for (const line of totals.lines) {
        const price = catalogNow.get(line.id);
        if (price === undefined) continue;
        const extra = draft.settings.extras.find((item) => item.id === line.id);
        if (extra) extra.price = price;
        else if (price === defaultPrice(line.id)) delete draft.settings.prices[line.id];
        else draft.settings.prices[line.id] = price;
      }
    });

  /** Pasa al catálogo propio lo elegido de una tarifa importada; devuelve el artículo del catálogo (o null si no cabe). */
  const toCatalog = (entry: CatalogEntry): { catalogId: string; catalog: CatalogData } | null => {
    if (!entry.imported) return { catalogId: entry.id, catalog: tariff.catalog };
    const adopted = adoptImported(tariff.catalog, entry.imported.item, entry.imported.tariff, stamp());
    if (!adopted) return null;
    return { catalogId: adopted.article.id, catalog: adopted.catalog };
  };

  const full = settings.extras.length >= MAX_EXTRAS;
  const fullNote = `En un presupuesto caben ${MAX_EXTRAS} partidas añadidas y este ya las tiene. Junta varias en una o sigue en otro presupuesto.`;

  const addFromCatalog = (entry: CatalogEntry) => {
    if (full) return;
    const placed = toCatalog(entry);
    if (placed && placed.catalog !== tariff.catalog) tariff.saveCatalog(placed.catalog);
    setCatalogNote(placed ? null : `Tu catálogo ya tiene ${MAX_OWN_ARTICLES} artículos: la partida se ha añadido, pero no se guarda en él. Borra los que ya no uses en «Tu catálogo».`);
    change((draft) => {
      const catalogId = placed?.catalogId;
      const existing = catalogId ? draft.settings.extras.find((extra) => extra.catalogId === catalogId && extra.unit === entry.unit) : undefined;
      // Si ya está en el presupuesto, se suma uno a esa partida
      if (existing) {
        existing.quantity += 1;
        return;
      }
      const extra: ExtraLine = {
        id: `extra-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        description: entry.description,
        unit: entry.unit,
        quantity: 1,
        price: entry.origin === "none" ? 0 : entry.price,
      };
      if (entry.chapter !== "other") extra.chapter = entry.chapter;
      if (catalogId) extra.catalogId = catalogId;
      if (entry.code) extra.code = entry.code;
      draft.settings.extras.push(extra);
    });
  };

  /** Material del catálogo para una partida del plano: cambia su descripción y su precio, y se recuerda para los siguientes. */
  const chooseMaterial = (line: BudgetLine, entry: CatalogEntry) => {
    const placed = toCatalog(entry);
    if (!placed) {
      setCatalogNote(`Tu catálogo ya tiene ${MAX_OWN_ARTICLES} artículos: borra los que ya no uses en «Tu catálogo» para poder elegir este.`);
      return;
    }
    setCatalogNote(null);
    tariff.saveCatalog({ ...placed.catalog, links: { ...placed.catalog.links, [line.id]: placed.catalogId } });
    const material = lineMaterial({ catalogId: placed.catalogId, description: entry.description, ...(entry.code ? { code: entry.code } : {}) });
    change((draft) => {
      draft.settings.materials[line.id] = material;
      if (entry.unit !== line.unit) {
        // Su precio es de otra cosa (un rollo, no un metro): se queda el de la partida y se avisa debajo de ella
        const back = startPricesWithout(line.id);
        if (back === undefined) delete draft.settings.prices[line.id];
        else draft.settings.prices[line.id] = back;
      } else if (entry.origin !== "none") draft.settings.prices[line.id] = entry.price;
    });
    setPicker(null);
  };
  /** Precio de una partida del plano sin el material elegido (el de su artículo de la lista básica). */
  const startPricesWithout = (lineId: string): number | undefined => {
    const links = { ...tariff.catalog.links };
    delete links[lineId];
    return catalogStart(tariff.prices, { ...tariff.catalog, links }).prices[lineId];
  };

  const clearMaterial = (line: BudgetLine) => {
    const links = { ...tariff.catalog.links };
    delete links[line.id];
    tariff.saveCatalog({ ...tariff.catalog, links });
    const back = startPricesWithout(line.id);
    change((draft) => {
      delete draft.settings.materials[line.id];
      if (back === undefined) delete draft.settings.prices[line.id];
      else draft.settings.prices[line.id] = back;
    });
  };

  const isExtra = (id: string) => settings.extras.some((extra) => extra.id === id);

  const open = (next: SavedBudget) => {
    pristine.current = false;
    setError(null);
    setPicker(null);
    setCopied(null);
    setBudget(next);
    if (isTouched(next)) writeStorage(OPEN_BUDGET_KEY, next.id);
  };
  const startNew = () => open(blank());
  const duplicate = () => {
    const copy = duplicateBudget(budget, todayIso(), new Date().toISOString());
    open(copy);
    setCopied({ id: copy.id, from: budgetTitle(budget) });
    window.scrollTo({ top: 0 });
  };
  const fromTemplate = (template: SavedBudget) => {
    open(budgetFromTemplate(template, startConditions, todayIso(), new Date().toISOString()));
    setShowTemplates(false);
  };
  const saveTemplate = (name: string): string | null => {
    const stored = loadList();
    const existing = templateNamed(stored, name);
    const template = templateFrom(budget, name, todayIso(), stamp(existing?.updatedAt), existing);
    const next = upsertBudget(stored, template);
    const problem = saveLocal(SAVED_BUDGETS_KEY, JSON.stringify(next));
    if (problem) return problem === "lleno" ? "No queda sitio en este dispositivo para guardar la plantilla." : "Este navegador no deja guardar (¿modo privado?).";
    setList(next);
    syncChanged(template);
    return null;
  };
  /** Quita uno de la lista (y de la cuenta y de los demás dispositivos, si estaba). */
  const drop = (item: SavedBudget): SavedBudget[] => {
    const next = loadList().filter((other) => other.id !== item.id);
    writeStorage(SAVED_BUDGETS_KEY, JSON.stringify(next));
    noteDeletion("presupuesto", item.id, item.updatedAt);
    void deleteVersionsOf(`presupuesto:${item.id}`).catch(() => {});
    syncChanged();
    setList(next);
    return next;
  };
  const remove = () => {
    // Lo borrado no se vuelve a guardar
    unsaved.current = null;
    open(onlyBudgets(drop(budget))[0] ?? blank());
  };

  const pickProject = (project: ProjectSummary | null) =>
    changeOwn((draft) => {
      draft.projectId = project?.id ?? null;
      // Firmado solo cambia a qué proyecto pertenece, no lo que firmó el cliente
      if (project && !isSigned(draft)) {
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

  // La librería de PDF pesa mucho: se descarga al pedir el PDF, no al abrir la página.
  const buildPdf = async () => {
    const { budgetPdf } = await import("@/lib/presupuesto/pdf");
    return budgetPdf({ budget: totals, settings, extract, date: new Date(`${budget.date}T12:00:00`), issuer, branding, acceptance: budget.acceptance, trader });
  };

  const downloadPdf = async () => {
    setError(null);
    setSaving(true);
    try {
      const bytes = await buildPdf();
      await saveFile(`${fileBase}.pdf`, new Blob([bytes as BlobPart], { type: "application/pdf" }));
    } catch (cause) {
      countError(cause);
      setError(cause instanceof SaveError ? cause.message : "No se ha podido preparar el PDF.");
    } finally {
      setSaving(false);
    }
  };

  const downloadCsv = async () => {
    setError(null);
    const rows: string[][] = [["Capítulo", "Descripción", "Referencia", "Cantidad", "Unidad", "Precio (€)", "Importe (€)"]];
    // En el orden de los capítulos, como en pantalla y en el PDF
    for (const line of deliverable.chapters.flatMap(({ chapter }) => deliverable.lines.filter((item) => item.chapter === chapter))) {
      rows.push([budgetChapterName(line.chapter, manual), line.description, line.code ?? "", csvNumber(line.quantity, shownDecimals(line.quantity, 2, 3)), unitLabel(line.unit), csvNumber(line.price, shownDecimals(line.price)), csvNumber(line.amount)]);
    }
    rows.push([], ["", "Base imponible", "", "", "", "", csvNumber(totals.subtotal)], ["", `IVA (${totals.vatPercent} %)`, "", "", "", "", csvNumber(totals.vat)], ["", "Total", "", "", "", "", csvNumber(totals.total)]);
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

  const saved = list.some((item) => item.id === budget.id);
  const empty = totals.lines.length === 0;
  const deliverable = deliverableBudget(totals);
  // Lo que cuesta cada hora se escribe una vez: vale para todos los presupuestos hasta que se cambie en uno
  const costs = { ...settings.costs, hourCost: settings.costs.hourCost ?? tariff.catalog.hourCost };
  const margin = budgetMargin(totals, costs, tariff.prices, tariff.catalog);
  const otherAccount = { ...sync, adopt: () => (sync.adopt(), tariff.adopt()) };

  return (
    <div className={empty ? "space-y-5" : "space-y-5 max-lg:pb-20"}>
      <LocalSaveNotice problem={saveError} />
      <OtherAccountNotice sync={otherAccount} words={WORDS} />

      {/* Presupuestos guardados */}
      <div className="flex flex-wrap items-end gap-3">
        {budgets.length > 0 ? (
          <div className="grid min-w-0 flex-1 basis-60 grid-cols-[minmax(0,1fr)] gap-1">
            <label htmlFor={listId} className="text-[0.8125rem] font-medium text-muted-foreground">
              Presupuestos guardados
            </label>
            <select
              id={listId}
              value={budget.id}
              onChange={(event) => {
                const found = budgets.find((item) => item.id === event.target.value);
                if (found) open(found);
              }}
              className="h-11 rounded-control border-[1.5px] border-input bg-card px-3 text-[0.9375rem] font-medium text-foreground"
            >
              {saved ? null : <option value={budget.id}>Presupuesto nuevo</option>}
              {budgets.map((item) => (
                <option key={item.id} value={item.id}>
                  {[day(item.date), budgetTitle(item), euros(item.total), statusNote(item)].filter(Boolean).join(" · ")}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        <Button variant="outline" size="compact" onClick={startNew}>
          <Plus aria-hidden />
          Nuevo presupuesto
        </Button>
        <Button variant="outline" size="compact" onClick={() => setShowTemplates((open) => !open)} aria-expanded={showTemplates}>
          <LayoutTemplate aria-hidden />
          Plantillas{templates.length > 0 ? ` (${templates.length})` : ""}
        </Button>
        {!signed && isTouched(budget) && (
          <Versiones
            key={budget.id}
            documentId={`presupuesto:${budget.id}`}
            description="Al recuperar las partidas y los precios, el presupuesto vuelve a borrador."
            value={budget}
            parse={data => {
              const parsed = parseSavedBudget(data);
              return parsed?.id === budget.id && !isSigned(parsed) ? parsed : null;
            }}
            restore={next => change(draft => {
              draft.settings = next.settings;
              draft.date = next.date;
              draft.extract = next.extract;
              draft.status = "borrador";
              draft.statusAt = null;
              draft.acceptance = null;
            })}
          />
        )}
        <Link href="/presupuesto/catalogo" className={buttonVariants({ variant: "ghost", size: "compact" })}>
          <BookOpen aria-hidden />
          Tu catálogo y tarifas
        </Link>
      </div>

      {showTemplates ? (
        <BudgetTemplates templates={templates} canSave={deliverable.lines.length > 0} onUse={fromTemplate} onSave={saveTemplate} onDelete={drop} onClose={() => setShowTemplates(false)} />
      ) : null}

      {copied?.id === budget.id ? (
        <Notice title={`Es una copia del presupuesto de «${copied.from}»`}>
          Lleva sus partidas, sus precios y sus condiciones, con fecha de hoy y sin firma. Revisa el cliente y la obra, y ponle su referencia.
          <span className="mt-2.5 flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="compact"
              onClick={() => {
                change((draft) => void Object.assign(draft, withoutClient(draft, draft.updatedAt)));
                setCopied(null);
              }}
            >
              Es para otro cliente: quitar estos datos
            </Button>
            <Button variant="ghost" size="compact" onClick={() => setCopied(null)}>
              Es para el mismo
            </Button>
          </span>
        </Notice>
      ) : null}

      {signed ? (
        <Notice title="Presupuesto firmado">
          El cliente ya lo ha aceptado y no se puede cambiar. Para una versión distinta, usa «Duplicar». Si hay que corregir este, quita la firma más abajo y vuelve a pedirla.
        </Notice>
      ) : null}

      {extract ? (
        <Notice title={`Plano: ${extract.unitName}`}>
          {extract.files.join(", ")} · {formatNumber(extract.areaM2, 2)} m² · {extract.circuits.length} circuitos
          {extract.copies > 1 ? ` · se repite ${extract.copies} veces (el presupuesto es de una)` : ""}. Las cantidades salen del plano con un margen del{" "}
          {formatNumber(extract.marginPercent, 0)} %; puedes cambiarlas. Los precios son sin IVA y salen de tu catálogo; los de partida son orientativos. Pon los
          tuyos o elige el material de cada partida, y valdrán también para los presupuestos siguientes.
          {gaps.length > 0 ? ` No están en las partidas: ${gaps.join("; ")}. Añádelo si entra en la obra.` : ""}{" "}
          <Link href="/planos" className="inline-block py-1.5 font-semibold text-primary-text underline underline-offset-2">
            Medir otro plano
          </Link>
        </Notice>
      ) : (
        <Notice title="Presupuesto a mano">
          Elige el material con «Añadir del catálogo» y sale con tu precio, o escribe la partida con «Añadir partida». Precios sin IVA. Si mides un plano, las partidas de
          cable, tubo, mecanismos y cuadro salen solas con sus metros.{" "}
          <Link href="/planos" className="inline-block py-1.5 font-semibold text-primary-text underline underline-offset-2">
            Medir un plano
          </Link>
        </Notice>
      )}

      <Card className="p-4 sm:p-6">
        {/* `contents`: el fieldset solo bloquea los campos cuando está firmado, sin cambiar la rejilla */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <fieldset disabled={signed} className="contents">
          <TextInput label="Cliente" value={settings.client} onChange={(value) => change((draft) => void (draft.settings.client = value))} placeholder="Nombre del cliente" />
          <TextInput label="Obra" value={settings.site} onChange={(value) => change((draft) => void (draft.settings.site = value))} placeholder={extract?.unitName ?? "Dirección o nombre de la obra"} />
          <TextInput label="Referencia" value={settings.reference} onChange={(value) => change((draft) => void (draft.settings.reference = value))} placeholder={`Por ejemplo, ${budget.date.slice(0, 4)}/015`} />
          <TextInput label="Fecha" type="date" value={budget.date} onChange={(value) => change((draft) => void (draft.date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : draft.date))} />
          <div className="grid grid-cols-2 gap-3">
            <NumberInput label="IVA" unit="%" value={settings.vatPercent} onChange={(value) => change((draft) => void (draft.settings.vatPercent = Math.min(100, Math.max(0, value ?? 0))))} />
            <NumberInput label="Validez" unit="días" value={settings.validityDays} onChange={(value) => change((draft) => void (draft.settings.validityDays = Math.max(1, Math.round(value ?? 30))))} />
          </div>
          </fieldset>
          {sync.signedIn ? (
            <ProjectSelect compact className="lg:col-span-2" value={budget.projectId} projects={sync.projects} loading={sync.projectsLoading} onChange={pickProject} />
          ) : null}
        </div>
        <fieldset disabled={signed} className="min-w-0">
          <BudgetClientTools key={budget.id} budget={budget} change={change} />
        </fieldset>
        <p className="mt-2 text-xs leading-snug text-muted-foreground">
          El IVA general es el 21 %. En reformas de vivienda puede aplicarse el 10 % si se cumplen las condiciones de la Ley del IVA (art. 91): compruébalo con tu asesor.
        </p>
      </Card>

      {/* Firmado: las partidas, los precios y las condiciones quedan bloqueados */}
      <fieldset disabled={signed} className="min-w-0 space-y-5">
      {totals.chapters.map(({ chapter, amount }) => (
        <Card key={chapter} className="overflow-hidden p-4 sm:p-6">
          <div className="mb-3 flex items-baseline justify-between gap-3">
            <h2 className="panel-title">{budgetChapterName(chapter, manual)}</h2>
            <span className="font-mono text-sm font-semibold whitespace-nowrap">{euros(amount)}</span>
          </div>
          {/* En el móvil cada partida ocupa tres filas: la descripción, la cantidad con el precio (los tres juntos no caben) y el importe */}
          <div className="-mx-4 border-t border-border sm:-mx-6" role="table" aria-label={budgetChapterName(chapter, manual)}>
            <div role="row" className="hidden grid-cols-[minmax(0,1fr)_7.5rem_7.5rem_9rem] gap-3 border-b border-border bg-muted/60 px-6 py-2 text-xs text-muted-foreground lg:grid">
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
                  className="grid grid-cols-2 items-center gap-x-3 gap-y-2 border-b border-border px-4 py-2.5 last:border-b-0 max-[22rem]:grid-cols-1 sm:px-6 lg:grid-cols-[minmax(0,1fr)_7.5rem_7.5rem_9rem]"
                >
                  <div role="cell" className="col-span-full lg:col-span-1">
                    {isExtra(line.id) ? (
                      <>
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
                              title={`Se mide en ${UNIT_NAMES[line.unit]}`}
                              onChange={(event) => changeExtra(line.id, (extra) => void (extra.unit = event.target.value as BudgetUnit))}
                              className="h-11 rounded-control border-[1.5px] border-input bg-card px-2 text-[0.9375rem] font-medium text-foreground"
                            >
                              {BUDGET_UNITS.map((unit) => (
                                <option key={unit} value={unit}>
                                  {unitLabel(unit)}
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>
                        {line.catalogId ? <span className="mt-1 block text-xs text-muted-foreground">{[line.code ? `Ref. ${line.code}` : "", line.origin].filter(Boolean).join(" · ")}</span> : null}
                      </>
                    ) : (
                      <>
                        <span className="text-sm font-medium">{line.description}</span>
                        <span className="block text-xs text-muted-foreground">{[line.code ? `Ref. ${line.code}` : "", line.origin].filter(Boolean).join(" · ")}</span>
                        <span className="flex flex-wrap gap-x-4 pointer-fine:mt-1">
                          <button
                            type="button"
                            onClick={() => setPicker({ mode: "material", line })}
                            aria-label={`${line.catalogId ? "Cambiar el material" : "Elegir el material"} de ${line.description}`}
                            className="min-h-11 text-xs font-semibold text-primary-text underline underline-offset-2 pointer-fine:min-h-0"
                          >
                            {line.catalogId ? "Cambiar material" : "Elegir material"}
                          </button>
                          {line.catalogId ? (
                            <button
                              type="button"
                              onClick={() => clearMaterial(line)}
                              aria-label={`Quitar el material elegido para ${line.description}`}
                              className="min-h-11 text-xs font-semibold text-muted-foreground underline underline-offset-2 hover:text-foreground pointer-fine:min-h-0"
                            >
                              Quitar material
                            </button>
                          ) : null}
                        </span>
                      </>
                    )}
                  </div>
                  <div role="cell">
                    <NumberInput
                      hideLabel
                      label={`Cantidad (${unitLabel(line.unit)})`}
                      unit={unitLabel(line.unit)}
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
                      onChange={(value) => (isExtra(line.id) ? setExtraPrice(line, value) : setPrice(line, value))}
                    />
                  </div>
                  <div role="cell" className="col-span-full flex items-center justify-end gap-1 text-right font-mono text-sm lg:col-span-1">
                    <span aria-hidden className="mr-auto font-sans text-xs text-muted-foreground lg:hidden">
                      Importe
                    </span>
                    <span className="whitespace-nowrap">{euros(line.amount)}</span>
                    {isExtra(line.id) ? (
                      <RemoveLine
                        name={line.description || "sin nombre"}
                        onConfirm={() => change((draft) => void (draft.settings.extras = draft.settings.extras.filter((extra) => extra.id !== line.id)))}
                      />
                    ) : null}
                  </div>
                  {otherUnit(line) && !signed ? (
                    <p className="col-span-full text-sm leading-snug text-warn-text">
                      En tu catálogo este material va por {UNIT_NAMES[otherUnit(line)!]} y aquí se mide en {UNIT_NAMES[line.unit]}: su precio no se usa. Comprueba que el que
                      pone es el de {EACH_UNIT[line.unit]}.
                    </p>
                  ) : null}
                </div>
              ))}
          </div>
          {picker?.mode === "material" && picker.line.chapter === chapter ? (
            <div className="mt-4">
              <CatalogPicker
                key={picker.line.id}
                single
                prices={tariff.prices}
                catalog={tariff.catalog}
                title={`Material para «${picker.line.description}»`}
                initialQuery={materialSearch(picker.line.id).query}
                family={materialSearch(picker.line.id).family}
                onPick={(entry) => chooseMaterial(picker.line, entry)}
                onClose={() => setPicker(null)}
              />
            </div>
          ) : null}
        </Card>
      ))}

      {empty ? (
        <div className="rounded-card border border-dashed border-border bg-card p-6">
          <p className="text-[0.9375rem] font-semibold text-foreground">Aún no hay partidas</p>
          <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">Añade la primera: por ejemplo, «Instalación de punto de luz», 4 unidades a tu precio.</p>
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <Button variant={empty ? "primary" : "outline"} size="compact" aria-expanded={picker?.mode === "add"} onClick={() => setPicker(picker?.mode === "add" ? null : { mode: "add" })}>
          <PackageSearch aria-hidden />
          Añadir del catálogo
        </Button>
        <Button variant="outline" size="compact" onClick={addLine} disabled={full}>
          <Plus aria-hidden />
          Añadir partida
        </Button>
        {outdated > 0 && !signed ? (
          <Button variant="ghost" size="compact" onClick={applyCatalogPrices}>
            <RotateCcw aria-hidden />
            Poner los precios de tu catálogo ({outdated})
          </Button>
        ) : null}
      </div>
      {full && !signed ? <Notice tone="warn">{fullNote}</Notice> : null}
      {catalogNote ? <Notice tone="warn">{catalogNote}</Notice> : null}
      {picker?.mode === "add" ? (
        <CatalogPicker prices={tariff.prices} catalog={tariff.catalog} title="Añadir del catálogo" onPick={addFromCatalog} onClose={() => setPicker(null)} />
      ) : null}

      <BudgetConditions
        value={settings.conditions}
        usual={tariff.catalog.conditions}
        onChange={(value) => change((draft) => void (draft.settings.conditions = value))}
        onKeep={(value) => tariff.saveCatalog({ ...tariff.catalog, conditions: value })}
      />
      </fieldset>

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
            <DeleteButton key={budget.id} label="Borrar este presupuesto" confirmLabel={isSigned(budget) ? "Está firmado: pulsa otra vez para borrarlo" : undefined} onConfirm={remove} />
          ) : null}
          {empty ? null : (
            <Button variant="ghost" onClick={duplicate}>
              <Copy aria-hidden />
              Duplicar
            </Button>
          )}
          <Button variant="outline" onClick={downloadCsv} disabled={empty}>
            <FileSpreadsheet aria-hidden />
            Hoja de cálculo
          </Button>
          <SendButton
            prepare={async () => pdfFile(await buildPdf(), `${fileBase}.pdf`)}
            text={budgetShareText(settings)}
            stamp={budget.updatedAt}
            disabled={empty}
            // Al enviarlo de verdad, el borrador pasa a enviado
            onSent={() => changeOwn((draft) => (draft.status === "borrador" ? withStatus(draft, "enviado", new Date().toISOString()) : draft))}
          />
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

      {empty ? null : (
        <BudgetAcceptanceCard
          key={`${budget.id}-${signed}`}
          budget={budget}
          total={totals.total}
          today={todayIso()}
          orders={orders}
          onStatus={(status) => changeOwn((draft) => withStatus(draft, status, new Date().toISOString()))}
          trader={trader}
          typedTrader={ownTrader}
          editableTrader={missingTraderFields(accountTrader)}
          onTrader={(changes) => tariff.saveCatalog({ ...tariff.catalog, trader: parseTrader({ ...ownTrader, ...changes }) })}
          onWithdrawal={(days) => change((draft) => void (draft.settings.withdrawalDays = days))}
          onSign={(signature, withdrawal) => {
            setPicker(null);
            changeOwn((draft) => signBudget(draft, signature, withdrawal));
          }}
          onUnsign={() => changeOwn((draft) => unsignBudget(draft, new Date().toISOString()))}
        />
      )}

      {empty ? null : (
        <BudgetCostsCard
          key={budget.id}
          margin={margin}
          costs={costs}
          onLineCost={(lineId, value) =>
            changeOwn((draft) => {
              if (value === null) delete draft.settings.costs.lines[lineId];
              else draft.settings.costs.lines[lineId] = value;
            })
          }
          onChange={(changes) => {
            // El coste de la hora se queda escrito en el presupuesto: si mañana cambia, este no
            changeOwn((draft) => void Object.assign(draft.settings.costs, { hourCost: costs.hourCost }, changes));
            if (changes.hourCost !== undefined) tariff.saveCatalog({ ...tariff.catalog, hourCost: changes.hourCost });
          }}
        />
      )}

      <p className="text-sm leading-relaxed text-muted-foreground">
        {manual
          ? "Los precios y las cantidades son los que tú escribes. Revisa el presupuesto antes de enviarlo."
          : "Las cantidades dependen de lo dibujado en el plano, y los precios son los de tu catálogo o los de partida de la herramienta, que son orientativos y no salen de ningún almacén. Revisa el presupuesto antes de enviarlo."}
        {hasLetterhead(branding)
          ? ` En el PDF salen los datos de tu empresa${branding.own && branding.brand?.logo ? " y tu logo" : ""}, guardados en tu cuenta.`
          : issuer
            ? ` En el PDF figura la empresa «${issuer}»${tariff.catalog.trader ? "" : ", tomada de la memoria técnica"}.`
            : " Si guardas los datos de tu empresa en tu cuenta, saldrán también en el PDF."}
      </p>

      {/* En el móvil, el total y el PDF van siempre a la vista, como en la memoria */}
      {empty ? null : (
        <div data-barra-total className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-card px-4 pt-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))] shadow-raised lg:hidden">
          <div className="mx-auto flex max-w-6xl items-center gap-3">
            <button
              type="button"
              onClick={() => document.querySelector("[data-total]")?.scrollIntoView({ behavior: "smooth", block: "center" })}
              className="flex min-h-11 min-w-0 flex-1 flex-col items-start justify-center text-left"
            >
              <span className="text-xs text-muted-foreground">Total con IVA</span>
              <span className="font-mono text-lg leading-tight font-semibold">{euros(totals.total)}</span>
              {error ? <span className="text-xs text-warn-text">{error}</span> : null}
            </button>
            <Button size="compact" onClick={downloadPdf} loading={saving}>
              <FileDown aria-hidden />
              PDF
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
