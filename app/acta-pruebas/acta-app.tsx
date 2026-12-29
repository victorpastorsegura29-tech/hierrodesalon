"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { usePendingSave } from "@/lib/dispositivo/use-guardado-local";
import { useRouter } from "next/navigation";
import { ClipboardCheck, FileDown, Plus, Trash2 } from "lucide-react";
import { SaveError, saveFile } from "@/app/documentos/descargar";
import { TextAreaField, TextField } from "@/components/agenda/campos";
import { MeasureField } from "@/components/calculadora/measure-field";
import { usePdfBranding } from "@/components/marca/use-pdf-branding";
import { LocalSaveNotice } from "@/components/nube/local-save-notice";
import { OtherAccountNotice, SyncNote, type SyncWords } from "@/components/nube/sync-note";
import { useListSync } from "@/components/nube/use-list-sync";
import { PhotoField } from "@/components/fotos/photo-field";
import { SendButton } from "@/components/compartir/send-button";
import { ProjectSelect } from "@/components/proyectos/project-select";
import { SegmentedField } from "@/components/calculadora/segmented-field";
import { ToggleField } from "@/components/calculadora/toggle-field";
import { Button } from "@/components/ui/button";
import { DeleteButton } from "@/components/ui/delete-button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { todayIso } from "@/lib/agenda/fechas";
import { pdfFile } from "@/lib/compartir/archivo";
import { testReportShareText } from "@/lib/compartir/textos";
import {
  emptyReport,
  lastMeasurer,
  MAX_CIRCUITS,
  MAX_RCDS,
  evaluateReport,
  newId,
  parseReports,
  REPORT_TO_DOSSIER_KEY,
  REPORTS_STORAGE_KEY,
  upsertReport,
  type CircuitTest,
  type RcdTest,
  type TestReport,
  type TestStatus,
} from "@/lib/acta/acta";
import { reportsAdapter } from "@/lib/acta/nube";
import { formatCompact } from "@/lib/formato";
import { deletePhotosOf } from "@/lib/fotos/almacen";
import { photosForPdf } from "@/lib/fotos/para-pdf";
import { saveLocal, type LocalSaveProblem } from "@/lib/dispositivo/guardar";
import { countError } from "@/lib/medida/cliente";
import { stamp } from "@/lib/nube/api";
import { isoAt, NEVER } from "@/lib/nube/fusion";
import { LIST_SYNC_EVENT, noteDeletion, type ListSyncDetail } from "@/lib/nube/listas";
import { BT19_INSULATION_RESISTANCE } from "@/lib/normativa/itc-bt-19";
import { RCD_COMMON_SENSITIVITIES_MA } from "@/lib/normativa/pruebas";
import { agendaSites, browserStorage, type AgendaSite } from "@/lib/obras/agenda-obras";
import { useDropParam } from "@/components/obras/use-drop-param";
import { projectsSnapshot } from "@/lib/proyectos/almacen";
import { isProjectId, type ProjectSummary } from "@/lib/proyectos/proyectos";
import { cn } from "@/lib/utils";

const WORDS: SyncWords = { thisOne: "Esta acta", saved: "guardada", alone: "sola", it: "la", all: "las actas", adopt: "Pasarlas a mi cuenta" };

const STATUS_LABEL: Record<TestStatus, string> = { cumple: "Cumple", "no-cumple": "No cumple", pendiente: "Pendiente" };
const STATUS_CLASS: Record<TestStatus, string> = {
  cumple: "bg-ok-soft text-ok-text",
  "no-cumple": "bg-bad-soft text-bad-text",
  pendiente: "bg-muted text-muted-foreground",
};

const insulationOptions = BT19_INSULATION_RESISTANCE.map((row, index) => ({
  value: String(index) as "0" | "1" | "2",
  label: index === 0 ? "MBTS / MBTP" : index === 1 ? "Hasta 500 V" : "Más de 500 V",
  detail: `${row.testVoltageV} V · ${formatCompact(row.minMegaohm)} MΩ`,
}));

const okOptions = [
  { value: "ok", label: "Bien" },
  { value: "fail", label: "Mal" },
  { value: "pending", label: "Sin medir" },
] as const;

const subscribeNothing = () => () => {};

/** Acta de pruebas: solo en el navegador, porque todo vive en el dispositivo. */
export function ActaApp() {
  const isClient = useSyncExternalStore(
    subscribeNothing,
    () => true,
    () => false,
  );
  if (!isClient) return <Skeleton className="mt-8 h-[36rem] rounded-card" />;
  return <ActaEditor />;
}

function loadReports(): TestReport[] {
  return parseReports(browserStorage()?.getItem(REPORTS_STORAGE_KEY) ?? null);
}

/**
 * Con qué acta se abre: la que pide la dirección (`?abrir=` desde «Mis
 * proyectos»), una nueva para un proyecto (`?proyecto=`) o la última.
 */
function initialReport(reports: TestReport[]): TestReport {
  const params = new URLSearchParams(window.location.search);
  const wanted = params.get("abrir");
  const found = wanted ? reports.find((item) => item.id === wanted) : undefined;
  if (found) return found;
  const projectId = params.get("proyecto");
  if (projectId && isProjectId(projectId)) {
    const project = projectsSnapshot().list?.find((item) => item.id === projectId);
    return { ...emptyReport(todayIso(), lastMeasurer(reports)), projectId, title: project ? project.client || project.name : "", address: project?.address ?? "" };
  }
  // Desde la ficha de una obra: acta nueva con su cliente y su dirección
  const obra = params.get("obra");
  const site = obra ? agendaSites(browserStorage()).find((item) => item.installationId === obra) : undefined;
  if (site) return { ...emptyReport(todayIso(), lastMeasurer(reports)), installationId: site.installationId, title: site.clientName, address: site.address };
  return reports[0] ?? emptyReport(todayIso());
}

function ActaEditor() {
  const router = useRouter();
  const [reports, setReports] = useState<TestReport[]>(loadReports);
  const [report, setReport] = useState<TestReport>(() => initialReport(reports));
  const [sites] = useState<AgendaSite[]>(() => agendaSites(browserStorage()));
  useDropParam("obra");
  const [saveError, setSaveError] = useState<LocalSaveProblem | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  // Sube cuando llega de la cuenta una versión más nueva del acta abierta: los campos vuelven a leer sus valores
  const [revision, setRevision] = useState(0);
  const sync = useListSync(reportsAdapter);
  const branding = usePdfBranding(sync.inPaidProject(report));
  const { changed: syncChanged } = sync;

  const save = useCallback(() => {
    const next = upsertReport(loadReports(), report);
    const problem = saveLocal(REPORTS_STORAGE_KEY, JSON.stringify(next));
    setSaveError(problem);
    if (problem !== null) return false;
    setReports(next);
    syncChanged(report);
    return true;
  }, [report, syncChanged]);
  const { flush, discard } = usePendingSave(!reports.includes(report) && isoAt(report.updatedAt) > NEVER ? save : null);

  // Lo que llega de la cuenta (otro dispositivo): se vuelve a leer la lista y, si toca al acta abierta, se cambia
  const openId = useRef(report.id);
  useEffect(() => {
    openId.current = report.id;
  }, [report.id]);
  useEffect(() => {
    const onSync = (event: Event) => {
      const detail = (event as CustomEvent<ListSyncDetail>).detail;
      if (detail?.kind !== "acta") return;
      const next = loadReports();
      if (detail.removed.includes(openId.current)) discard();
      setReports(next);
      setReport((current) => {
        if (detail.removed.includes(current.id)) return next[0] ?? emptyReport(todayIso());
        if (!detail.updated.includes(current.id)) return current;
        const stored = next.find((item) => item.id === current.id);
        return stored && isoAt(stored.updatedAt) > isoAt(current.updatedAt) ? stored : current;
      });
      if (detail.updated.includes(openId.current) || detail.removed.includes(openId.current)) setRevision((value) => value + 1);
    };
    window.addEventListener(LIST_SYNC_EVENT, onSync);
    return () => window.removeEventListener(LIST_SYNC_EVENT, onSync);
  }, [discard]);

  const change = (recipe: (draft: TestReport) => void) =>
    setReport((current) => {
      const next = structuredClone(current);
      recipe(next);
      // Siempre después de la versión anterior, aunque la hubiera hecho otro con el reloj adelantado
      next.updatedAt = stamp(current.updatedAt);
      return next;
    });
  const changeCircuit = (id: string, recipe: (circuit: CircuitTest) => void) =>
    change((draft) => {
      const circuit = draft.circuits.find((item) => item.id === id);
      if (circuit) recipe(circuit);
    });
  const changeRcd = (id: string, recipe: (rcd: RcdTest) => void) =>
    change((draft) => {
      const rcd = draft.rcds.find((item) => item.id === id);
      if (rcd) recipe(rcd);
    });

  const evaluation = evaluateReport(report);
  const pending = evaluation.checks.filter((check) => check.status === "pendiente").length;
  const failing = evaluation.checks.filter((check) => check.status === "no-cumple");
  /** Lo que se dice bajo la casilla cuya medida no cumple. */
  const failureOf = (field: string): string | null => {
    const check = failing.find((item) => item.field === field);
    return check ? `No cumple: ${check.message}.` : null;
  };

  // El técnico y el aparato de medida suelen ser los mismos: salen de la última acta
  const newReport = () => { if (flush()) setReport(emptyReport(todayIso(), lastMeasurer(loadReports()))); };
  const deleteReport = () => {
    discard();
    const next = loadReports().filter((item) => item.id !== report.id);
    try {
      window.localStorage.setItem(REPORTS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Sin almacenamiento: no hay nada guardado que borrar
    }
    // Si estaba en la cuenta, se borra también de allí y de los demás dispositivos
    noteDeletion("acta", report.id, report.updatedAt);
    void deletePhotosOf(report.id).catch(() => {});
    syncChanged();
    setReports(next);
    setReport(next[0] ?? emptyReport(todayIso()));
  };

  const pickProject = (project: ProjectSummary | null) =>
    change((draft) => {
      draft.projectId = project?.id ?? null;
      if (project) {
        draft.title ||= project.client || project.name;
        draft.address ||= project.address;
      }
    });

  const pickSite = (installationId: string) => {
    const site = sites.find((item) => item.installationId === installationId);
    change((draft) => {
      draft.installationId = site?.installationId ?? null;
      if (site) {
        draft.title = site.clientName || draft.title;
        draft.address = site.address;
      }
    });
  };

  const pdfName = `acta-pruebas-${(report.title || "obra").toLowerCase().replace(/[^a-z0-9áéíóúüñ]+/gi, "-")}-${report.date}.pdf`;

  const buildPdf = async () => {
    const { testReportPdf } = await import("@/lib/acta/pdf");
    // Si las fotos no se pueden leer, el acta sale igual, sin ellas
    return testReportPdf(report, undefined, branding, await photosForPdf(report.photos).catch(() => []));
  };

  const downloadPdf = async () => {
    setPdfError(null);
    setDownloading(true);
    try {
      const bytes = await buildPdf();
      await saveFile(pdfName, new Blob([bytes.slice().buffer], { type: "application/pdf" }));
    } catch (cause) {
      countError(cause);
      setPdfError(cause instanceof SaveError ? cause.message : "No se ha podido preparar el PDF. Comprueba la conexión y vuelve a pulsar.");
    } finally {
      setDownloading(false);
    }
  };

  const sendToDossier = () => {
    const problem = saveLocal(REPORT_TO_DOSSIER_KEY, JSON.stringify(report));
    if (problem !== null) {
      setSaveError(problem);
      return;
    }
    router.push("/documentos");
  };

  // Clave de los campos numéricos: al cambiar de acta vuelven a leer sus valores
  const k = (id: string) => `${report.id}-${revision}-${id}`;

  return (
    <div className="mt-8 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] lg:gap-8">
      <div className="grid min-w-0 gap-6">
        <LocalSaveNotice problem={saveError} />
        <OtherAccountNotice sync={sync} words={WORDS} />

        {/* Actas guardadas */}
        <div className="flex flex-wrap items-end gap-3">
          {reports.length > 0 ? (
            <label className="grid min-w-0 flex-1 basis-60 grid-cols-[minmax(0,1fr)] gap-1.5 text-[0.9375rem] font-medium text-foreground">
              Actas guardadas
              <select
                value={report.id}
                onChange={(event) => {
                  const found = reports.find((item) => item.id === event.target.value);
                  if (found && flush()) setReport(found);
                }}
                className="h-[3.25rem] rounded-control border-[1.5px] border-input bg-card px-3 text-base"
              >
                {reports.some((item) => item.id === report.id) ? null : <option value={report.id}>Acta nueva</option>}
                {reports.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.date.split("-").reverse().join("/")} · {item.title || "Sin nombre"}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <Button variant="outline" onClick={newReport}>
            <Plus aria-hidden />
            Nueva acta
          </Button>
        </div>

        <Card className="grid gap-5 p-4 sm:p-6">
          <h2 className="panel-title">Obra</h2>
          {sites.length > 0 ? (
            <label className="grid grid-cols-[minmax(0,1fr)] gap-1.5 text-[0.9375rem] font-medium text-foreground">
              Instalación de la agenda
              <select
                value={report.installationId ?? ""}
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
          {report.installationId && sites.some((site) => site.installationId === report.installationId) ? (
            <a href={`/obras?id=${encodeURIComponent(report.installationId)}`} className="-mt-3 text-sm font-semibold text-primary-text underline underline-offset-2">
              Ver la ficha de esta obra
            </a>
          ) : null}
          <div className="grid gap-5 sm:grid-cols-2">
            <TextField label="Obra o titular" value={report.title} onChange={(value) => change((draft) => void (draft.title = value))} />
            <TextField label="Fecha de las pruebas" type="date" max="9999-12-31" value={report.date} onChange={(value) => change((draft) => void (draft.date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : draft.date))} />
          </div>
          <TextField label="Dirección" value={report.address} onChange={(value) => change((draft) => void (draft.address = value))} />
          {sync.signedIn ? (
            <ProjectSelect
              value={report.projectId}
              projects={sync.projects}
              loading={sync.projectsLoading}
              onChange={pickProject}
              hint="Para tenerla junto al expediente en «Mis proyectos»."
            />
          ) : null}
          <div className="grid gap-5 sm:grid-cols-2">
            <TextField label="Técnico que mide" value={report.tester} onChange={(value) => change((draft) => void (draft.tester = value))} />
            <TextField
              label="Aparato de medida"
              value={report.instrument}
              onChange={(value) => change((draft) => void (draft.instrument = value))}
              hint="Marca, modelo, número de serie y fecha de calibración."
            />
          </div>
        </Card>

        <Card className="grid gap-5 p-4 sm:p-6">
          <h2 className="panel-title">Aislamiento y continuidad</h2>
          <SegmentedField
            label="Tensión nominal de la instalación"
            options={insulationOptions}
            value={String(report.insulationClass) as "0" | "1" | "2"}
            onChange={(value) => change((draft) => void (draft.insulationClass = Number(value) as 0 | 1 | 2))}
          />
          <p className="-mt-2 text-sm leading-snug text-muted-foreground">
            Ensayo a {evaluation.testVoltageV} V en continua; cada circuito debe dar al menos{" "}
            {formatCompact(evaluation.minInsulationMohm)} MΩ (ITC-BT-19, apdo. 2.9, tabla 3).
          </p>
          <ul className="grid gap-4">
            {report.circuits.map((circuit, index) => (
              <li key={circuit.id} className="grid gap-3 rounded-control border border-border p-3 sm:p-4">
                <div className="flex items-end gap-2">
                  <TextField
                    className="min-w-0 flex-1"
                    label={`Circuito ${index + 1}`}
                    value={circuit.name}
                    onChange={(value) => changeCircuit(circuit.id, (item) => void (item.name = value))}
                  />
                  <button
                    type="button"
                    onClick={() => change((draft) => void (draft.circuits = draft.circuits.filter((item) => item.id !== circuit.id)))}
                    className="inline-flex size-[3.25rem] shrink-0 items-center justify-center rounded-control text-muted-foreground hover:bg-muted hover:text-foreground"
                    aria-label={`Quitar ${circuit.name || `el circuito ${index + 1}`}`}
                  >
                    <Trash2 aria-hidden className="size-5" />
                  </button>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <MeasureField
                    key={k(`${circuit.id}-ais`)}
                    label="Aislamiento"
                    unit="MΩ"
                    value={circuit.insulationMohm}
                    onValue={(value) => changeCircuit(circuit.id, (item) => void (item.insulationMohm = value))}
                    help="Entre conductores activos y tierra, con el medidor de aislamiento. Si el aparato marca «>», escribe ese valor."
                    failure={failureOf(`${circuit.id}:aislamiento`)}
                  />
                  <SegmentedField
                    // A la altura de la casilla de al lado, que lleva el botón de ayuda
                    className="sm:[&>legend]:mb-0 sm:[&>legend]:min-h-9 sm:[&>legend]:pt-[0.4375rem]"
                    label="Continuidad del conductor de protección"
                    options={okOptions}
                    value={circuit.continuity}
                    onChange={(value) => changeCircuit(circuit.id, (item) => void (item.continuity = value))}
                  />
                </div>
              </li>
            ))}
          </ul>
          <Button
            variant="outline"
            disabled={report.circuits.length >= MAX_CIRCUITS}
            onClick={() =>
              change((draft) => void draft.circuits.push({ id: newId("c"), name: "", insulationMohm: null, continuity: "pending" }))
            }
          >
            <Plus aria-hidden />
            Añadir circuito
          </Button>
        </Card>

        <Card className="grid gap-5 p-4 sm:p-6">
          <h2 className="panel-title">Puesta a tierra</h2>
          <MeasureField
            key={k("tierra")}
            label="Resistencia de tierra"
            unit="Ω"
            value={report.earthOhm}
            onValue={(value) => change((draft) => void (draft.earthOhm = value))}
            help="Medida con el telurómetro o el comprobador de instalaciones."
            failure={failureOf("tierra")}
          />
          <ToggleField
            label="Local o emplazamiento conductor"
            detail="Tensión de contacto de 24 V en vez de 50 V (ITC-BT-18, apdo. 9)"
            checked={report.conductiveLocation}
            onChange={(value) => change((draft) => void (draft.conductiveLocation = value))}
          />
          {evaluation.maxEarthOhm !== null ? (
            <p className="text-sm leading-snug text-muted-foreground">
              Con el diferencial de {formatCompact(evaluation.worstSensitivityMa ?? 0)} mA la tierra puede llegar a{" "}
              <strong className="font-mono text-foreground">{formatCompact(evaluation.maxEarthOhm, 0)} Ω</strong> (RA · IΔn ≤{" "}
              {evaluation.touchVoltageV} V, ITC-BT-24).
            </p>
          ) : null}
        </Card>

        <Card className="grid gap-5 p-4 sm:p-6">
          <h2 className="panel-title">Diferenciales</h2>
          <ul className="grid gap-4">
            {report.rcds.map((rcd, index) => (
              <li key={rcd.id} className="grid gap-3 rounded-control border border-border p-3 sm:p-4">
                <div className="flex items-end gap-2">
                  <TextField
                    className="min-w-0 flex-1"
                    label={`Diferencial ${index + 1}`}
                    value={rcd.name}
                    onChange={(value) => changeRcd(rcd.id, (item) => void (item.name = value))}
                  />
                  <button
                    type="button"
                    onClick={() => change((draft) => void (draft.rcds = draft.rcds.filter((item) => item.id !== rcd.id)))}
                    className="inline-flex size-[3.25rem] shrink-0 items-center justify-center rounded-control text-muted-foreground hover:bg-muted hover:text-foreground"
                    aria-label={`Quitar ${rcd.name || `el diferencial ${index + 1}`}`}
                  >
                    <Trash2 aria-hidden className="size-5" />
                  </button>
                </div>
                <div className="grid gap-3 sm:grid-cols-3">
                  <MeasureField
                    key={k(`${rcd.id}-s`)}
                    label="Sensibilidad"
                    unit="mA"
                    value={rcd.sensitivityMa}
                    onValue={(value) => changeRcd(rcd.id, (item) => void (item.sensitivityMa = value))}
                    help="IΔn de la placa del diferencial."
                    suggestions={RCD_COMMON_SENSITIVITIES_MA.map(String)}
                  />
                  <MeasureField
                    key={k(`${rcd.id}-t`)}
                    label="Tiempo de disparo"
                    unit="ms"
                    value={rcd.tripTimeMs}
                    onValue={(value) => changeRcd(rcd.id, (item) => void (item.tripTimeMs = value))}
                    help="Con 1 × IΔn."
                    failure={failureOf(`${rcd.id}:tiempo`)}
                  />
                  <MeasureField
                    key={k(`${rcd.id}-i`)}
                    label="Corriente de disparo"
                    unit="mA"
                    value={rcd.tripCurrentMa}
                    onValue={(value) => changeRcd(rcd.id, (item) => void (item.tripCurrentMa = value))}
                    help="Prueba en rampa: corriente a la que salta. Opcional."
                    failure={failureOf(`${rcd.id}:corriente`)}
                  />
                </div>
                <SegmentedField
                  label="Botón de prueba"
                  options={okOptions}
                  value={rcd.testButton}
                  onChange={(value) => changeRcd(rcd.id, (item) => void (item.testButton = value))}
                />
              </li>
            ))}
          </ul>
          <Button
            variant="outline"
            disabled={report.rcds.length >= MAX_RCDS}
            onClick={() =>
              change(
                (draft) =>
                  void draft.rcds.push({
                    id: newId("d"),
                    name: `Diferencial ${draft.rcds.length + 1}`,
                    sensitivityMa: 30,
                    tripTimeMs: null,
                    tripCurrentMa: null,
                    testButton: "pending",
                  }),
              )
            }
          >
            <Plus aria-hidden />
            Añadir diferencial
          </Button>
          <p className="text-sm leading-snug text-muted-foreground">
            El tiempo (300 ms con 1 × IΔn) y la corriente de disparo (más de la mitad de IΔn y como mucho IΔn) son los de la
            norma de producto del diferencial según los fabricantes; falta leerlos en la norma. Valen para diferenciales de tipo
            general: los selectivos (S) tardan más a propósito.
          </p>
        </Card>

        <Card className="grid gap-4 p-4 sm:p-6">
          <h2 className="panel-title">Fotos</h2>
          <PhotoField key={report.id} owner="acta" ownerId={report.id} photos={report.photos} onChange={(recipe) => change((draft) => void (draft.photos = recipe(draft.photos)))} />
        </Card>

        <Card className="p-4 sm:p-6">
          <TextAreaField label="Observaciones" value={report.notes} onChange={(value) => change((draft) => void (draft.notes = value))} />
        </Card>
      </div>

      {/* Resumen: fijo a la derecha en el escritorio */}
      <aside className="grid gap-4 lg:sticky lg:top-24">
        <Card className="overflow-hidden">
          <div data-theme="dark" className="bg-display p-5 text-on-display">
            <p className="label-instrument text-on-display-muted">Resultado del acta</p>
            <p className="font-display mt-2 text-[2.5rem] leading-none font-extrabold">{STATUS_LABEL[evaluation.status]}</p>
            <p className="mt-1 text-sm text-on-display-muted">
              {failing.length > 0
                ? `${failing.length} ${failing.length === 1 ? "prueba no cumple" : "pruebas no cumplen"}`
                : pending > 0
                  ? `${pending} ${pending === 1 ? "prueba pendiente" : "pruebas pendientes"}`
                  : "Todas las pruebas cumplen"}
            </p>
          </div>
          <ul tabIndex={0} aria-label="Comprobaciones" className="max-h-80 divide-y divide-border overflow-y-auto">
            {evaluation.checks.map((check) => (
              <li key={check.subject} className="flex items-start justify-between gap-3 px-4 py-2.5 text-sm">
                <span className="min-w-0">
                  <span className="block font-medium text-foreground">{check.subject}</span>
                  <span className="block text-muted-foreground">{check.message}</span>
                </span>
                <span className={cn("shrink-0 rounded-tag px-2 py-0.5 text-xs font-semibold", STATUS_CLASS[check.status])}>
                  {STATUS_LABEL[check.status]}
                </span>
              </li>
            ))}
          </ul>
          <div className="grid gap-2.5 border-t border-border p-4">
            <Button variant="accent" size="lg" block onClick={sendToDossier}>
              <ClipboardCheck aria-hidden />
              Pasar al certificado y la memoria
            </Button>
            <Button variant="outline" block loading={downloading} onClick={downloadPdf}>
              <FileDown aria-hidden />
              Descargar el acta en PDF
            </Button>
            {pdfError ? (
              <p role="alert" className="text-sm font-medium text-bad-text">
                {pdfError}
              </p>
            ) : null}
            <SendButton
              block
              label="Enviar el acta"
              prepare={async () => pdfFile(await buildPdf(), pdfName)}
              text={testReportShareText({ title: report.title, date: report.date })}
              stamp={report.updatedAt}
            />
            <DeleteButton key={report.id} block label="Borrar esta acta" onConfirm={deleteReport} />
            {/* Un acta nueva sin tocar aún no está guardada en ningún sitio: no se dice nada */}
            {isoAt(report.updatedAt) > NEVER && saveError === null ? (
              <SyncNote sync={sync} item={report} words={WORDS} unsaved={reports.find((item) => item.id === report.id)?.updatedAt !== report.updatedAt} />
            ) : null}
            <p className="text-xs leading-snug text-muted-foreground">
              «Pasar al certificado» rellena las verificaciones del expediente de documentos con el aislamiento más bajo, la
              tierra, los diferenciales y la continuidad.
            </p>
          </div>
        </Card>
      </aside>
    </div>
  );
}
