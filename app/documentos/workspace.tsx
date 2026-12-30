"use client";

// Generador de la memoria técnica de diseño y del certificado de instalación:
// el formulario del expediente a un lado y, al otro, las comprobaciones y los
// documentos tal como saldrán en el PDF. Todo se calcula en el navegador
// (/lib/documentos) y el borrador se guarda en el propio dispositivo.

import { Versiones } from "@/components/nube/versiones";
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, FileDown, FileText, FileUp, Map as MapIcon, RotateCcw, Undo2 } from "lucide-react";
import { Notice } from "@/components/calculadora/notice";
import { useAccount } from "@/components/cuentas/use-account";
import { useBrand } from "@/components/marca/use-brand";
import { StatusLight } from "@/components/calculadora/status-light";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { DISCLAIMER } from "@/config/sitio";
import type { ComplianceStatus } from "@/lib/calc/tipos";
import { formatCompact, formatNumber } from "@/lib/formato";
import { worstStatus, type Check, type FormSection as SectionId } from "@/lib/documentos/calculo";
import { dossierFromPlan, type PlanImport } from "@/lib/documentos/desde-plano";
import { missingData, type MissingItem } from "@/lib/documentos/pendientes";
import { buildDocuments } from "@/lib/documentos/documentos";
import { hasOwnBranding } from "@/lib/cuentas/cuenta";
import { sha256Hex } from "@/lib/cuentas/limites";
import { DOSSIER_DRAFT_KEY, emptyDossier, exampleDossier, makeId, parseDossier, todayIso, type ExampleName } from "@/lib/documentos/expediente";
import { applyHandoff, MEMORIA_HANDOFF_KEY, parseHandoff, type MemoriaHandoff } from "@/lib/documentos/traer";
import { dossierIdentity, isExampleDossier } from "@/lib/documentos/huella";
import { claimDraft } from "@/lib/documentos/pestana";
import { KIND_NAMES } from "@/lib/documentos/modelos/hojas";
import type { Dossier } from "@/lib/documentos/tipos";
import {
  findReportForDossier,
  parseReport,
  parseReports,
  REPORT_TO_DOSSIER_KEY,
  reportFromDossier,
  REPORTS_STORAGE_KEY,
  reportIssues,
  reportToVerification,
  upsertReport,
  type TestReport,
} from "@/lib/acta/acta";
import { saveLocal, type LocalSaveProblem } from "@/lib/dispositivo/guardar";
import { DeviceSaveStatus } from "@/components/nube/device-save-status";
import { usePendingSave } from "@/lib/dispositivo/use-guardado-local";
import { currentBrand } from "@/lib/marca/almacen";
import { fillInstaller } from "@/lib/marca/marca";
import { parsePlanExtract, PLAN_EXTRACT_STORAGE_KEY, PLAN_IMPORT_PENDING_KEY, type PlanExtract } from "@/lib/planos/extracto";
import { PLAN_SKETCHES_STORAGE_KEY, readUnitSketches } from "@/lib/planos/lamina/boceto";
import { catalogStart } from "@/lib/presupuesto/catalogo";
import { BUDGET_DETAILS_KEY, budgetForPlan, parseSavedBudgets, SAVED_BUDGETS_KEY } from "@/lib/presupuesto/guardados";
import { buildBudget, DEFAULT_BUDGET_SETTINGS } from "@/lib/presupuesto/presupuesto";
import { readTariffData } from "@/lib/presupuesto/tarifa";
import { readLink, writeLink } from "@/lib/proyectos/almacen";
import { loadAgenda } from "@/lib/agenda/almacen";
import { openObra } from "@/lib/obras/abrir";
import { parsePreviousDossier, PREVIOUS_DOSSIER_KEY, upsertObraDossier } from "@/lib/obras/memorias";
import { loadObraDossiers, saveObraDossier, writeObraDossiers } from "@/components/obras/memorias-obra";
import { siteLine } from "@/lib/proyectos/proyectos";
import { cn } from "@/lib/utils";
import { FormSection, StatusDot } from "./campos";
import { CircuitsSection } from "./circuitos";
import { SaveError, saveFile } from "./descargar";
import { DocumentsView } from "./documentos-vista";
import { PaperworkPanel, type PlanBudget } from "./papeleo";
import { ProjectBar, useProjectLink } from "./proyecto";
import { AgendaHolderBar } from "./agenda-obra";
import { BoardSection, HolderSection, InstallerSection, KindSection, LinkSection, SignatureSection, SiteSection, SpecialSection, VerificationSection } from "./formulario";
import type { UpdateDossier } from "./tipos";

/** Clave del borrador en el almacenamiento del navegador. */
const STORAGE_KEY = DOSSIER_DRAFT_KEY;

/** Nombre del titular de los expedientes de ejemplo: mientras siga puesto, se avisa de que los datos son inventados. */
const EXAMPLE_HOLDER = exampleDossier("dwelling", "2000-01-01").holder.name;

const SECTIONS: ReadonlyArray<{ id: SectionId; title: string }> = [
  { id: "tipo", title: "Comunidad y tipo de instalación" },
  { id: "titular", title: "Titular" },
  { id: "emplazamiento", title: "Emplazamiento y suministro" },
  { id: "instalador", title: "Empresa instaladora" },
  { id: "enlace", title: "Derivación individual, contadores y tierra" },
  { id: "cuadro", title: "Cuadro general" },
  { id: "circuitos", title: "Circuitos" },
  { id: "especiales", title: "Baños, locales especiales y otras instalaciones" },
  { id: "verificaciones", title: "Verificaciones para el certificado" },
  { id: "firma", title: "Croquis, fecha y firma" },
];

function loadDraft(): Dossier | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? parseDossier(raw) : null;
  } catch {
    return null;
  }
}

/** Expediente en blanco, con la empresa instaladora ya rellena si está guardada en la cuenta. */
function blankDossier(region?: Dossier["region"]): Dossier {
  const dossier = emptyDossier();
  if (region) dossier.region = region;
  dossier.installer = fillInstaller(dossier.installer, currentBrand()).installer;
  return dossier;
}

/** Lo ya escrito en cada apartado, para verlo con el apartado cerrado. */
/** Último resumen sacado de /planos, si lo hay. */
function loadPlanExtract(): PlanExtract | null {
  try {
    return parsePlanExtract(window.localStorage.getItem(PLAN_EXTRACT_STORAGE_KEY));
  } catch {
    return null;
  }
}

/** Pasa el plano al expediente, con la empresa de la cuenta y el croquis que dejó /planos con ese mismo resumen. */
function fromPlan(extract: PlanExtract, base: Dossier): PlanImport {
  let saved: string | null = null;
  try {
    saved = window.localStorage.getItem(PLAN_SKETCHES_STORAGE_KEY);
  } catch {
    // Sin acceso al almacén: el expediente sale sin dibujo
  }
  return dossierFromPlan(extract, base, { brand: currentBrand(), sketches: readUnitSketches(saved, extract.createdAt) });
}

/** Datos traídos del plano: lo que se ha rellenado y el expediente de antes, para deshacerlo. */
interface PlanImportState {
  /** Título del aviso: «Datos traídos del plano: Piso 2.º A». */
  title: string;
  filled: string[];
  review: string[];
  previous: Dossier;
  /** Apartados que se abren al llegar (los que ha cambiado). */
  sections?: SectionId[];
}

/**
 * Se llega desde /planos: hay que traer sus datos al abrir. Lo dice el aviso
 * que deja /planos (al navegar dentro de la web la dirección nueva aún no está
 * puesta cuando se pinta la página) o «?desde=plano» en la dirección.
 */
/** Acta de pruebas que se mandó desde /acta-pruebas (se borra después de pintar, ver Editor). */
function takePendingReport(): TestReport | null {
  try {
    return parseReport(window.localStorage.getItem(REPORT_TO_DOSSIER_KEY));
  } catch {
    return null;
  }
}

/** Circuito o cuadro que se mandó desde una calculadora o desde /cuadro (se borra después de pintar, ver Editor). */
function takeHandoff(): MemoriaHandoff | null {
  try {
    return parseHandoff(window.localStorage.getItem(MEMORIA_HANDOFF_KEY));
  } catch {
    return null;
  }
}

function arrivedFromPlan(): boolean {
  try {
    if (window.sessionStorage.getItem(PLAN_IMPORT_PENDING_KEY) === "documentos") return true;
  } catch {
    // Sin almacenamiento: queda la dirección
  }
  return new URLSearchParams(window.location.search).get("desde") === "plano";
}

/**
 * ¿El expediente abierto es ya de una obra? (Tiene titular, dirección o
 * mediciones, o es un proyecto de la cuenta.) Entonces, al llegar con un plano,
 * se pregunta si el plano es de esa obra antes de mezclarlos.
 */
function belongsToJob(dossier: Dossier): boolean {
  if (isExampleDossier(dossier)) return false;
  const { holder, site, verification } = dossier;
  if (holder.name.trim() || holder.idNumber.trim() || site.address.trim()) return true;
  if (verification.insulationMohm !== null || verification.earthResistanceOhm !== null) return true;
  try {
    return readLink() !== null;
  } catch {
    return false;
  }
}

/** Cómo se llama la obra del expediente abierto, para preguntar por ella. */
function jobName(dossier: Dossier): string {
  return dossier.holder.name.trim() || dossier.site.address.trim() || "otra obra";
}

/** Lee un dato del almacenamiento del navegador; `null` si no deja. */
function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function sectionSummary(id: SectionId, dossier: Dossier): string {
  const join = (parts: Array<string | null | false>) => parts.filter(Boolean).join(" · ");
  switch (id) {
    case "tipo":
      return join([
        KIND_NAMES[dossier.kind],
        dossier.supply.lineType === "singlePhase" ? "monofásico" : "trifásico",
        dossier.supply.plannedPowerW !== null && `${formatCompact(dossier.supply.plannedPowerW / 1000, 3)} kW`,
      ]);
    case "titular":
      return dossier.holder.name || "Sin rellenar";
    case "emplazamiento":
      return join([dossier.site.address, dossier.site.town]) || "Sin rellenar";
    case "instalador":
      return dossier.installer.company || dossier.installer.installerName || "Sin rellenar";
    case "enlace":
      return (
        join([
          dossier.link.di.sectionMm2 !== null && `DI de ${formatCompact(dossier.link.di.sectionMm2)} mm²`,
          dossier.link.di.lengthM !== null && `${formatCompact(dossier.link.di.lengthM)} m`,
          dossier.link.earth.resistanceOhm !== null && `tierra ${formatCompact(dossier.link.earth.resistanceOhm, 1)} Ω`,
        ]) || "Sin rellenar"
      );
    case "cuadro":
      return join([
        dossier.board.mainBreakerA !== null && `IGA ${formatCompact(dossier.board.mainBreakerA)} A`,
        `${dossier.board.rcds.length} ${dossier.board.rcds.length === 1 ? "diferencial" : "diferenciales"}`,
      ]);
    case "circuitos":
      return dossier.circuits.length === 0 ? "Sin circuitos" : `${dossier.circuits.length} ${dossier.circuits.length === 1 ? "circuito" : "circuitos"}`;
    case "especiales": {
      const count =
        (dossier.bathroom.present ? 1 : 0) + dossier.specialPremises.length + dossier.otherInstallations.length + (dossier.pool.present ? 1 : 0) + (dossier.ev.present ? 1 : 0);
      return count === 0 ? "Nada marcado" : `${count} ${count === 1 ? "marcado" : "marcados"}`;
    }
    case "verificaciones":
      return (
        join([
          dossier.verification.insulationMohm !== null && `aislamiento ${formatCompact(dossier.verification.insulationMohm)} MΩ`,
          dossier.verification.earthResistanceOhm !== null && `tierra ${formatCompact(dossier.verification.earthResistanceOhm, 1)} Ω`,
        ]) || "Sin medir todavía"
      );
    case "firma":
      return join([dossier.sketches.length > 0 ? "Croquis dibujado" : "", dossier.signature.place, dossier.signature.date.split("-").reverse().join("/")]);
  }
}

const noSubscription = () => () => {};

/** Obra de la agenda cuya memoria se pide abrir con «?obra=». */
function obraParam(): string | null {
  const value = new URLSearchParams(window.location.search).get("obra");
  return value && /^[A-Za-z0-9_.:-]{1,80}$/.test(value) ? value : null;
}

/** Lo que se cuenta al abrir la memoria de una obra desde su ficha. */
interface ObraOpened {
  installationId: string | null;
  address: string;
  /** La obra no tenía memoria: se ha empezado con los datos de la agenda. */
  created: boolean;
  /** Había otro expediente sin obra: se puede volver a él. */
  canGoBack: boolean;
  /** La memoria que había abierta era de otra obra y se ha quedado guardada con ella. */
  previousObraId: string | null;
  /** La obra ya no está en la agenda. */
  missing: boolean;
}

/**
 * Pone en el borrador la memoria de una obra de la agenda (la guardada con
 * ella o una nueva con sus datos). Lo que había se guarda con su obra o se
 * aparta para poder volver. Escribe en el navegador antes de pintar, para que
 * recargar no vuelva al borrador anterior.
 */
function openObraDraft(draft: Dossier, installationId: string): { dossier: Dossier; opened: ObraOpened | null } {
  let agendaRaw: Storage | null = null;
  try {
    agendaRaw = window.localStorage;
  } catch {
    agendaRaw = null;
  }
  const agenda = loadAgenda(agendaRaw).data;
  const result = openObra({
    draft,
    draftProject: readLink(),
    list: loadObraDossiers(),
    agenda,
    installationId,
    blank: blankDossier(draft.region),
    now: new Date().toISOString(),
  });
  if (result.kind === "ya-abierta") return { dossier: draft, opened: null };
  if (result.kind === "sin-obra") {
    return { dossier: draft, opened: { installationId: null, address: "", created: false, canGoBack: false, previousObraId: null, missing: true } };
  }
  // La de esta obra queda guardada con ella desde ya (su ficha la ve aunque no se toque)
  writeObraDossiers(upsertObraDossier(result.list, { installationId, at: new Date().toISOString(), dossier: result.dossier, project: result.project }));
  try {
    if (result.previous) window.localStorage.setItem(PREVIOUS_DOSSIER_KEY, JSON.stringify(result.previous));
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(result.dossier));
  } catch {
    // Sin almacenamiento: la memoria vale mientras la página siga abierta
  }
  writeLink(result.project);
  const installation = agenda.installations.find((item) => item.id === installationId);
  return {
    dossier: result.dossier,
    opened: {
      installationId,
      address: installation?.address ?? "",
      created: result.created,
      canGoBack: result.previous !== null,
      previousObraId: result.previousObraId,
      missing: false,
    },
  };
}

interface DocumentWorkspaceProps {
  /** Carpeta de la que cuelgan los impresos oficiales (vacía en la web). */
  assetBase?: string;
}

/**
 * El borrador vive en el navegador, así que el formulario solo se monta
 * cuando la página ya está en él: antes se ve un hueco del mismo tamaño.
 */
export function DocumentWorkspace({ assetBase = "" }: DocumentWorkspaceProps) {
  const inBrowser = useSyncExternalStore(
    noSubscription,
    () => true,
    () => false,
  );
  if (!inBrowser) {
    return (
      // La altura es la del expediente en blanco: si es menos, lo de debajo salta al montarlo
      <div className="grid min-h-[210rem] content-start gap-5 lg:min-h-[120rem] lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
        <Skeleton className="h-[32rem] rounded-card" />
        <Skeleton className="hidden h-[32rem] rounded-card lg:block" />
      </div>
    );
  }
  return <Editor assetBase={assetBase} />;
}

function Editor({ assetBase }: { assetBase: string }) {
  // Al llegar desde /planos, el plano se aplica sobre el borrador que hubiera (titular e instalador se conservan)
  const [initial] = useState(() => {
    const stored = loadDraft() ?? blankDossier();
    // Desde la ficha de una obra: su memoria pasa a ser el borrador
    const obraId = obraParam();
    const fromObra = obraId ? openObraDraft(stored, obraId) : null;
    const draft = fromObra?.dossier ?? stored;
    const obraOpened = fromObra?.opened ?? null;
    // Desde el acta de pruebas: sus mediciones pasan a las verificaciones
    const report = takePendingReport();
    if (report) {
      const dossier = structuredClone(draft);
      dossier.verification = reportToVerification(report, draft.verification);
      const v = dossier.verification;
      const filled = [
        v.insulationMohm !== null && `Aislamiento: ${formatCompact(v.insulationMohm)} MΩ (el más bajo medido)`,
        v.earthResistanceOhm !== null && `Resistencia de tierra: ${formatCompact(v.earthResistanceOhm, 1)} Ω`,
        `Diferenciales: ${v.rcdTripOk ? "todos correctos" : "alguno sin probar o que no cumple"}`,
        `Continuidad de los conductores de protección: ${v.continuityOk ? "correcta" : "falta alguna o hay un fallo"}`,
      ].filter((line): line is string => Boolean(line));
      const review = reportIssues(report);
      if (report.conductiveLocation !== dossier.link.earth.conductiveLocation) {
        review.push(
          report.conductiveLocation
            ? "El acta está hecha para un emplazamiento conductor (24 V) y esta memoria no. Si lo es, márcalo en la puesta a tierra."
            : "Esta memoria está marcada como emplazamiento conductor (24 V) y el acta no. Comprueba cuál es el bueno.",
        );
      }
      return {
        dossier,
        planImport: { title: `Datos traídos del acta de pruebas${report.title ? `: ${report.title}` : ""}`, filled, review, previous: draft },
        pendingPlan: null,
        obraOpened,
      };
    }
    // Desde una calculadora o desde /cuadro: el circuito o el cuadro entran en el borrador (sobre el ejemplo no: sus datos son inventados)
    const handoff = takeHandoff();
    if (handoff) {
      const base = isExampleDossier(draft) ? blankDossier(draft.region) : draft;
      const applied = applyHandoff(base, handoff, makeId);
      const where = base === draft && belongsToJob(draft) ? ` (expediente de «${jobName(draft)}»)` : "";
      return {
        dossier: applied.dossier,
        planImport: { title: `${applied.title}${where}`, filled: applied.filled, review: applied.review, previous: draft, sections: applied.sections },
        pendingPlan: null,
        obraOpened,
      };
    }
    const extract = arrivedFromPlan() ? loadPlanExtract() : null;
    if (!extract) return { dossier: draft, planImport: null, pendingPlan: null, obraOpened };
    // El expediente abierto ya es de una obra: antes de mezclar, se pregunta si el plano es de ella
    if (belongsToJob(draft)) return { dossier: draft, planImport: null, pendingPlan: extract, obraOpened };
    // Sobre el ejemplo no: sus datos son inventados
    const base = isExampleDossier(draft) ? blankDossier(draft.region) : draft;
    const imported = fromPlan(extract, base);
    return {
      dossier: imported.dossier,
      planImport: { title: `Datos traídos del plano: ${extract.unitName}`, filled: imported.filled, review: imported.review, previous: draft },
      pendingPlan: null,
      obraOpened,
    };
  });
  // Después de abrir: el borrador que se acaba de dejar guardado ya es de esta pestaña
  const [draftClaim] = useState(claimDraft);
  const [obraOpened, setObraOpened] = useState<ObraOpened | null>(initial.obraOpened);
  const router = useRouter();
  const [dossier, setDossier] = useState<Dossier>(initial.dossier);
  const [planImport, setPlanImport] = useState<PlanImportState | null>(initial.planImport);
  /** Plano recién llegado que espera a saber si es de la obra abierta o de otra. */
  const [pendingPlan, setPendingPlan] = useState<PlanExtract | null>(initial.pendingPlan);
  const [actionError, setActionError] = useState<string | null>(null);
  const [planExtract] = useState<PlanExtract | null>(loadPlanExtract);
  const [openSections, setOpenSections] = useState<ReadonlySet<SectionId>>(() => new Set<SectionId>(initial.planImport?.sections ?? ["tipo"]));
  const [openCircuits, setOpenCircuits] = useState<ReadonlySet<string>>(() => new Set());
  const [confirmReset, setConfirmReset] = useState(false);
  // En el móvil, ejemplos, copias y proyecto van plegados para que el formulario quede arriba
  const [filesOpen, setFilesOpen] = useState(false);
  const [showPassed, setShowPassed] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const update: UpdateDossier = useCallback((recipe) => {
    setDossier((current) => {
      const next = structuredClone(current);
      recipe(next);
      return next;
    });
  }, []);

  // El cálculo y los documentos van un paso por detrás de lo que se teclea, para que escribir no se atasque
  const deferred = useDeferredValue(dossier);

  // Marca propia: con Pro, o si este expediente ya se pagó con un documento
  // suelto, las hojas llevan el logo de la cuenta y no la marca de InstalaCalc.
  const { user, account } = useAccount();
  const { brand } = useBrand();
  const identity = useMemo(() => dossierIdentity(deferred), [deferred]);
  const [docKey, setDocKey] = useState<{ identity: string; key: string } | null>(null);
  useEffect(() => {
    let cancelled = false;
    sha256Hex(identity).then(
      (key) => {
        if (!cancelled) setDocKey({ identity, key });
      },
      () => {
        // Sin huella (navegador muy antiguo): solo cuenta el plan
      },
    );
    return () => {
      cancelled = true;
    };
  }, [identity]);
  const ownBranding = hasOwnBranding(account, docKey?.identity === identity ? docKey.key : null);
  const logo = brand?.logo ?? null;
  const shownLogo = ownBranding ? logo : null;

  const set = useMemo(() => buildDocuments(deferred, { logo: shownLogo }), [deferred, shownLogo]);
  const { result, documentation } = set;

  // Borrador en el dispositivo
  const [draftError, setDraftError] = useState<LocalSaveProblem | null>(null);
  const [savedDraft, setSavedDraft] = useState<Dossier | null>(null);
  /** Otra pestaña ha abierto o cambiado un expediente: aquí no se guarda hasta que se elija. */
  const [draftTaken, setDraftTaken] = useState(false);
  const saveDraft = useCallback(() => {
    if (draftClaim.lost()) {
      setDraftTaken(true);
      return false;
    }
    // Si es de una obra de la agenda, se guarda también con ella (para abrirla desde su ficha)
    const problem = saveLocal(STORAGE_KEY, JSON.stringify(dossier)) ?? saveObraDossier(dossier, readLink());
    draftClaim.claim();
    setDraftTaken(false);
    setDraftError(problem);
    if (problem === null) setSavedDraft(dossier);
    return problem === null;
  }, [dossier, draftClaim]);
  // Leer un borrador no es editarlo. Otra pestaña puede haberlo cambiado al salir.
  const untouched = dossier === initial.dossier && !initial.planImport;
  const { flush } = usePendingSave(untouched ? null : saveDraft);

  // El acta ya se ha aplicado: se borra para que recargar no la vuelva a traer
  useEffect(() => {
    try {
      window.localStorage.removeItem(REPORT_TO_DOSSIER_KEY);
      window.localStorage.removeItem(MEMORIA_HANDOFF_KEY);
    } catch {
      // Nada que quitar
    }
  }, []);

  // Quita «?obra=» de la dirección: la memoria de la obra ya es el borrador
  useEffect(() => {
    const url = new URL(window.location.href);
    if (!url.searchParams.has("obra")) return;
    url.searchParams.delete("obra");
    window.history.replaceState(window.history.state, "", url);
  }, []);

  // Quita «?desde=plano» de la dirección para que recargar la página no vuelva a traer el plano encima de lo corregido
  useEffect(() => {
    try {
      window.sessionStorage.removeItem(PLAN_IMPORT_PENDING_KEY);
    } catch {
      // Nada que quitar
    }
    // La dirección cambia justo después de pintar al navegar dentro de la web: se mira un momento después
    const timer = window.setTimeout(() => {
      const url = new URL(window.location.href);
      if (url.searchParams.get("desde") !== "plano") return;
      url.searchParams.delete("desde");
      window.history.replaceState(window.history.state, "", url);
    }, 300);
    return () => window.clearTimeout(timer);
  }, []);

  const toggleSection = (id: SectionId) =>
    setOpenSections((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const changeCircuitOpen = useCallback((id: string, open: boolean) => {
    setOpenCircuits((current) => {
      const next = new Set(current);
      if (open) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  /** Abre el apartado de una comprobación y lleva la página hasta él. */
  const jump = (check: Check) => {
    setOpenSections((current) => new Set(current).add(check.section));
    if (check.circuitId) changeCircuitOpen(check.circuitId, true);
    const targetId = check.circuitId ? `circuito-${check.circuitId}` : check.section;
    window.setTimeout(() => document.getElementById(targetId)?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
  };

  const replaceDossier = (next: Dossier, open: SectionId[] = ["tipo"]) => {
    setDossier(next);
    setOpenSections(new Set(open));
    setOpenCircuits(new Set());
    setConfirmReset(false);
    setFileError(null);
    setPlanImport(null);
    setPendingPlan(null);
  };

  // El expediente como proyecto de la cuenta (se guarda allí con cada cambio)
  const loadFromAccount = useCallback((next: Dossier) => {
    setDossier(next);
    setOpenCircuits(new Set());
    setPlanImport(null);
  }, []);
  const project = useProjectLink(dossier, loadFromAccount, draftClaim, initial.planImport !== null);
  const installation = dossier.agenda?.installationId;
  const historyId = project.link ? "proyecto-" + project.link.id : installation ? "obra-" + installation : "local";

  /** Este expediente vuelve a ser el que se guarda en el dispositivo, con su proyecto si lo tiene. */
  const keepThisDraft = () => {
    writeLink(project.link);
    draftClaim.claim();
    saveDraft();
  };

  /** Empieza otro expediente (ejemplo, copia o en blanco): el proyecto abierto se queda como estaba. */
  const startOther = (next: Dossier, open?: SectionId[]) => {
    project.detach();
    replaceDossier(next, open);
  };

  /** Trae al expediente abierto lo medido en un plano (el último, si no se dice cuál). */
  const importPlan = (extract: PlanExtract | null = planExtract) => {
    if (!extract) return;
    const imported = fromPlan(extract, dossier);
    replaceDossier(imported.dossier, ["tipo", "circuitos"]);
    setPlanImport({ title: `Datos traídos del plano: ${extract.unitName}`, filled: imported.filled, review: imported.review, previous: dossier });
  };

  /** El plano es de otra obra: expediente nuevo con él (el que estaba abierto queda como estaba). */
  const startFromPlan = (extract: PlanExtract) => {
    const blank = blankDossier(dossier.region);
    const imported = fromPlan(extract, blank);
    startOther(imported.dossier, ["tipo", "circuitos"]);
    setPlanImport({ title: `Expediente nuevo con el plano: ${extract.unitName}`, filled: imported.filled, review: imported.review, previous: blank });
  };

  // Lo que falta para que la memoria y el boletín salgan completos
  const missing = useMemo(() => missingData(deferred, { inspectionRequired: documentation.inspection.required }), [deferred, documentation.inspection.required]);
  const missingText = missing.length === 1 ? "Falta 1 dato" : `Faltan ${missing.length} datos`;

  /** Lleva hasta el campo de un dato que falta: abre su apartado, lo enseña y le pone el foco. */
  const jumpToField = (item: MissingItem) => {
    setOpenSections((current) => new Set(current).add(item.section));
    window.setTimeout(() => {
      const section = document.getElementById(item.section);
      if (!section) return;
      const label = item.field ? Array.from(section.querySelectorAll("label")).find((candidate) => (candidate.textContent ?? "").trim().startsWith(item.field!)) : undefined;
      const control = label ? (label.htmlFor ? document.getElementById(label.htmlFor) : label.querySelector("input, select, textarea")) : null;
      if (control instanceof HTMLElement) {
        control.scrollIntoView({ behavior: "smooth", block: "center" });
        control.focus({ preventScroll: true });
      } else {
        section.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    }, 80);
  };

  /** Con el teclado del móvil, «Intro» pasa al campo siguiente; en el último del apartado, al siguiente dato que falta. */
  const nextField = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const field = event.target;
    if (event.key !== "Enter" || event.defaultPrevented || event.nativeEvent.isComposing) return;
    if (!(field instanceof HTMLInputElement) || field.type === "checkbox" || field.type === "radio") return;
    const section = field.closest("section[id]");
    if (!section) return;
    const controls = Array.from(section.querySelectorAll<HTMLElement>('input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]):not([type="file"]), select, textarea')).filter(
      (control) => control.getClientRects().length > 0,
    );
    const next = controls[controls.indexOf(field) + 1];
    if (next) {
      event.preventDefault();
      next.scrollIntoView({ behavior: "smooth", block: "center" });
      next.focus({ preventScroll: true });
      return;
    }
    const order = SECTIONS.map((candidate) => candidate.id as string);
    const pending = missing.find((item) => order.indexOf(item.section) > order.indexOf(section.id));
    if (pending) {
      event.preventDefault();
      jumpToField(pending);
    }
  };

  /** Abre el acta de pruebas de este expediente (la hace con sus circuitos y diferenciales si aún no existe). */
  const openReport = () => {
    setActionError(null);
    const reports = parseReports(readStorage(REPORTS_STORAGE_KEY));
    let report = findReportForDossier(reports, dossier);
    if (!report) {
      report = reportFromDossier(dossier, todayIso(), new Date().toISOString(), {
        previous: reports[0] ?? null,
        projectId: project.link?.id ?? null,
        installationId: dossier.agenda?.installationId ?? null,
      });
      if (saveLocal(REPORTS_STORAGE_KEY, JSON.stringify(upsertReport(reports, report))) !== null) {
        setActionError("No queda sitio en este dispositivo para guardar el acta. Borra alguna acta o presupuesto antiguo y vuelve a probar.");
        return;
      }
    }
    router.push(`/acta-pruebas?abrir=${encodeURIComponent(report.id)}`);
  };

  // Presupuesto del plano del que sale el expediente: el guardado o el que saldrá con los precios propios
  const planAt = dossier.plan?.createdAt ?? null;
  const budgetInfo = useMemo<(PlanBudget & { id: string | null }) | null>(() => {
    if (!planAt) return null;
    const saved = budgetForPlan(parseSavedBudgets(readStorage(SAVED_BUDGETS_KEY)), planAt);
    if (saved) return { total: saved.total, saved: true, id: saved.id };
    if (planExtract?.createdAt !== planAt) return null;
    // Con los precios del catálogo y el material ya elegido para cada partida, como saldrá al abrirlo
    const tariffData = readTariffData();
    const start = catalogStart(tariffData.prices, tariffData.catalog);
    return {
      total: buildBudget(planExtract, { ...structuredClone(DEFAULT_BUDGET_SETTINGS), prices: start.prices, materials: start.materials, quantitiesFor: planExtract.createdAt }).total,
      saved: false,
      id: null,
    };
  }, [planAt, planExtract]);

  /** Abre el presupuesto del mismo plano, con el titular y la dirección de este expediente. */
  const openBudget = () => {
    if (!planAt) return;
    try {
      window.localStorage.setItem(
        BUDGET_DETAILS_KEY,
        JSON.stringify({
          extractAt: planAt,
          client: dossier.holder.name.trim().slice(0, 200),
          site: siteLine(dossier).slice(0, 300),
          projectId: project.link?.id ?? null,
          installationId: dossier.agenda?.installationId ?? null,
        }),
      );
    } catch {
      // Sin almacenamiento: el presupuesto se abre sin el cliente
    }
    router.push(budgetInfo?.id ? `/presupuesto?abrir=${encodeURIComponent(budgetInfo.id)}` : "/presupuesto");
  };

  /** Vuelve al expediente que había antes de abrir la memoria de una obra (la de la obra se queda guardada con ella). */
  const backToPrevious = () => {
    if (draftClaim.lost()) {
      setDraftTaken(true);
      return;
    }
    const previous = parsePreviousDossier(readStorage(PREVIOUS_DOSSIER_KEY));
    if (!previous) {
      setObraOpened(null);
      return;
    }
    flush();
    saveObraDossier(dossier, project.link);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(previous.dossier));
      window.localStorage.removeItem(PREVIOUS_DOSSIER_KEY);
    } catch {
      setActionError("Este navegador no deja guardar, así que no se puede volver al expediente anterior.");
      return;
    }
    writeLink(previous.project);
    // Se recarga para que el proyecto de la cuenta (si lo era) vuelva a quedar enlazado
    window.location.reload();
  };

  const loadExample = async (name: ExampleName) => {
    const example = { ...exampleDossier(name), region: dossier.region };
    // El de vivienda viene de un plano, con su croquis; si no se puede descargar, sale sin él
    const ready = name === "dwelling" ? await import("@/lib/documentos/ejemplo-plano").then(({ withExamplePlan }) => withExamplePlan(example), () => example) : example;
    startOther(ready, ["tipo", "circuitos"]);
  };

  const saveCopy = async () => {
    setFileError(null);
    const fileName = `expediente-${(dossier.holder.name || "sin-titular").toLowerCase().replace(/[^a-z0-9áéíóúüñ]+/gi, "-")}.json`;
    try {
      await saveFile(fileName, new Blob([JSON.stringify(dossier, null, 2)], { type: "application/json" }));
    } catch (cause) {
      setFileError(cause instanceof SaveError ? cause.message : "No se ha podido guardar la copia.");
    }
  };

  const openCopy = async (file: File | undefined) => {
    if (!file) return;
    const parsed = parseDossier(await file.text());
    if (parsed) startOther(parsed);
    else setFileError("Ese archivo no es una copia de un expediente de InstalaCalc.");
  };

  // Con la derivación aún vacía solo queda pendiente comparar la Icc.
  // El informe y los avisos por poder de corte insuficiente conservan su resultado.
  const { di, lga } = deferred.link;
  const waitingForLine = di.lengthM === null && di.sectionMm2 === null && !lga.present
    && deferred.circuits.length === 0 && deferred.board.mainBreakingKa !== null
    && result.checks.some(check => check.code === "main-breaking" && check.status === "limite");
  const visibleChecks = waitingForLine
    ? result.checks.filter(check => check.code !== "main-breaking")
    : result.checks;

  const sectionStatus = (id: SectionId): ComplianceStatus | null => {
    const statuses = visibleChecks.filter((check) => check.section === id).map((check) => check.status);
    const status = statuses.length > 0 ? worstStatus(statuses) : null;
    if (waitingForLine && (id === "enlace" || id === "cuadro") && status === "cumple") return null;
    return status;
  };

  const failing = visibleChecks.filter((check) => check.status === "no-cumple");
  const tight = visibleChecks.filter((check) => check.status === "limite");
  const passed = visibleChecks.filter((check) => check.status === "cumple");
  const isExample = dossier.holder.name === EXAMPLE_HOLDER;
  const showTechnicalStatus = (!waitingForLine && missing.length === 0) || failing.length + tight.length > 0;
  const technicalStatus = visibleChecks.length > 0 ? worstStatus(visibleChecks.map(check => check.status)) : null;
  const worstCircuit = result.circuits.reduce<number | null>((worst, entry) => (entry.line.dropPercent !== null && (worst === null || entry.line.dropPercent > worst) ? entry.line.dropPercent : worst), null);

  const sectionBody = (id: SectionId) => {
    switch (id) {
      case "tipo":
        return <KindSection dossier={dossier} update={update} documentation={documentation} />;
      case "titular":
        return (
          <>
            <AgendaHolderBar dossier={dossier} update={update} installedPowerW={result.installedPowerW} inspectionRequired={documentation.inspection.required} />
            <HolderSection dossier={dossier} update={update} />
          </>
        );
      case "emplazamiento":
        return <SiteSection dossier={dossier} update={update} />;
      case "instalador":
        return <InstallerSection dossier={dossier} update={update} />;
      case "enlace":
        return <LinkSection dossier={dossier} update={update} result={result} />;
      case "cuadro":
        return <BoardSection dossier={dossier} update={update} result={result} />;
      case "circuitos":
        return <CircuitsSection dossier={dossier} results={result.circuits} update={update} openIds={openCircuits} onOpenChange={changeCircuitOpen} />;
      case "especiales":
        return <SpecialSection dossier={dossier} update={update} />;
      case "verificaciones":
        return <VerificationSection dossier={dossier} update={update} onMakeReport={openReport} />;
      case "firma":
        return <SignatureSection dossier={dossier} update={update} sketch={set.sketch} />;
    }
  };

  return (
    <div>
      {/* Barra del expediente: ejemplos, copia y borrado */}
      <Button variant="ghost" size="compact" className="mb-2 sm:hidden" aria-expanded={filesOpen} onClick={() => setFilesOpen((open) => !open)}>
        Ejemplos y copias
        <ChevronDown aria-hidden className={cn("size-4 transition-transform duration-200", filesOpen && "rotate-180")} />
      </Button>
      {/* Con un proyecto enlazado o un aviso suyo, la barra se ve siempre */}
      <div className={cn(!filesOpen && !project.link && !project.note && "max-sm:hidden")}>
        <ProjectBar project={project} dossier={dossier} isExample={isExample} />
      </div>
      <div className={cn("mb-4 flex flex-wrap items-center gap-2", !filesOpen && !planExtract && "max-sm:hidden")}>
        <div className={cn("contents", !filesOpen && "max-sm:hidden")}>
          <Button variant="outline" size="compact" onClick={() => loadExample("dwelling")}>
            Ejemplo: vivienda
          </Button>
          <Button variant="outline" size="compact" onClick={() => loadExample("premises")}>
            Ejemplo: local
          </Button>
        </div>
        {planExtract ? (
          <Button variant="outline" size="compact" onClick={() => importPlan()} title={`Rellena con lo medido en el plano: ${planExtract.unitName}`}>
            <MapIcon aria-hidden />
            Traer del plano
          </Button>
        ) : null}
        <span className="hidden flex-1 sm:block" />
        <div className={cn("contents", !filesOpen && "max-sm:hidden")}>
          <Versiones
            key={historyId}
            documentId={`memoria:${historyId}`}
            description={historyId !== "local" ? "Versiones de esta obra." : "Historial compartido por los borradores locales de Memorias. Incluye los datos del titular."}
            value={dossier}
            parse={data => parseDossier(JSON.stringify(data))}
            restore={next => {
              next.agenda = dossier.agenda;
              replaceDossier(next);
            }}
          />
          <Button variant="ghost" size="compact" onClick={saveCopy}>
            <FileDown aria-hidden />
            Guardar copia
          </Button>
          <Button variant="ghost" size="compact" onClick={() => fileInput.current?.click()}>
            <FileUp aria-hidden />
            Abrir copia
          </Button>
          <input
            ref={fileInput}
            type="file"
            accept="application/json,.json"
            className="sr-only"
            tabIndex={-1}
            aria-hidden
            onChange={(event) => {
              void openCopy(event.target.files?.[0]);
              event.target.value = "";
            }}
          />
          <Button variant={confirmReset ? "accent" : "ghost"} size="compact" onClick={() => (confirmReset ? startOther(blankDossier(dossier.region)) : setConfirmReset(true))}>
            <RotateCcw aria-hidden />
            {confirmReset ? "Sí, borrar todo" : "Empezar de cero"}
          </Button>
          {confirmReset ? (
            <button type="button" onClick={() => setConfirmReset(false)} className="min-h-11 rounded-control px-3 text-sm font-semibold text-muted-foreground hover:text-foreground">
              Cancelar
            </button>
          ) : null}
        </div>
      </div>
      {draftTaken ? (
        <div role="alert" className="sticky top-16 z-20 mb-4 rounded-card border border-border bg-card p-3 text-sm shadow-raised">
          <strong>Has abierto o cambiado un expediente en otra pestaña.</strong> Lo que escribes aquí no se está guardando en este dispositivo, para no borrar lo de la otra. Solo se guarda uno: elige con cuál sigues. Si quieres los dos, guarda antes una copia de este.
          <div className="mt-2 flex flex-wrap gap-2">
            <Button size="compact" onClick={keepThisDraft}>Seguir con este</Button>
            <Button variant="outline" size="compact" onClick={() => window.location.reload()}>Abrir el de la otra pestaña</Button>
            <Button variant="ghost" size="compact" onClick={saveCopy}>Guardar copia de este</Button>
          </div>
        </div>
      ) : null}
      {!draftError && !draftTaken && (
        <DeviceSaveStatus className="mb-4" state={untouched ? "automatic" : savedDraft === dossier ? "saved" : "saving"} />
      )}
      {draftError && (
        <div role="alert" className="sticky top-16 z-20 mb-4 rounded-card border border-border bg-card p-3 text-sm shadow-raised">
          <strong>No se ha guardado el último cambio en este dispositivo.</strong>{" "}
          {draftError === "lleno" ? "No queda espacio." : "El navegador ha bloqueado el guardado."} Guarda una copia antes de salir.
          <div className="mt-2 flex flex-wrap gap-2">
            <Button size="compact" onClick={saveCopy}>Guardar copia</Button>
            <Button variant="outline" size="compact" onClick={flush}>Reintentar</Button>
          </div>
        </div>
      )}
      {fileError ? (
        <Notice tone="warn" className="mb-4">
          {fileError}
        </Notice>
      ) : null}
      {obraOpened ? (
        obraOpened.missing ? (
          <Notice tone="warn" title="Esa obra ya no está en tu agenda" className="mb-4">
            <p>Se ha quedado abierto el expediente que tenías. Si la borraste en otro dispositivo, vuelve a apuntarla desde «Titular».</p>
            <Button variant="ghost" size="compact" className="mt-2" onClick={() => setObraOpened(null)}>
              Entendido
            </Button>
          </Notice>
        ) : (
          <Notice title={`Memoria de la obra: ${obraOpened.address}`} className="mb-4">
            <p>
              {obraOpened.created ? "La obra no tenía memoria: empieza con el titular y la dirección de tu agenda." : "Es la que tenías guardada con esta obra."}
              {obraOpened.previousObraId ? " La que estaba abierta sigue guardada con su obra." : ""}
              {obraOpened.canGoBack ? " El expediente que tenías abierto está apartado: puedes volver a él." : ""}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {obraOpened.canGoBack ? (
                <Button variant="outline" size="compact" onClick={backToPrevious}>
                  <Undo2 aria-hidden />
                  Volver al expediente anterior
                </Button>
              ) : null}
              {obraOpened.installationId ? (
                <a href={`/obras?id=${encodeURIComponent(obraOpened.installationId)}`} className={buttonVariants({ variant: "ghost", size: "compact" })}>
                  Ver la ficha de la obra
                </a>
              ) : null}
              <Button variant="ghost" size="compact" onClick={() => setObraOpened(null)}>
                Entendido
              </Button>
            </div>
          </Notice>
        )
      ) : null}
      {planImport ? (
        <Notice title={planImport.title} className="mb-4">
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm">
            {planImport.filled.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          {planImport.review.length > 0 ? (
            <>
              <p className="mt-2 text-sm font-semibold">Revisa a mano:</p>
              <ul className="mt-0.5 list-disc space-y-0.5 pl-5 text-sm">
                {planImport.review.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </>
          ) : null}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="outline" size="compact" onClick={() => replaceDossier(planImport.previous)}>
              <Undo2 aria-hidden />
              Deshacer
            </Button>
            <Button variant="ghost" size="compact" onClick={() => setPlanImport(null)}>
              Entendido
            </Button>
          </div>
        </Notice>
      ) : null}
      {pendingPlan ? (
        <Notice title={`Plano «${pendingPlan.unitName}» listo para el papeleo`} className="mb-4">
          <p>Tienes abierto el expediente de «{jobName(dossier)}». ¿Este plano es de esa obra?</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="compact" onClick={() => importPlan(pendingPlan)}>
              Sí, es de esta obra
            </Button>
            <Button variant="outline" size="compact" onClick={() => startFromPlan(pendingPlan)}>
              No, es otra obra
            </Button>
          </div>
          <p className="mt-2 text-sm text-muted-foreground">Si es otra obra, empiezas un expediente nuevo con el plano y el de «{jobName(dossier)}» se queda como estaba.</p>
        </Notice>
      ) : null}
      {isExample ? (
        <Notice tone="warn" title="Datos de ejemplo" className="mb-4">
          El titular, la empresa y la instalación que ves son inventados, para que pruebes la herramienta. Cámbialos por los tuyos o pulsa «Empezar de cero».
        </Notice>
      ) : null}
      {actionError ? (
        <Notice tone="warn" className="mb-4">
          {actionError}
        </Notice>
      ) : null}
      {!isExample ? (
        <PaperworkPanel
          className="mb-5"
          missing={missing}
          documentation={documentation}
          officialCertificate={set.officialCertificate}
          budget={budgetInfo}
          plan={dossier.plan}
          signedIn={user !== null}
          onJump={jumpToField}
          onMakeReport={openReport}
          onOpenBudget={openBudget}
        />
      ) : null}

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
        {/* Formulario */}
        <div className="min-w-0 space-y-3" onKeyDown={nextField}>
          {SECTIONS.map((section, index) => (
            <FormSection
              key={section.id}
              id={section.id}
              step={index + 1}
              title={section.title}
              summary={sectionSummary(section.id, dossier)}
              status={sectionStatus(section.id)}
              open={openSections.has(section.id)}
              onToggle={() => toggleSection(section.id)}
            >
              {openSections.has(section.id) ? sectionBody(section.id) : null}
            </FormSection>
          ))}
          <p className="px-1 text-xs leading-snug text-muted-foreground">
            {DISCLAIMER}
          </p>
        </div>

        {/* Resultado y documentos */}
        <div className="min-w-0 space-y-4 lg:sticky lg:top-20 lg:flex lg:max-h-[calc(100dvh-6rem)] lg:flex-col lg:gap-4 lg:space-y-0">
          <section id="resultado" aria-label="Resultado" className="scroll-mt-24 rounded-card border border-border bg-card p-4 shadow-card lg:max-h-[38dvh] lg:shrink-0 lg:overflow-y-auto">
            {!isExample && missing.length > 0 && (
              <button type="button" className="mb-2 min-h-11 text-left font-semibold underline underline-offset-4" onClick={() => scrollTo("papeleo-titulo")}>
                Expediente incompleto · {missingText}
              </button>
            )}
            <h3 className="mb-2 text-lg leading-tight font-bold">Comprobaciones técnicas</h3>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              {showTechnicalStatus && <StatusLight status={technicalStatus} />}
              <p className="min-w-0 flex-1 text-sm leading-snug text-muted-foreground">
                {waitingForLine && !showTechnicalStatus
                  ? "Faltan datos para comprobar el cuadro."
                  : result.checks.length === 0
                    ? "Rellena el cuadro y los circuitos para ver las comprobaciones."
                    : [
                        failing.length > 0 ? `${failing.length} no ${failing.length === 1 ? "cumple" : "cumplen"}` : "",
                        tight.length > 0 ? `${tight.length} al límite` : "",
                        `${passed.length} ${passed.length === 1 ? "cumple" : "cumplen"}`,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
              </p>
            </div>
            {waitingForLine && (
              <button
                type="button"
                className="mt-1 min-h-11 text-left text-sm font-medium text-primary-text underline underline-offset-4"
                onClick={() => {
                  setOpenSections(current => new Set(current).add("enlace"));
                  window.setTimeout(() => scrollTo("enlace"), 60);
                }}
              >
                Empieza por la longitud y la sección de la derivación individual para comprobar la Icc.
              </button>
            )}
            <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4">
              <Figure label="Documento" value={documentation.document === "project" ? "Proyecto" : "Memoria"} />
              <Figure label="Potencia" value={result.installedPowerW > 0 ? formatCompact(result.installedPowerW / 1000, 2) : "—"} unit="kW" />
              <Figure label="ΔU de la DI" value={result.di.dropPercent !== null ? formatNumber(result.di.dropPercent, 2) : "—"} unit="%" />
              <Figure label="Peor circuito" value={worstCircuit !== null ? formatNumber(worstCircuit, 2) : "—"} unit="%" />
            </dl>
            {failing.length + tight.length > 0 ? (
              <ul className="mt-3 space-y-1.5">
                {[...failing, ...tight].map((check, index) => (
                  <CheckRow key={`${check.code}-${index}`} check={check} onJump={jump} />
                ))}
              </ul>
            ) : null}
            {passed.length > 0 ? (
              <>
                <button
                  type="button"
                  aria-expanded={showPassed}
                  onClick={() => setShowPassed((value) => !value)}
                  className="mt-2 inline-flex min-h-11 items-center gap-1.5 rounded-control px-1 text-sm font-semibold text-primary-text"
                >
                  <ChevronDown aria-hidden className={cn("size-4 transition-transform duration-200", showPassed && "rotate-180")} />
                  {showPassed ? "Ocultar" : "Ver"} las {passed.length} que cumplen
                </button>
                {showPassed ? (
                  <ul className="mt-1 space-y-1.5">
                    {passed.map((check, index) => (
                      <CheckRow key={`${check.code}-${index}`} check={check} onJump={jump} />
                    ))}
                  </ul>
                ) : null}
              </>
            ) : null}
          </section>

          <DocumentsView
            set={set}
            dossier={deferred}
            assetBase={assetBase}
            logo={logo}
            ownBranding={ownBranding}
            signedIn={user !== null}
            onAgendaLinked={(link) => update((draft) => void (draft.agenda = link))}
            className="lg:min-h-0 lg:flex-1"
          />
        </div>
      </div>

      {/* En el móvil, el resultado y el acceso a los documentos van siempre a la vista, abajo */}
      <div data-bottom-bar className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-card px-4 pt-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))] shadow-raised lg:hidden">
        <div className="mx-auto flex max-w-6xl items-center gap-3">
          <button type="button" onClick={() => scrollTo(isExample || showTechnicalStatus ? "resultado" : "papeleo-titulo")} className="flex min-h-11 min-w-0 flex-1 flex-col items-start justify-center gap-1 text-left">
            <span className="text-sm font-semibold">{isExample ? "Ejemplo" : missing.length ? missingText : "Comprobaciones"}</span>
            {showTechnicalStatus && <StatusLight status={technicalStatus} size="sm" />}
          </button>
          <Button size="compact" onClick={() => scrollTo("documentos")}>
            <FileText aria-hidden />
            Ver documentos
          </Button>
        </div>
      </div>
    </div>
  );
}

function scrollTo(id: string): void {
  document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
}

function Figure({ label, value, unit }: { label: string; value: string; unit?: string }) {
  return (
    <div className="rounded-control border border-border px-3 py-2">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 font-mono text-base font-semibold text-foreground">
        {value}
        {unit && value !== "—" ? <span className="ml-1 text-xs font-medium text-muted-foreground">{unit}</span> : null}
      </dd>
    </div>
  );
}

function CheckRow({ check, onJump }: { check: Check; onJump: (check: Check) => void }) {
  return (
    <li>
      <button type="button" onClick={() => onJump(check)} className="flex w-full items-start gap-2.5 rounded-control px-2 py-2 text-left transition-colors hover:bg-muted">
        <StatusDot status={check.status} className="mt-1" />
        <span className="min-w-0 text-sm leading-snug">
          <span className="font-semibold text-foreground">{check.subject}.</span> <span className="text-foreground">{check.message}</span>{" "}
          <span className="text-xs text-muted-foreground">{check.reference}</span>
        </span>
      </button>
    </li>
  );
}
