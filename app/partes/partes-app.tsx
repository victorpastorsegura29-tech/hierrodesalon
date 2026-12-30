"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { usePendingSave } from "@/lib/dispositivo/use-guardado-local";
import { FileDown, PackagePlus, PenLine, Plus, Trash2, Unlock } from "lucide-react";
import { SaveError, saveFile } from "@/app/documentos/descargar";
import { FORM_ERROR_ID, TextAreaField, TextField } from "@/components/agenda/campos";
import { MeasureField } from "@/components/calculadora/measure-field";
import { usePdfBranding } from "@/components/marca/use-pdf-branding";
import { Notice } from "@/components/calculadora/notice";
import { ToggleField } from "@/components/calculadora/toggle-field";
import { LocalSaveNotice } from "@/components/nube/local-save-notice";
import { OtherAccountNotice, SyncNote, type SyncWords } from "@/components/nube/sync-note";
import { useListSync } from "@/components/nube/use-list-sync";
import { PhotoField } from "@/components/fotos/photo-field";
import { SendButton } from "@/components/compartir/send-button";
import { ProjectSelect } from "@/components/proyectos/project-select";
import { SignaturePad } from "@/components/partes/signature-pad";
import { Button } from "@/components/ui/button";
import { DeleteButton } from "@/components/ui/delete-button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { todayIso } from "@/lib/agenda/fechas";
import { pdfFile } from "@/lib/compartir/archivo";
import { workOrderShareText } from "@/lib/compartir/textos";
import { formatCompact } from "@/lib/formato";
import { deletePhotosOf } from "@/lib/fotos/almacen";
import { photosForPdf } from "@/lib/fotos/para-pdf";
import { saveLocal, type LocalSaveProblem } from "@/lib/dispositivo/guardar";
import { countError } from "@/lib/medida/cliente";
import { stamp } from "@/lib/nube/api";
import { isoAt, NEVER } from "@/lib/nube/fusion";
import { LIST_SYNC_EVENT, noteDeletion, type ListSyncDetail } from "@/lib/nube/listas";
import { agendaSites, browserStorage, type AgendaSite } from "@/lib/obras/agenda-obras";
import { useDropParam } from "@/components/obras/use-drop-param";
import { workOrdersAdapter } from "@/lib/partes/nube";
import {
  addBudgetMaterials,
  budgetMaterialOptions,
  DELETED_NUMBER_STORAGE_KEY,
  emptyWorkOrder,
  freeNumber,
  MAX_MATERIALS,
  missingForSignature,
  newId,
  numberToRemember,
  parseWorkOrders,
  sameNumber,
  upsertWorkOrder,
  WORK_ORDERS_STORAGE_KEY,
  workedHours,
  workOrderFromBudget,
  type BudgetMaterialOption,
  type Material,
  type WorkOrder,
} from "@/lib/partes/partes";
import { parsePlanExtract, PLAN_EXTRACT_STORAGE_KEY } from "@/lib/planos/extracto";
import { budgetFromLegacy, onlyBudgets, OPEN_BUDGET_KEY, parseSavedBudgets, SAVED_BUDGETS_KEY, type SavedBudget } from "@/lib/presupuesto/guardados";
import { BUDGET_STORAGE_KEY, buildBudget } from "@/lib/presupuesto/presupuesto";
import { projectsSnapshot } from "@/lib/proyectos/almacen";
import { isProjectId, type ProjectSummary } from "@/lib/proyectos/proyectos";

const WORDS: SyncWords = { thisOne: "Este parte", saved: "guardado", alone: "solo", it: "lo", all: "los partes", adopt: "Pasarlos a mi cuenta" };

const subscribeNothing = () => () => {};

/** Partes de trabajo: solo en el navegador, porque todo vive en el dispositivo. */
export function PartesApp() {
  const isClient = useSyncExternalStore(
    subscribeNothing,
    () => true,
    () => false,
  );
  if (!isClient) return <Skeleton className="mt-8 h-[36rem] rounded-card" />;
  return <PartesEditor />;
}

function loadOrders(): WorkOrder[] {
  return parseWorkOrders(browserStorage()?.getItem(WORK_ORDERS_STORAGE_KEY) ?? null);
}

/** Los números que no se pueden volver a dar: los de los partes guardados y el último que se borró. */
function usedNumbers(orders: WorkOrder[]): Array<Pick<WorkOrder, "number">> {
  return [...orders, { number: browserStorage()?.getItem(DELETED_NUMBER_STORAGE_KEY) ?? "" }];
}

/** Del presupuesto que toca: datos de cabecera y partidas de material. */
interface BudgetData {
  id: string;
  client: string;
  site: string;
  reference: string;
  options: BudgetMaterialOption[];
}

/** Los presupuestos guardados en este dispositivo, sin las plantillas. */
function savedBudgets(): SavedBudget[] {
  const storage = browserStorage();
  if (!storage) return [];
  const raw = storage.getItem(SAVED_BUDGETS_KEY);
  if (raw !== null) return onlyBudgets(parseSavedBudgets(raw));
  // Aún no se ha abierto la lista de presupuestos: vale el que hubiera a medias
  const now = new Date();
  const legacy = budgetFromLegacy(storage.getItem(BUDGET_STORAGE_KEY), parsePlanExtract(storage.getItem(PLAN_EXTRACT_STORAGE_KEY)), todayIso(now), now.toISOString());
  return legacy ? [legacy] : [];
}

/**
 * Presupuesto del que se pueden traer las partidas: el del que salió el parte;
 * si no salió de ninguno, el más reciente del mismo proyecto o de la misma
 * obra y, si tampoco, el último que se abrió.
 */
function loadBudget({ budgetId, projectId, installationId }: Pick<WorkOrder, "budgetId" | "projectId" | "installationId">): BudgetData | null {
  const list = savedBudgets();
  const lastOpen = browserStorage()?.getItem(OPEN_BUDGET_KEY);
  const chosen =
    (budgetId ? list.find((item) => item.id === budgetId) : undefined) ??
    (projectId ? list.find((item) => item.projectId === projectId) : undefined) ??
    (installationId ? list.find((item) => item.installationId === installationId) : undefined) ??
    list.find((item) => item.id === lastOpen) ??
    list[0];
  if (!chosen) return null;
  const { settings } = chosen;
  const { lines } = buildBudget(chosen.extract, settings);
  return { id: chosen.id, client: settings.client, site: settings.site, reference: settings.reference, options: budgetMaterialOptions(lines) };
}

const formatHours = (hours: number) => `${formatCompact(hours, 2)} h`;

/**
 * Con qué parte se abre: el que pide la dirección (`?abrir=` desde «Mis
 * proyectos»), uno nuevo para un proyecto (`?proyecto=`), para una obra
 * (`?obra=`) o de un presupuesto (`?presupuesto=`), o el último.
 */
function initialOrder(orders: WorkOrder[]): WorkOrder {
  const params = new URLSearchParams(window.location.search);
  const wanted = params.get("abrir");
  const found = wanted ? orders.find((item) => item.id === wanted) : undefined;
  if (found) return found;
  const projectId = params.get("proyecto");
  if (projectId && isProjectId(projectId)) {
    const project = projectsSnapshot().list?.find((item) => item.id === projectId);
    return { ...emptyWorkOrder(usedNumbers(orders), todayIso()), projectId, client: project?.client ?? "", address: project?.address ?? "" };
  }
  // Desde la ficha de una obra: parte nuevo con su cliente y su dirección
  const obra = params.get("obra");
  const site = obra ? agendaSites(browserStorage()).find((item) => item.installationId === obra) : undefined;
  if (site) return { ...emptyWorkOrder(usedNumbers(orders), todayIso()), installationId: site.installationId, client: site.clientName, address: site.address, phone: site.phone };
  // «Pasar a parte» desde un presupuesto
  const budgetId = params.get("presupuesto");
  const budget = budgetId ? savedBudgets().find((item) => item.id === budgetId) : undefined;
  if (budget) return workOrderFromBudget(usedNumbers(orders), budget, todayIso());
  return orders[0] ?? emptyWorkOrder(usedNumbers(orders), todayIso());
}

/** ¿Se ha llegado con «Pasar a parte»? Entonces la lista de material del presupuesto sale abierta. */
const fromBudgetLink = () => new URLSearchParams(window.location.search).has("presupuesto");

function PartesEditor() {
  const [orders, setOrders] = useState<WorkOrder[]>(loadOrders);
  const [order, setOrder] = useState<WorkOrder>(() => initialOrder(orders));
  const [sites] = useState<AgendaSite[]>(() => agendaSites(browserStorage()));
  const { budgetId, projectId, installationId } = order;
  const budget = useMemo(() => loadBudget({ budgetId, projectId, installationId }), [budgetId, projectId, installationId]);
  const [picking, setPicking] = useState(() => order.budgetId !== null && order.materials.length === 0 && fromBudgetLink());
  /** Al traer material: con la cantidad del presupuesto, en vez de dejarla vacía. */
  const [withQuantity, setWithQuantity] = useState(false);
  useDropParam("obra");
  useDropParam("presupuesto");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [pendingSignature, setPendingSignature] = useState<string | null>(null);
  const [signer, setSigner] = useState("");
  const [signerMissing, setSignerMissing] = useState(false);
  const [saveError, setSaveError] = useState<LocalSaveProblem | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  // Sube cuando llega de la cuenta una versión más nueva del parte abierto: los campos vuelven a leer sus valores
  const [revision, setRevision] = useState(0);
  const sync = useListSync(workOrdersAdapter);
  const branding = usePdfBranding(sync.inPaidProject(order));
  const { changed: syncChanged } = sync;

  const save = useCallback(() => {
    const next = upsertWorkOrder(loadOrders(), order);
    const problem = saveLocal(WORK_ORDERS_STORAGE_KEY, JSON.stringify(next));
    setSaveError(problem);
    if (problem !== null) return false;
    setOrders(next);
    syncChanged(order);
    return true;
  }, [order, syncChanged]);
  const { flush, discard } = usePendingSave(!orders.includes(order) && isoAt(order.updatedAt) > NEVER ? save : null);

  // Lo que llega de la cuenta (otro dispositivo): se vuelve a leer la lista y, si toca al parte abierto, se cambia
  const openId = useRef(order.id);
  useEffect(() => {
    openId.current = order.id;
  }, [order.id]);
  useEffect(() => {
    const onSync = (event: Event) => {
      const detail = (event as CustomEvent<ListSyncDetail>).detail;
      if (detail?.kind !== "parte") return;
      const next = loadOrders();
      if (detail.removed.includes(openId.current)) discard();
      setOrders(next);
      setOrder((current) => {
        if (detail.removed.includes(current.id)) return next[0] ?? emptyWorkOrder(usedNumbers(next), todayIso());
        if (!detail.updated.includes(current.id)) return current;
        const stored = next.find((item) => item.id === current.id);
        return stored && isoAt(stored.updatedAt) > isoAt(current.updatedAt) ? stored : current;
      });
      if (detail.updated.includes(openId.current) || detail.removed.includes(openId.current)) {
        setRevision((value) => value + 1);
        // Una firma a medias sobre una versión que ya no es la última no vale
        setPendingSignature(null);
      }
    };
    window.addEventListener(LIST_SYNC_EVENT, onSync);
    return () => window.removeEventListener(LIST_SYNC_EVENT, onSync);
  }, [discard]);

  const change = (recipe: (draft: WorkOrder) => void) =>
    setOrder((current) => {
      const next = structuredClone(current);
      recipe(next);
      // Siempre después de la versión anterior, aunque la hubiera hecho otro con el reloj adelantado
      next.updatedAt = stamp(current.updatedAt);
      return next;
    });
  const changeMaterial = (id: string, recipe: (material: Material) => void) =>
    change((draft) => {
      const material = draft.materials.find((item) => item.id === id);
      if (material) recipe(material);
    });

  const open = (next: WorkOrder) => {
    setOrder(next);
    setPicking(false);
    setPendingSignature(null);
    setSigner("");
    setSignerMissing(false);
  };
  const newOrder = () => { if (flush()) open(emptyWorkOrder(usedNumbers(loadOrders()), todayIso())); };
  const deleteOrder = () => {
    discard();
    const stored = loadOrders();
    const next = stored.filter((item) => item.id !== order.id);
    try {
      if (next.length < stored.length) {
        window.localStorage.setItem(DELETED_NUMBER_STORAGE_KEY, numberToRemember(window.localStorage.getItem(DELETED_NUMBER_STORAGE_KEY), order.number));
      }
      window.localStorage.setItem(WORK_ORDERS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Sin almacenamiento: no hay nada guardado que borrar
    }
    // Si estaba en la cuenta, se borra también de allí y de los demás dispositivos
    noteDeletion("parte", order.id, order.updatedAt);
    void deletePhotosOf(order.id).catch(() => {});
    syncChanged();
    setOrders(next);
    open(next[0] ?? emptyWorkOrder(usedNumbers(next), todayIso()));
  };

  const pickProject = (project: ProjectSummary | null) =>
    change((draft) => {
      draft.projectId = project?.id ?? null;
      // Con el parte firmado solo cambia a qué proyecto pertenece, no lo que firmó el cliente
      if (project && !draft.signature) {
        draft.client ||= project.client;
        draft.address ||= project.address;
      }
    });

  const pickSite = (installationId: string) => {
    const site = sites.find((item) => item.installationId === installationId);
    change((draft) => {
      draft.installationId = site?.installationId ?? null;
      if (site) {
        draft.client = site.clientName || draft.client;
        draft.address = site.address || draft.address;
        draft.phone = site.phone || draft.phone;
      }
    });
  };

  const importBudget = () => {
    if (!budget) return;
    const options = budget.options.filter((option) => picked.has(option.budgetLineId));
    change((draft) => {
      draft.client ||= budget.client;
      draft.address ||= budget.site;
      draft.budgetReference ||= budget.reference;
      draft.budgetId ??= budget.id;
      draft.materials = addBudgetMaterials(draft.materials, options, withQuantity);
    });
    setPicking(false);
    setPicked(new Set());
  };

  const sign = () => {
    if (!pendingSignature) return;
    if (signer.trim() === "") {
      setSignerMissing(true);
      return;
    }
    change((draft) => {
      draft.signature = { image: pendingSignature, signer: signer.trim(), signedAt: new Date().toISOString() };
    });
    setPendingSignature(null);
  };

  const buildPdf = async () => {
    const { workOrderPdf } = await import("@/lib/partes/pdf");
    // Si las fotos no se pueden leer, el parte sale igual, sin ellas
    return workOrderPdf(order, undefined, branding, await photosForPdf(order.photos).catch(() => []));
  };

  const downloadPdf = async () => {
    setPdfError(null);
    setDownloading(true);
    try {
      const bytes = await buildPdf();
      await saveFile(`parte-${order.number}.pdf`, new Blob([bytes.slice().buffer], { type: "application/pdf" }));
    } catch (cause) {
      countError(cause);
      setPdfError(cause instanceof SaveError ? cause.message : "No se ha podido preparar el PDF. Comprueba la conexión y vuelve a pulsar.");
    } finally {
      setDownloading(false);
    }
  };

  const signed = order.signature !== null;
  // Dos dispositivos sin conexión pueden dar el mismo número: se avisa y se ofrece uno libre
  const twins = sameNumber(orders, order);
  const missing = missingForSignature(order);
  const hours = workedHours(order);
  const presentLines = new Set(order.materials.map((item) => item.budgetLineId).filter(Boolean));
  const missingLines = budget?.options.filter((option) => !presentLines.has(option.budgetLineId)).map((option) => option.budgetLineId) ?? [];
  const allPicked = missingLines.length > 0 && missingLines.every((id) => picked.has(id));
  // Clave de los campos numéricos: al cambiar de parte vuelven a leer sus valores
  const k = (id: string) => `${order.id}-${revision}-${id}`;

  return (
    <div className="mt-8 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] lg:gap-8">
      <div className="grid min-w-0 gap-6">
        <LocalSaveNotice problem={saveError} />
        <OtherAccountNotice sync={sync} words={WORDS} />

        {/* Partes guardados */}
        <div className="flex flex-wrap items-end gap-3">
          {orders.length > 0 ? (
            <label className="grid min-w-0 flex-1 basis-60 grid-cols-[minmax(0,1fr)] gap-1.5 text-[0.9375rem] font-medium text-foreground">
              Partes guardados
              <select
                value={order.id}
                onChange={(event) => {
                  const found = orders.find((item) => item.id === event.target.value);
                  if (found && flush()) open(found);
                }}
                className="h-[3.25rem] rounded-control border-[1.5px] border-input bg-card px-3 text-base"
              >
                {orders.some((item) => item.id === order.id) ? null : <option value={order.id}>{order.number} · nuevo</option>}
                {orders.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.number} · {item.date.split("-").reverse().join("/")} · {item.client || "Sin cliente"}
                    {item.signature ? " · firmado" : ""}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <Button variant="outline" onClick={newOrder}>
            <Plus aria-hidden />
            Nuevo parte
          </Button>
        </div>

        {sync.signedIn ? (
          <ProjectSelect
            value={order.projectId}
            projects={sync.projects}
            loading={sync.projectsLoading}
            onChange={pickProject}
            hint="Para tenerlo junto al expediente en «Mis proyectos»."
          />
        ) : null}

        {twins.length > 0 ? (
          <Notice tone="warn" title={`Hay otro parte con el número ${order.number}`}>
            <p>
              Se hicieron a la vez en dos dispositivos sin conexión
              {twins.length === 1 ? ` (el otro es del ${twins[0].date.split("-").reverse().join("/")}, ${twins[0].client || "sin cliente"})` : ""}.{" "}
              {signed
                ? "Este está firmado: si hay que distinguirlos, cambia el número del otro."
                : "Si el otro ya lo has entregado, dale a este un número nuevo."}
            </p>
            {signed ? null : (
              <Button
                variant="outline"
                size="compact"
                className="mt-3"
                onClick={() =>
                  change((draft) => {
                    draft.number = freeNumber(usedNumbers(orders), draft);
                  })
                }
              >
                Cambiar a {freeNumber(usedNumbers(orders), order)}
              </Button>
            )}
          </Notice>
        ) : null}

        {signed ? (
          <Notice tone="info">
            Este parte está firmado y ya no se puede cambiar. Si hay que corregir algo, quita la firma (abajo) y vuelve a pedirla.
          </Notice>
        ) : null}

        {/* Firmado: todo queda bloqueado */}
        <fieldset disabled={signed} className="grid min-w-0 gap-6 disabled:opacity-80">
          <Card className="grid gap-5 p-4 sm:p-6">
            <h2 className="panel-title">Obra · {order.number}</h2>
            {sites.length > 0 ? (
              <label className="grid grid-cols-[minmax(0,1fr)] gap-1.5 text-[0.9375rem] font-medium text-foreground">
                Obra de la agenda
                <select
                  value={order.installationId ?? ""}
                  onChange={(event) => pickSite(event.target.value)}
                  className="h-[3.25rem] rounded-control border-[1.5px] border-input bg-card px-3 text-base"
                >
                  <option value="">Ninguna (escribirla a mano)</option>
                  {sites.map((site) => (
                    <option key={site.installationId} value={site.installationId}>
                      {site.clientName} · {site.address}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            {order.installationId && sites.some((site) => site.installationId === order.installationId) ? (
              <a href={`/obras?id=${encodeURIComponent(order.installationId)}`} className="text-sm font-semibold text-primary-text underline underline-offset-2">
                Ver la ficha de esta obra
              </a>
            ) : null}
            <div className="grid gap-5 sm:grid-cols-2">
              <TextField label="Cliente" value={order.client} onChange={(value) => change((draft) => void (draft.client = value))} />
              <TextField
                label="Fecha"
                type="date"
                // Sin tope, el navegador deja escribir años de cinco cifras
                max="9999-12-31"
                value={order.date}
                onChange={(value) => change((draft) => void (draft.date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : draft.date))}
              />
            </div>
            <TextField label="Dirección de la obra" value={order.address} onChange={(value) => change((draft) => void (draft.address = value))} />
            <div className="grid gap-5 sm:grid-cols-2">
              <TextField label="Teléfono" type="tel" value={order.phone} onChange={(value) => change((draft) => void (draft.phone = value))} />
              <TextField
                label="Presupuesto"
                value={order.budgetReference}
                onChange={(value) => change((draft) => void (draft.budgetReference = value))}
                hint="Referencia del presupuesto al que va este trabajo."
              />
            </div>
          </Card>

          <Card className="grid gap-5 p-4 sm:p-6">
            <h2 className="panel-title">Horas</h2>
            {/* La etiqueta de «Operarios» lleva el botón de ayuda y es más alta: las otras dos se igualan a ella */}
            <div className="grid gap-5 sm:grid-cols-3">
              <TextField className="sm:[&>label]:mb-0 sm:[&>label]:flex sm:[&>label]:h-9 sm:[&>label]:items-center" label="Entrada" type="time" value={order.start} onChange={(value) => change((draft) => void (draft.start = value))} />
              <TextField className="sm:[&>label]:mb-0 sm:[&>label]:flex sm:[&>label]:h-9 sm:[&>label]:items-center" label="Salida" type="time" value={order.end} onChange={(value) => change((draft) => void (draft.end = value))} />
              <MeasureField
                key={k("operarios")}
                label="Operarios"
                unit="pers."
                value={order.workers}
                onValue={(value) =>
                  change((draft) => void (draft.workers = value !== null && value >= 1 ? Math.min(50, Math.round(value)) : 1))
                }
                help="Cuántos trabajasteis esas horas."
              />
            </div>
            <p className="text-sm leading-snug text-muted-foreground">
              {hours === null ? (
                "Pon la hora de entrada y de salida para contar las horas."
              ) : (
                <>
                  Total: <strong className="font-mono text-foreground">{formatHours(hours)}</strong>
                  {order.workers > 1 ? ` (${order.workers} operarios)` : ""}
                </>
              )}
            </p>
          </Card>

          <Card className="grid gap-5 p-4 sm:p-6">
            <h2 className="panel-title">Trabajo hecho</h2>
            <TextAreaField
              label="Qué se ha hecho"
              rows={4}
              value={order.work}
              onChange={(value) => change((draft) => void (draft.work = value))}
            />
            <ToggleField
              label="Trabajo terminado"
              detail="Quítalo si hay que volver otro día"
              checked={order.finished}
              onChange={(value) => change((draft) => void (draft.finished = value))}
            />
            {order.finished ? null : (
              <TextAreaField label="Qué queda pendiente" value={order.pending} onChange={(value) => change((draft) => void (draft.pending = value))} />
            )}
          </Card>

          <Card className="grid gap-5 p-4 sm:p-6">
            <h2 className="panel-title">Material puesto</h2>
            {order.materials.length > 0 ? (
              <ul className="grid gap-4">
                {order.materials.map((material, index) => (
                  <li key={material.id} className="grid gap-3 rounded-control border border-border p-3 sm:p-4">
                    <div className="flex items-end gap-2">
                      <TextField
                        className="min-w-0 flex-1"
                        label={`Material ${index + 1}`}
                        value={material.description}
                        onChange={(value) => changeMaterial(material.id, (item) => void (item.description = value))}
                      />
                      <button
                        type="button"
                        onClick={() => change((draft) => void (draft.materials = draft.materials.filter((item) => item.id !== material.id)))}
                        className="inline-flex size-[3.25rem] shrink-0 items-center justify-center rounded-control text-muted-foreground hover:bg-muted hover:text-foreground"
                        aria-label={`Quitar ${material.description || `el material ${index + 1}`}`}
                      >
                        <Trash2 aria-hidden className="size-5" />
                      </button>
                    </div>
                    <div className="grid grid-cols-[minmax(0,1fr)_6rem] gap-3">
                      <MeasureField
                        key={k(`${material.id}-q`)}
                        label="Cantidad"
                        unit={material.unit || "ud"}
                        value={material.quantity}
                        onValue={(value) => changeMaterial(material.id, (item) => void (item.quantity = value))}
                        help={material.budgetLineId ? "Lo que se ha puesto hoy (del presupuesto)." : "Lo que se ha puesto hoy."}
                      />
                      <TextField
                        label="Unidad"
                        value={material.unit}
                        maxLength={12}
                        onChange={(value) => changeMaterial(material.id, (item) => void (item.unit = value))}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">Sin material apuntado.</p>
            )}
            <div className="flex flex-wrap gap-3">
              <Button
                variant="outline"
                disabled={order.materials.length >= MAX_MATERIALS}
                onClick={() =>
                  change(
                    (draft) =>
                      void draft.materials.push({ id: newId("m"), description: "", quantity: null, unit: "ud", budgetLineId: null }),
                  )
                }
              >
                <Plus aria-hidden />
                Añadir material
              </Button>
              {budget && budget.options.length > 0 ? (
                <Button variant="outline" onClick={() => setPicking((value) => !value)} aria-expanded={picking}>
                  <PackagePlus aria-hidden />
                  Traer del presupuesto
                </Button>
              ) : null}
            </div>
            {picking && budget ? (
              <div className="grid gap-3 rounded-control border border-border bg-muted/40 p-3 sm:p-4">
                <p className="text-sm text-muted-foreground">
                  Marca lo que has puesto{budget.reference || budget.client ? ` del presupuesto ${budget.reference || `de ${budget.client}`}` : ""}. Al lado sale la cantidad presupuestada.
                </p>
                {missingLines.length > 1 ? (
                  <Button variant="ghost" size="compact" className="justify-self-start" onClick={() => setPicked(allPicked ? new Set() : new Set(missingLines))}>
                    {allPicked ? "Quitar todas las marcas" : `Marcar todo (${missingLines.length})`}
                  </Button>
                ) : null}
                <ul className="grid max-h-80 gap-1 overflow-y-auto">
                  {budget.options.map((option) => {
                    const present = presentLines.has(option.budgetLineId);
                    return (
                      <li key={option.budgetLineId}>
                        <label className="flex min-h-11 items-center gap-3 rounded-control px-2 py-1.5 text-[0.9375rem] hover:bg-card">
                          <input
                            type="checkbox"
                            className="size-5 shrink-0 accent-primary"
                            disabled={present}
                            checked={present || picked.has(option.budgetLineId)}
                            onChange={(event) =>
                              setPicked((current) => {
                                const next = new Set(current);
                                if (event.target.checked) next.add(option.budgetLineId);
                                else next.delete(option.budgetLineId);
                                return next;
                              })
                            }
                          />
                          <span className="min-w-0 flex-1 text-foreground">{option.description}</span>
                          <span className="shrink-0 font-mono text-sm text-muted-foreground">
                            {formatCompact(option.budgetQuantity)} {option.unit}
                          </span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
                <ToggleField
                  label="Con la cantidad del presupuesto"
                  detail={withQuantity ? "Cámbiala después si has puesto otra" : "Sin marcar, la cantidad se queda vacía para que escribas la real"}
                  checked={withQuantity}
                  onChange={setWithQuantity}
                />
                <Button variant="accent" onClick={importBudget} disabled={picked.size === 0}>
                  Añadir {picked.size > 0 ? picked.size : ""} al parte
                </Button>
              </div>
            ) : null}
          </Card>

          <Card className="grid gap-4 p-4 sm:p-6">
            <h2 className="panel-title">Fotos</h2>
            <PhotoField
              key={order.id}
              owner="parte"
              ownerId={order.id}
              photos={order.photos}
              disabled={signed}
              onChange={(recipe) => change((draft) => void (draft.photos = recipe(draft.photos)))}
            />
          </Card>
        </fieldset>

        <Card className="grid gap-5 p-4 sm:p-6">
          <h2 className="panel-title">Firma del cliente</h2>
          {order.signature ? (
            <div className="grid gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element -- imagen local en data: URL */}
              <img
                src={order.signature.image}
                alt={`Firma de ${order.signature.signer || "el cliente"}`}
                className="w-full max-w-md rounded-control border border-border bg-white"
              />
              <p className="text-sm text-muted-foreground">
                Firmado por <strong className="text-foreground">{order.signature.signer || "el cliente"}</strong> el{" "}
                {new Date(order.signature.signedAt).toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short" })}.
              </p>
              <Button variant="ghost" className="justify-self-start" onClick={() => change((draft) => void (draft.signature = null))}>
                <Unlock aria-hidden />
                Quitar la firma para corregir
              </Button>
            </div>
          ) : missing.length > 0 ? (
            <p className="text-sm text-muted-foreground">Para pedir la firma falta {missing.join(" y ")}.</p>
          ) : (
            <div className="grid gap-4">
              <div className="grid gap-1.5">
                <TextField
                  label="Nombre y DNI de quien firma"
                  value={signer}
                  onChange={(value) => {
                    setSigner(value);
                    setSignerMissing(false);
                  }}
                  autoComplete="off"
                  aria-invalid={signerMissing || undefined}
                />
                {signerMissing ? (
                  <p id={FORM_ERROR_ID} role="alert" className="text-sm font-medium text-bad-text">
                    Escribe el nombre de quien firma: sin él, el parte no dice quién dio la conformidad.
                  </p>
                ) : null}
              </div>
              <SignaturePad key={order.id} onChange={setPendingSignature} />
              <Button variant="accent" size="lg" onClick={sign} disabled={!pendingSignature}>
                <PenLine aria-hidden />
                Firmar el parte
              </Button>
              <p className="text-xs leading-snug text-muted-foreground">
                Al firmar, el cliente da conformidad al trabajo, las horas y el material de este parte. Después ya no se puede cambiar
                sin quitar la firma.
              </p>
            </div>
          )}
        </Card>
      </div>

      {/* Resumen: fijo a la derecha en el escritorio */}
      <aside className="grid gap-4 lg:sticky lg:top-24">
        <Card className="overflow-hidden">
          <div data-theme="dark" className="bg-display p-5 text-on-display">
            <p className="label-instrument text-on-display-muted">Parte {order.number}</p>
            <p className="font-display mt-2 text-[2.5rem] leading-none font-extrabold">{hours === null ? "Sin horas" : formatHours(hours)}</p>
            <p className="mt-1 text-sm text-on-display-muted">
              {signed ? "Firmado por el cliente" : "Sin firmar"} · {order.finished ? "terminado" : "queda pendiente"}
            </p>
          </div>
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 px-4 py-3 text-sm">
            <dt className="text-muted-foreground">Cliente</dt>
            <dd className="truncate text-foreground">{order.client || "—"}</dd>
            <dt className="text-muted-foreground">Presupuesto</dt>
            <dd className="truncate text-foreground">{order.budgetReference || "—"}</dd>
            <dt className="text-muted-foreground">Material</dt>
            <dd className="text-foreground">
              {order.materials.length} {order.materials.length === 1 ? "línea" : "líneas"}
            </dd>
            <dt className="text-muted-foreground">Fotos</dt>
            <dd className="text-foreground">{order.photos.length || "—"}</dd>
          </dl>
          <div className="grid gap-2.5 border-t border-border p-4">
            <Button variant="accent" size="lg" block loading={downloading} onClick={downloadPdf}>
              <FileDown aria-hidden />
              Descargar el parte en PDF
            </Button>
            {pdfError ? (
              <p role="alert" className="text-sm font-medium text-bad-text">
                {pdfError}
              </p>
            ) : null}
            <SendButton
              block
              label="Enviar el parte"
              prepare={async () => pdfFile(await buildPdf(), `parte-${order.number}.pdf`)}
              text={workOrderShareText({ client: order.client, number: order.number, signed })}
              stamp={order.updatedAt}
            />
            <DeleteButton key={order.id} block label="Borrar este parte" confirmLabel={signed ? "Está firmado: pulsa otra vez para borrarlo" : undefined} onConfirm={deleteOrder} />
            {/* Un parte nuevo sin tocar aún no está guardado en ningún sitio: no se dice nada */}
            {isoAt(order.updatedAt) > NEVER && saveError === null ? (
              <SyncNote sync={sync} item={order} words={WORDS} unsaved={orders.find((item) => item.id === order.id)?.updatedAt !== order.updatedAt} />
            ) : null}
            <p className="text-xs leading-snug text-muted-foreground">
              Cuando el cliente firma, el PDF lleva su firma y ya no se puede cambiar el parte.
            </p>
          </div>
        </Card>
      </aside>
    </div>
  );
}
