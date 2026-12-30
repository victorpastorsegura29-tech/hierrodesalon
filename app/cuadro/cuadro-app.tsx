"use client";

import { startTransition, useCallback, useEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { ListChecks, Maximize2, Minus, Plug, Plus, Redo2, Route, Trash2, Undo2, Unplug, Wrench } from "lucide-react";
import { Notice } from "@/components/calculadora/notice";
import { DeviceSaveStatus } from "@/components/nube/device-save-status";
import { LocalSaveNotice } from "@/components/nube/local-save-notice";
import { StepTerminal } from "@/components/esquemas/step-terminal";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  addCuadro,
  cuadroName,
  CUADROS_BACKUP_KEY,
  CUADROS_STORAGE_KEY,
  currentCuadro,
  duplicateCuadro,
  findPlanCuadro,
  MAX_CUADROS,
  mergeStores,
  putDesign,
  readStore,
  removeCuadro,
  renameCuadro,
  selectCuadro,
  serializeStore,
  type CuadroStore,
  type StoreProblem,
} from "@/lib/cuadro/almacen";
import { WIRE_COLORS, type WireColor } from "@/lib/cuadro/aparatos";
import { helpLine } from "@/lib/cuadro/ayuda";
import { runChecks, sortChecks } from "@/lib/cuadro/comprobar";
import { CUADRO_STORAGE_KEY, defaultDesign, isStarterWiring, setupOf, switchSource, withPlan, type CuadroDesign } from "@/lib/cuadro/diseno";
import { focusWires, layoutPanel, type Focus } from "@/lib/cuadro/disposicion";
import { editorReducer, hintText, initialEditor, timersRunning, type EditorAction, type EditorMessage } from "@/lib/cuadro/editor";
import { planGuide } from "@/lib/cuadro/guia";
import { buildPanel } from "@/lib/cuadro/modelo";
import { snapshotFromExtract } from "@/lib/cuadro/origen";
import { buildFeedTree } from "@/lib/cuadro/red";
import { isPowered, settle } from "@/lib/cuadro/simular";
import { tallyChecks, type Verdict } from "@/lib/cuadro/veredicto";
import { saveLocal, type LocalSaveProblem } from "@/lib/dispositivo/guardar";
import { usePendingSave } from "@/lib/dispositivo/use-guardado-local";
import { browserStorage } from "@/lib/obras/agenda-obras";
import { parsePlanExtract, planPanelProblem, PLAN_EXTRACT_STORAGE_KEY, PLAN_IMPORT_PENDING_KEY, type PlanExtract } from "@/lib/planos/extracto";
import { cn } from "@/lib/utils";
import { AddTray } from "./anadir";
import { HelpBar } from "./ayuda";
import { CuadroBar } from "./barra-cuadros";
import { Configuration } from "./configuracion";
import { Delivery } from "./entrega";
import { ChecksCard, StatusDisplay } from "./estado";
import { flatOnMobile, toolButton, toolButtonPrimary } from "./estilos";
import { Board } from "./tablero";
import { SingleLine } from "./unifilar";
import { TerminalChooser } from "./selector-borna";
import { useElementWidth } from "./use-ancho";
import { BOARD_VIEW_KEY, LazyPanel3D, readBoardView, rememberBoardView, ViewSwitch, type BoardView } from "./vista";

const subscribeNothing = () => () => {};

/** Ancho del dibujo que sale en la página, el de un móvil de 390 px. En los más estrechos se encoge hasta que se mide. */
const PAGE_WIDTH = 358;

/** Dice, antes de pintar, si en este dispositivo hay algo que abrir en lugar del ejemplo. */
const OWN_CUADRO_SCRIPT = `try{var s=localStorage;if([${[CUADROS_STORAGE_KEY, CUADRO_STORAGE_KEY, PLAN_EXTRACT_STORAGE_KEY, BOARD_VIEW_KEY].map((key) => JSON.stringify(key)).join()}].some(function(k){return s.getItem(k)!==null})||sessionStorage.getItem(${JSON.stringify(PLAN_IMPORT_PENDING_KEY)})!==null)document.documentElement.setAttribute("data-cuadro-propio","")}catch(e){}`;

/** Nada guardado ni traído del plano: se empieza con el piso de ejemplo, el que ya sale en la página. */
function isFirstVisit(): boolean {
  if (arrivedFromPlan() || readBoardView() !== "esquema") return false;
  const storage = browserStorage();
  return [CUADROS_STORAGE_KEY, CUADRO_STORAGE_KEY, PLAN_EXTRACT_STORAGE_KEY].every((key) => (storage?.getItem(key) ?? null) === null);
}

function exampleStart(): Start {
  const { store } = readStore(null, null, new Date());
  return { store, saved: store, problem: null, backup: null, extract: null, message: null };
}

/**
 * El piso de ejemplo ya viene dibujado en la página: con mala cobertura se ve
 * antes de que llegue el programa, y quien entra por primera vez sigue con ese
 * mismo cuadro en cuanto se puede tocar. Si hay algo guardado en el
 * dispositivo, el ejemplo no se enseña y se espera a abrir lo suyo.
 */
export function CuadroApp() {
  const isClient = useSyncExternalStore(
    subscribeNothing,
    () => true,
    () => false,
  );
  const first = useMemo(() => !isClient || isFirstVisit(), [isClient]);
  return (
    <>
      {isClient ? null : (
        <>
          <script dangerouslySetInnerHTML={{ __html: OWN_CUADRO_SCRIPT }} />
          <Skeleton className="mt-8 hidden h-[40rem] rounded-card in-data-cuadro-propio:block" />
        </>
      )}
      {/* Los botones salen atenuados hasta que responden */}
      <div inert={!isClient} className={isClient ? undefined : "in-data-cuadro-propio:hidden [&_button:not(nav_button)]:opacity-60"}>
        <CuadroEditor key={first ? "ejemplo" : "propio"} load={first ? exampleStart : loadStart} ready={isClient} />
      </div>
    </>
  );
}

/**
 * Se llega desde «Montar el cuadro» de /planos. Lo dice el aviso que deja
 * /planos (al navegar dentro de la web la dirección nueva aún no está puesta
 * cuando se pinta la página) o «?desde=plano» en la dirección.
 */
function arrivedFromPlan(): boolean {
  try {
    if (window.sessionStorage.getItem(PLAN_IMPORT_PENDING_KEY) === "cuadro") return true;
  } catch {
    // Sin almacenamiento: queda la dirección
  }
  return new URLSearchParams(window.location.search).get("desde") === "plano";
}

interface Start {
  store: CuadroStore;
  /** Lo que había guardado, sin lo que se haya traído del plano. */
  saved: CuadroStore;
  problem: StoreProblem | null;
  /** Lo guardado que no se ha podido leer: se aparta antes de escribir nada. */
  backup: string | null;
  extract: PlanExtract | null;
  message: EditorMessage | null;
}

/**
 * Lo que hay al abrir la página. Solo lee. Si se llega desde «Montar el
 * cuadro» de /planos, el plano entra en un cuadro nuevo (o se abre el que ya
 * tenía): nunca se pone encima de otro cuadro.
 */
function loadStart(): Start {
  const storage = browserStorage();
  const now = new Date();
  const raw = storage?.getItem(CUADROS_STORAGE_KEY) ?? null;
  const read = readStore(raw, storage?.getItem(CUADRO_STORAGE_KEY) ?? null, now);
  const extract = parsePlanExtract(storage?.getItem(PLAN_EXTRACT_STORAGE_KEY) ?? null);
  let { store } = read;
  let message: EditorMessage | null = null;
  if (arrivedFromPlan() && extract && extract.circuits.length > 0) {
    const found = findPlanCuadro(store, extract.createdAt);
    const blocked = planPanelProblem(extract);
    if (blocked) message = { tone: "err", text: blocked };
    else if (found) {
      store = selectCuadro(store, found.id);
      if (found.design.source !== "plan") store = putDesign(store, switchSource(found.design, "plan"), now);
      message = { tone: "ok", text: `El plano «${extract.unitName}» ya tenía su cuadro: sigue donde lo dejaste.` };
    } else {
      const design = withPlan(defaultDesign(), snapshotFromExtract(extract));
      // Si solo estaba el piso de ejemplo sin tocar, el plano ocupa su sitio
      const untouched = raw === null && !read.migrated;
      const next = untouched ? putDesign(store, design, now) : addCuadro(store, design, "", now);
      if (next) {
        store = next;
        message = { tone: "ok", text: `Circuitos de «${extract.unitName}» traídos del plano${untouched ? "" : " a un cuadro nuevo"}. Pulsa «Cablear todo» o cablea tú borna a borna.` };
      } else {
        message = { tone: "err", text: `Ya hay ${MAX_CUADROS} cuadros guardados. Borra alguno y pulsa «Nuevo» para traer el plano «${extract.unitName}».` };
      }
    }
  }
  return { store, saved: read.store, problem: read.problem, backup: read.backup, extract, message };
}

/** Los cuadros que hay ahora en el dispositivo, por si otra pestaña los ha cambiado. `null` si no hay o no se entienden. */
function storeOnDevice(raw: string | null): CuadroStore | null {
  if (raw === null) return null;
  const read = readStore(raw, null, new Date());
  return read.problem === "ilegible" ? null : read.store;
}

/** Colores del próximo cable: el punto enseña el color y el texto lo nombra (las dos fases, por su color). */
const COLOR_CHOICES: ReadonlyArray<{ value: "auto" | WireColor; label: string; short: string }> = [
  { value: "auto", label: "Color auto", short: "Color auto" },
  { value: "L", label: "Fase marrón", short: "Marrón" },
  { value: "L2", label: "Fase negro", short: "Negro" },
  { value: "N", label: "Neutro", short: "Neutro" },
  { value: "PE", label: "Tierra", short: "Tierra" },
];

type Step = "instalacion" | "cuadro" | "esquema" | "entrega";

const STEPS: ReadonlyArray<{ id: Step; label: string }> = [
  { id: "instalacion", label: "Instalación" },
  { id: "cuadro", label: "Cuadro" },
  { id: "esquema", label: "Esquema" },
  { id: "entrega", label: "Entrega" },
];

/** Punto de estado en el paso «Cuadro» de la barra del móvil. */
const VERDICT_DOT: Record<Verdict, string> = {
  "por-empezar": "border-[1.5px] border-muted-foreground",
  "sin-cablear": "border-[1.5px] border-muted-foreground",
  "faltan-cables": "border-[1.5px] border-muted-foreground",
  "con-fallos": "bg-bad",
  "con-avisos": "bg-warn",
  "sin-fallos": "bg-ok",
};

/** Escalas que recorren los botones de más y menos. */
const ZOOM_STEPS = [0.5, 0.65, 0.8, 1, 1.25, 1.5, 2] as const;

const decimal = (value: number) => String(value).replace(".", ",");
const scrollBehavior = (): ScrollBehavior => (window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");

interface CuadroEditorProps {
  /** Lo que se abre. Solo se lee una vez. */
  load: () => Start;
  /** Falso mientras es solo el dibujo de la página: no guarda ni escucha nada, y faltan los apartados que no se ven al entrar. */
  ready: boolean;
}

function CuadroEditor({ load, ready }: CuadroEditorProps) {
  const [start] = useState(load);
  // Los apartados que no se ven al entrar se montan después: así el cuadro se puede tocar antes
  const [whole, setWhole] = useState(ready);
  useEffect(() => {
    if (ready) startTransition(() => setWhole(true));
  }, [ready]);
  const [store, setStore] = useState(start.store);
  const [state, dispatch] = useReducer(editorReducer, start, (loaded) => ({ ...initialEditor(currentCuadro(loaded.store).design, Date.now()), message: loaded.message }));
  const [step, setStep] = useState<Step>("cuadro");
  const [adding, setAdding] = useState(false);
  /** Las dos bornas entre las que ha caído el dedo. */
  const [doubt, setDoubt] = useState<[string, string] | null>(null);
  /** Escala elegida a mano; «auto» es tamaño real en el móvil y ajustado al ancho en el ordenador. */
  const [zoomChoice, setZoomChoice] = useState<number | null | "auto">("auto");
  const [saveError, setSaveError] = useState<LocalSaveProblem | null>(null);
  /** Esquema o 3D: se recuerda en el dispositivo. */
  const [boardView, setBoardView] = useState(() => (ready ? readBoardView() : "esquema"));
  const [no3D, setNo3D] = useState(false);
  const [unsavable, setUnsavable] = useState(false);
  /** Qué ha pasado con el cuadro abierto en otra pestaña de la web. */
  const [otherTab, setOtherTab] = useState<"al-dia" | "copia" | "borrado" | null>(null);
  const backupPending = useRef(start.backup);
  /** Lo último que esta pestaña ha leído o escrito: con ello se ve qué ha cambiado cada una. */
  const synced = useRef(start.saved);
  const boardRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const [firstWidth] = useState(() => (ready ? Math.min(window.innerWidth - 32, 900) : PAGE_WIDTH));
  const boardWidth = useElementWidth(boardRef, firstWidth);
  const sheetWidth = useElementWidth(sheetRef, firstWidth, whole);
  const { design, now } = state;

  // Al cablear no cambian los circuitos: el dibujo solo se vuelve a colocar si cambian
  const { source, dwelling, premises, plan, planMainBreakerA, planRcdRatingA, overrides } = design;
  const setup = useMemo(
    () => setupOf({ source, dwelling, premises, plan, planMainBreakerA, planRcdRatingA, overrides }),
    [source, dwelling, premises, plan, planMainBreakerA, planRcdRatingA, overrides],
  );
  const panel = useMemo(() => buildPanel(setup, design.extras), [setup, design.extras]);
  const layout = useMemo(() => layoutPanel(panel, design.extras, boardWidth), [panel, design.extras, boardWidth]);
  const guideWire = state.guide?.wire ?? null;
  // El cable que propone la guía se traza como si ya estuviera puesto, detrás de los demás
  const routed = useMemo(() => layout.route(guideWire ? [...design.wires, guideWire] : design.wires), [layout, design.wires, guideWire]);
  const traces = guideWire ? routed.slice(0, -1) : routed;
  const guide = guideWire ? { wire: guideWire, d: routed[routed.length - 1]?.d ?? "" } : null;
  const tree = useMemo(() => buildFeedTree(panel, design.wires), [panel, design.wires]);
  const result = useMemo(() => settle(panel, design.wires, design.states, now), [panel, design.wires, design.states, now]);
  const checks = useMemo(() => sortChecks(runChecks(panel, design.wires)), [panel, design.wires]);
  const tally = useMemo(() => tallyChecks(checks, design.wires.length, isStarterWiring(design.wires)), [checks, design.wires]);
  const missing = useMemo(() => {
    const plan = planGuide(panel, design.wires, design.extras);
    return plan.wires.length + plan.blocked;
  }, [panel, design.wires, design.extras]);
  const lit = useMemo(() => {
    if (state.selectedWire >= 0) return new Set([state.selectedWire]);
    return state.focus ? focusWires(panel, design.wires, state.focus) : null;
  }, [panel, design.wires, state.focus, state.selectedWire]);
  const flash = useMemo(() => new Set(state.flash), [state.flash]);
  const sim = result.sim;
  const running = timersRunning(panel, result.states);

  // Los cuadros guardados con el que está abierto al día
  const live = useMemo(() => putDesign(store, design, new Date()), [store, design]);
  const open = currentCuadro(live);
  const name = cuadroName(open);

  /** Trae lo que otra pestaña haya guardado, sin tocar lo que se ha hecho en esta. */
  const bringOthers = useCallback(
    (disk: CuadroStore): CuadroStore => {
      const { store: merged, copied } = mergeStores(synced.current, live, disk);
      if (merged === live) return live;
      setStore(merged);
      const before = currentCuadro(live);
      const after = currentCuadro(merged);
      if (copied) setOtherTab("copia");
      else if (after.design !== before.design) {
        dispatch({ type: "load", design: after.design, now: Date.now() });
        setOtherTab(after.id === before.id ? "al-dia" : "borrado");
      }
      return merged;
    },
    [live],
  );

  // Guarda en el dispositivo (al rato de cada cambio y al salir de la página)
  const [savedStore, setSavedStore] = useState<CuadroStore | null>(null);
  const save = useCallback(() => {
    if (backupPending.current !== null) {
      // Lo que no se pudo leer se aparta antes de escribir: si no cabe la copia, no se pisa
      const problem = saveLocal(CUADROS_BACKUP_KEY, backupPending.current);
      if (problem !== null) {
        setSaveError(problem);
        return false;
      }
      backupPending.current = null;
    }
    // Otra pestaña puede haber guardado mientras tanto: se junta con lo suyo en vez de ponerse encima
    const disk = storeOnDevice(browserStorage()?.getItem(CUADROS_STORAGE_KEY) ?? null);
    const next = disk ? bringOthers(disk) : live;
    const text = serializeStore(next);
    setUnsavable(text === null);
    // Nunca se escribe algo que luego no se pueda leer: lo último guardado bien sigue ahí
    if (text === null) return true;
    const problem = saveLocal(CUADROS_STORAGE_KEY, text);
    if (problem === null) {
      synced.current = next;
      setSavedStore(next);
    }
    setSaveError(problem);
    return problem === null;
  }, [live, bringOthers]);
  usePendingSave(ready ? save : null);

  // Lo que se guarda en otra pestaña se ve aquí al momento
  useEffect(() => {
    if (!ready) return;
    const onStorage = (event: StorageEvent) => {
      if (event.key !== CUADROS_STORAGE_KEY) return;
      const disk = storeOnDevice(event.newValue);
      if (!disk) return;
      // Se pinta antes de atender el siguiente aviso: si llegan varios seguidos, cada uno parte del anterior
      flushSync(() => bringOthers(disk));
      synced.current = disk;
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [ready, bringOthers]);

  // Quita el aviso y «?desde=plano»: recargar no vuelve a traer el plano
  useEffect(() => {
    if (!ready) return;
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
  }, [ready]);

  // Cuenta atrás de los automáticos de escalera
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => dispatch({ type: "tick", now: Date.now() }), 250);
    return () => window.clearInterval(timer);
  }, [running]);

  // Teclado: Supr quita el cable elegido, Esc suelta lo cogido, Ctrl+Z deshace y Ctrl+Y o Ctrl+Mayús+Z rehace
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // Con un diálogo abierto, las teclas son suyas.
      if ((event.target as HTMLElement | null)?.closest?.("dialog")) return;
      const typing = /INPUT|SELECT|TEXTAREA/.test((event.target as HTMLElement | null)?.tagName ?? "");
      if ((event.key === "Delete" || event.key === "Backspace") && !typing && state.selectedWire >= 0) {
        event.preventDefault();
        dispatch({ type: "removeWire", now: Date.now() });
      }
      if (event.key === "Escape") dispatch({ type: "background" });
      if ((event.ctrlKey || event.metaKey) && !event.altKey && !typing) {
        const key = event.key.toLowerCase();
        if (key === "z" || key === "y") {
          event.preventDefault();
          dispatch({ type: key === "y" || event.shiftKey ? "redo" : "undo", now: Date.now() });
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [state.selectedWire]);

  // El cable que propone la guía se trae a la vista, sin que lo tapen la cabecera ni la barra de abajo
  useEffect(() => {
    if (!guideWire) return;
    document.querySelector("[data-guide-wire]")?.scrollIntoView({ block: "nearest", inline: "center", behavior: scrollBehavior() });
  }, [guideWire]);

  const act: (action: EditorAction) => void = dispatch;
  const press = (id: string) => {
    dispatch({ type: "press", id, pressed: true, now: Date.now() });
    window.setTimeout(() => dispatch({ type: "press", id, pressed: false, now: Date.now() }), 420);
  };
  const chooseBoardView = (view: BoardView) => {
    setBoardView(view);
    setNo3D(false);
    rememberBoardView(view);
  };
  /** Sin 3D en este navegador, o sin poder descargarlo: se sigue en el esquema. */
  const leave3D = useCallback(() => {
    setBoardView("esquema");
    setNo3D(true);
  }, []);
  const in3D = boardView === "3d";
  const powered = setup.circuits.filter((circuit) => isPowered(sim, { L: `O-${circuit.id}.L`, N: `O-${circuit.id}.N` })).length;

  /** Cambia de paso en el móvil y deja el principio del paso a la vista. */
  const goTo = (next: Step, anchor = `cuadro-${next}`) => {
    setStep(next);
    window.requestAnimationFrame(() => document.getElementById(anchor)?.scrollIntoView({ block: "start", behavior: "auto" }));
  };
  /** Resalta en el cuadro el recorrido que se ha tocado en el esquema. */
  const showOnBoard = (focus: Focus) => {
    act({ type: "focus", focus });
    setStep("cuadro");
    window.requestAnimationFrame(() => document.getElementById(in3D ? "cuadro-3d" : "cuadro-tablero")?.scrollIntoView({ behavior: scrollBehavior(), block: "center" }));
  };

  // ----- Los cuadros guardados -----
  const openStore = (next: CuadroStore, message?: EditorMessage) => {
    setOtherTab(null);
    setStore(next);
    dispatch({ type: "load", design: currentCuadro(next).design, now: Date.now(), message });
    setAdding(false);
  };
  const addNew = (fresh: CuadroDesign, message: EditorMessage) => {
    const next = addCuadro(live, fresh, "", new Date());
    if (!next) return;
    openStore(next, message);
    setStep("cuadro");
  };
  const duplicate = () => {
    const next = duplicateCuadro(live, live.current, new Date());
    if (next && next !== live) openStore(next, { tone: "ok", text: "Copia hecha con todos sus cables. Estás en la copia: el original se queda como estaba." });
  };

  // ----- Tamaño del dibujo -----
  const fitted = typeof zoomChoice !== "number";
  const scale = fitted ? layout.scale : zoomChoice;
  const zoomIn = ZOOM_STEPS.find((value) => value > scale + 0.01);
  const zoomOut = [...ZOOM_STEPS].reverse().find((value) => value < scale - 0.01);

  const rcds = panel.devices.filter((device) => device.kind === "id");
  const hidden = (name: Step) => step !== name && "max-xl:hidden";

  // Van en la barra en el móvil y sobre la esquina del dibujo en el ordenador
  // 44 px en pantallas táctiles (lo mínimo para el dedo); 38 px con ratón
  const zoomButton = "flex size-11 items-center justify-center rounded-[6px] text-foreground hover:bg-muted disabled:opacity-40 pointer-fine:size-[2.375rem]";
  const zoomControl = (compact: boolean) => (
    <div role="group" aria-label="Tamaño del dibujo" className="flex shrink-0 items-center rounded-control border-[1.5px] border-input bg-card p-[3px]">
      <button type="button" aria-label="Más pequeño" title="Más pequeño" className={zoomButton} disabled={zoomOut === undefined} onClick={() => zoomOut !== undefined && setZoomChoice(zoomOut)}>
        <Minus aria-hidden className="size-4" />
      </button>
      <span className={cn("min-w-[3.25rem] text-center font-mono text-[0.8125rem] text-foreground", compact && "max-[24.25rem]:hidden max-sm:in-data-obra:hidden")}>{Math.round(scale * 100)} %</span>
      <button type="button" aria-label="Más grande" title="Más grande" className={zoomButton} disabled={zoomIn === undefined} onClick={() => zoomIn !== undefined && setZoomChoice(zoomIn)}>
        <Plus aria-hidden className="size-4" />
      </button>
      <button
        type="button"
        aria-pressed={fitted}
        aria-label={compact ? "Ajustar" : undefined}
        title="Ajustar el dibujo al ancho"
        className={cn(
          "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-[6px] text-sm font-medium whitespace-nowrap pointer-fine:min-h-[2.375rem]",
          compact ? "w-11 pointer-fine:w-[2.375rem]" : "px-2.5",
          fitted ? "bg-primary text-primary-foreground" : "text-foreground hover:bg-muted",
        )}
        onClick={() => setZoomChoice(null)}
      >
        <Maximize2 aria-hidden className="size-3.5" />
        {compact ? null : "Ajustar"}
      </button>
    </div>
  );
  const addButton = (
    <button type="button" className={cn(toolButton, adding && "border-foreground bg-muted")} aria-expanded={adding} aria-controls="cuadro-anadir" onClick={() => setAdding((value) => !value)}>
      <Wrench aria-hidden />
      Añadir aparato
    </button>
  );

  return (
    <>
      <CuadroBar
        store={live}
        extract={start.extract}
        onSelect={(id) => {
          if (id !== live.current) openStore(selectCuadro(live, id));
        }}
        onAdd={addNew}
        onDuplicate={duplicate}
        onRename={(value) => setStore(renameCuadro(live, live.current, value))}
        onRemove={() => openStore(removeCuadro(live, live.current, new Date()), { tone: "info", text: "Cuadro borrado." })}
      />

      {/* En el móvil, la tableta y las pantallas estrechas cada paso ocupa la pantalla: el cuadro queda arriba, a todo el ancho, y nada lo tapa */}
      <nav aria-label="Pasos del cuadro" className="sticky top-14 z-30 -mx-4 mt-4 border-b border-border bg-background/95 px-4 py-2 backdrop-blur sm:-mx-6 sm:px-6 lg:top-16 xl:hidden">
        <ol className="relative grid grid-cols-4">
          <li aria-hidden className="feeder-across absolute inset-x-[12.5%] top-[0.6875rem]" />
          {STEPS.map((item, index) => {
            const current = step === item.id;
            return (
              <li key={item.id}>
                <button
                  type="button"
                  aria-current={current ? "step" : undefined}
                  className={cn(
                    "flex min-h-12 w-full flex-col items-center gap-1 rounded-control px-1 pt-0.5 text-[0.8125rem] leading-tight transition-colors duration-150",
                    current ? "font-bold text-foreground" : "font-medium text-muted-foreground hover:text-foreground",
                  )}
                  onClick={() => goTo(item.id, "cuadro-pasos")}
                >
                  <StepTerminal number={index + 1} current={current} />
                  <span className="flex items-center gap-1">
                    {item.label}
                    {item.id === "cuadro" ? <span aria-hidden className={cn("size-2 rounded-full", VERDICT_DOT[tally.verdict])} /> : null}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      <div id="cuadro-pasos" className="mt-4 scroll-mt-32 xl:mt-5">
        <div className="grid gap-3 empty:hidden">
          <LocalSaveNotice problem={saveError} />
          {!saveError && !unsavable && <DeviceSaveStatus state={!ready ? "opening" : savedStore === live ? "saved" : "saving"} />}
          {start.problem === "ilegible" ? (
            <Notice tone="warn" title="No se ha podido leer lo que había guardado">
              Se ha apartado una copia en este dispositivo, sin borrar nada, y se empieza con el piso de ejemplo.
            </Notice>
          ) : null}
          {start.problem === "recortado" ? (
            <Notice tone="warn">Algún cuadro guardado tenía más circuitos, aparatos o cables de los que admite un cuadro y se ha recortado a lo que cabe.</Notice>
          ) : null}
          {otherTab === "al-dia" ? <Notice tone="info">Este cuadro se ha cambiado en otra pestaña. Aquí ya está al día.</Notice> : null}
          {otherTab === "borrado" ? <Notice tone="info">El cuadro que tenías abierto se ha borrado en otra pestaña.</Notice> : null}
          {otherTab === "copia" ? (
            <Notice tone="warn" title="Este cuadro se ha cambiado a la vez en otra pestaña">
              No se pierde nada: lo que has hecho aquí sigue en una copia, que es la que tienes abierta, y lo de la otra pestaña está en el cuadro de antes.
            </Notice>
          ) : null}
          {unsavable ? <Notice tone="warn">Este cuadro no se puede guardar tal como está. Lo último que se guardó bien sigue en el dispositivo.</Notice> : null}
        </div>

        <div className="mt-3 grid items-start gap-5 xl:grid-cols-[24rem_minmax(0,1fr)]">
          <Card id="cuadro-instalacion" className={cn(flatOnMobile, "w-full p-4 sm:p-5 max-xl:max-w-2xl max-xl:justify-self-center xl:sticky xl:top-20 xl:max-h-[calc(100dvh-6rem)] xl:overflow-y-auto", hidden("instalacion"))}>
            {whole ? <Configuration design={design} setup={setup} panel={panel} extract={start.extract} dispatch={act} /> : <Skeleton className="h-[40rem]" />}
          </Card>

          <div className="grid min-w-0 gap-5">
            <section aria-label="Cuadro" className={cn("grid min-w-0 gap-3", hidden("cuadro"))}>
              <StatusDisplay name={name} title={setup.title} wireCount={design.wires.length} powered={powered} circuits={setup.circuits.length} missing={missing} tally={tally} hint={hintText(panel, state, sim, tally.verdict === "por-empezar")} message={state.message} />
              <Card className={cn(flatOnMobile, "min-w-0 p-3 sm:p-4")}>
                <div role="toolbar" aria-label="Cablear" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 lg:flex-wrap lg:overflow-visible">
                  <button type="button" className={cn(toolButton, toolButtonPrimary)} onClick={() => act({ type: "autoWire", now: Date.now() })}>
                    <Plug aria-hidden />
                    Cablear todo
                  </button>
                  <button
                    type="button"
                    className={cn(toolButton, guide && "border-accent-foreground bg-accent font-semibold text-accent-foreground hover:bg-accent-hover")}
                    disabled={missing === 0 && !guide}
                    onClick={() => act({ type: "nextWire", now: Date.now() })}
                  >
                    <Route aria-hidden />
                    {guide ? "Poner este cable" : "Siguiente cable"}
                  </button>
                  <button type="button" className={toolButton} disabled={missing === 0} onClick={() => act({ type: "completeWires", now: Date.now() })}>
                    <ListChecks aria-hidden />
                    Completar lo que falta
                  </button>
                  <span aria-hidden className="mx-0.5 w-px shrink-0 self-stretch bg-border" />
                  <button type="button" aria-label="Deshacer" title="Deshacer (Ctrl+Z)" className={cn(toolButton, "w-11 px-0")} disabled={state.undo.length === 0} onClick={() => act({ type: "undo", now: Date.now() })}>
                    <Undo2 aria-hidden />
                  </button>
                  <button type="button" aria-label="Rehacer" title="Rehacer (Ctrl+Y)" className={cn(toolButton, "w-11 px-0")} disabled={state.redo.length === 0} onClick={() => act({ type: "redo", now: Date.now() })}>
                    <Redo2 aria-hidden />
                  </button>
                </div>
                <div className="-mx-1 mt-2 flex items-center gap-2 overflow-x-auto px-1 pb-1 lg:flex-wrap lg:overflow-visible">
                  {/* En el móvil va primero «Añadir aparato»: lo demás se alcanza deslizando. En pantallas anchas va sobre la esquina del dibujo */}
                  <div className="order-2 shrink-0 lg:hidden">{addButton}</div>
                  <button type="button" className={cn(toolButton, "max-lg:order-4")} disabled={state.selectedWire < 0} onClick={() => act({ type: "removeWire", now: Date.now() })}>
                    <Trash2 aria-hidden />
                    Quitar cable
                  </button>
                  <button type="button" className={cn(toolButton, "max-lg:order-5")} disabled={design.wires.length === 0} onClick={() => act({ type: "clearWires", now: Date.now() })}>
                    <Unplug aria-hidden />
                    Quitar todos
                  </button>
                  <div role="radiogroup" aria-label="Color del próximo cable" className="flex shrink-0 rounded-control border-[1.5px] border-input bg-card p-[3px] max-lg:order-3">
                    {COLOR_CHOICES.map((choice) => (
                      <button
                        key={choice.value}
                        type="button"
                        role="radio"
                        aria-checked={design.color === choice.value}
                        aria-label={choice.label}
                        title={choice.value === "auto" ? "Cada cable sale del color de su borna" : `Próximo cable: ${choice.label.toLowerCase()}`}
                        className={cn(
                          "inline-flex min-h-[2.375rem] items-center gap-1.5 rounded-[6px] px-2.5 text-sm font-medium whitespace-nowrap",
                          design.color === choice.value ? "bg-primary text-primary-foreground" : "text-foreground hover:bg-muted",
                        )}
                        onClick={() => act({ type: "color", color: choice.value })}
                      >
                        {choice.value !== "auto" ? (
                          <span
                            aria-hidden
                            className="size-3.5 rounded-full border border-black/25 dark:border-white/60"
                            style={{ background: choice.value === "PE" ? `linear-gradient(90deg, ${WIRE_COLORS.PE.hex} 50%, #f2cf00 50%)` : WIRE_COLORS[choice.value].hex }}
                          />
                        ) : null}
                        {choice.short}
                      </button>
                    ))}
                  </div>
                </div>
                {adding ? (
                  <div id="cuadro-anadir" className="mt-3 border-t border-border pt-3">
                    <AddTray design={design} panel={panel} dispatch={act} />
                  </div>
                ) : null}
                <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border pt-3">
                  <ViewSwitch value={boardView} onChange={chooseBoardView} />
                  {in3D ? null : <div className="ml-auto shrink-0 lg:hidden">{zoomControl(true)}</div>}
                  <div className="ml-auto flex items-center gap-2 max-lg:hidden">
                    {addButton}
                    {in3D ? null : zoomControl(false)}
                  </div>
                </div>
                {no3D ? (
                  <div className="mt-3">
                    <Notice tone="warn" title="No se ha podido abrir el cuadro en 3D">
                      Puede ser la conexión o que este navegador no dibuje en 3D. Mientras tanto, el esquema hace lo mismo.
                    </Notice>
                  </div>
                ) : null}
                <div className="mt-3">
                  {in3D ? (
                    <LazyPanel3D
                      panel={panel}
                      extras={design.extras}
                      breakerModules={design.breakerModules}
                      name={name}
                      caption={setup.title}
                      wires={design.wires}
                      sim={sim}
                      states={result.states}
                      now={now}
                      selected={state.selected}
                      selectedWire={state.selectedWire}
                      lit={lit}
                      flash={flash}
                      burst={state.burst}
                      guide={guideWire}
                      left={state.guide?.left ?? 0}
                      missing={missing}
                      message={state.message}
                      onTerminal={(id) => act({ type: "terminal", id, now: Date.now() })}
                      onWire={(index) => act({ type: "wire", index, now: Date.now() })}
                      onFocus={(focus) => act({ type: "focus", focus })}
                      onLever={(id) => act({ type: "lever", id, now: Date.now() })}
                      onTest={(id) => act({ type: "test", id, now: Date.now() })}
                      onPush={press}
                      onBackground={() => act({ type: "background" })}
                      onNext={() => act({ type: "nextWire", now: Date.now() })}
                      onRemoveWire={() => act({ type: "removeWire", now: Date.now() })}
                      onUnavailable={leave3D}
                    />
                  ) : null}
                  {/* En pantallas anchas el dibujo cambia de reparto: se espera a medirlas */}
                  {ready ? null : <Skeleton className="h-[26rem] max-sm:hidden" />}
                  <div id="cuadro-tablero" ref={boardRef} className={cn("scroll-mt-32 overflow-auto", in3D && "hidden", !ready && "sm:h-0 [&_svg]:h-auto! [&_svg]:max-w-full!")}>
                  {in3D ? null : (
                  <Board
                    panel={panel}
                    layout={layout}
                    traces={traces}
                    wires={design.wires}
                    sim={sim}
                    states={result.states}
                    now={now}
                    selected={state.selected}
                    selectedWire={state.selectedWire}
                    lit={lit}
                    flash={flash}
                    zoom={scale}
                    burst={state.burst}
                    guide={guide}
                    onTerminal={(id) => act({ type: "terminal", id, now: Date.now() })}
                    onDoubt={setDoubt}
                    onWire={(index) => act({ type: "wire", index, now: Date.now() })}
                    onFocus={(focus) => act({ type: "focus", focus })}
                    onLever={(id) => act({ type: "lever", id, now: Date.now() })}
                    onTest={(id) => act({ type: "test", id, now: Date.now() })}
                    onPush={press}
                    onBackground={() => act({ type: "background" })}
                  />
                  )}
                  </div>
                  {in3D ? null : (
                    <HelpBar
                      help={helpLine({ panel, wires: design.wires, sim, selected: state.selected, selectedWire: state.selectedWire, focused: lit !== null, guide: guideWire, left: state.guide?.left ?? 0, missing, message: state.message })}
                      onNext={() => act({ type: "nextWire", now: Date.now() })}
                      onRemoveWire={() => act({ type: "removeWire", now: Date.now() })}
                      className="sticky bottom-2 z-20 mt-2 rounded-[8px] border-[1.5px] border-foreground bg-card shadow-raised"
                    />
                  )}
                </div>
              </Card>
              {whole ? <ChecksCard checks={checks} tally={tally} /> : null}
            </section>

            {whole ? (
              <>
                <Card id="cuadro-esquema" className={cn(flatOnMobile, "min-w-0 scroll-mt-32 p-4 sm:p-5", hidden("esquema"))}>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                    <h2 className="panel-title">Esquema unifilar</h2>
                    <p className="text-sm text-muted-foreground">Se dibuja con tus cables. En tinta, lo que tiene tensión. Toca un circuito para verlo en el cuadro.</p>
                  </div>
                  {/* La hoja: marco de tinta, papel cuadriculado y cajetín */}
                  <div className="mt-3 overflow-hidden rounded-[6px] border-[1.5px] border-foreground bg-card">
                    <div ref={sheetRef} className="bg-grid overflow-x-auto px-2 py-3">
                      <SingleLine panel={panel} tree={tree} sim={sim} states={result.states} maxWidth={sheetWidth - 16} onFocus={showOnBoard} onLever={(id) => act({ type: "lever", id, now: Date.now() })} />
                    </div>
                    <dl className="grid grid-cols-2 border-t-[1.5px] border-foreground text-sm sm:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))]">
                      {(
                        [
                          ["Cuadro", name],
                          ["General", `IGA 2P ${setup.mainBreakerA} A`],
                          ["Diferenciales", `${rcds.length} × ${setup.rcdRatingA} A, 30 mA`],
                          ["Circuitos", String(setup.circuits.length)],
                        ] as const
                      ).map(([label, value], index) => (
                        <div key={label} className={cn("min-w-0 border-foreground px-3 py-2", index % 2 === 1 && "border-l-[1.5px]", index >= 2 && "max-sm:border-t-[1.5px]", index > 0 && "sm:border-l-[1.5px]")}>
                          <dt className="label-instrument text-muted-foreground">{label}</dt>
                          <dd className="mt-0.5 truncate font-semibold text-foreground">{value}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                  <div className="mt-4 overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead>
                        <tr className="text-muted-foreground">
                          <th className="py-1.5 pr-2 font-medium">Circuito</th>
                          <th className="py-1.5 pr-2 font-medium">Uso</th>
                          <th className="py-1.5 pr-2 font-medium">PIA</th>
                          <th className="py-1.5 pr-2 font-medium">Cable (mm²)</th>
                          <th className="py-1.5 pr-2 font-medium">Tubo</th>
                          <th className="py-1.5 font-medium">Dif.</th>
                        </tr>
                      </thead>
                      <tbody>
                        {setup.circuits.map((circuit) => (
                          <tr key={circuit.id} className="border-t border-border">
                            <td className="py-1.5 pr-2 font-semibold">{circuit.name}</td>
                            <td className="py-1.5 pr-2">{circuit.use}</td>
                            <td className="py-1.5 pr-2 whitespace-nowrap">{circuit.breakerA} A</td>
                            <td className="py-1.5 pr-2 whitespace-nowrap">2×{decimal(circuit.sectionMm2)}+TT</td>
                            <td className="py-1.5 pr-2 whitespace-nowrap">{circuit.conduitMm ? `${circuit.conduitMm} mm` : "–"}</td>
                            <td className="py-1.5 whitespace-nowrap">{circuit.rcd === "VE" ? "ID VE" : `ID${circuit.rcd}`}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Card>

                <div id="cuadro-entrega" className={cn("min-w-0 scroll-mt-32", hidden("entrega"))}>
                  <Delivery
                    name={name}
                    ownName={open.name}
                    panel={panel}
                    wires={design.wires}
                    checks={checks}
                    tally={tally}
                    breakerModules={design.breakerModules}
                    onBreakerModules={(modules) => act({ type: "design", change: (current) => (current.breakerModules === modules ? current : { ...current, breakerModules: modules }), now: Date.now() })}
                  />
                </div>
              </>
            ) : null}
          </div>
        </div>
      </div>
      {doubt ? (
        <TerminalChooser
          options={doubt.map((id) => ({ id, label: panel.terminals[id]?.long ?? id }))}
          onClose={() => setDoubt(null)}
          onChoose={(id) => {
            setDoubt(null);
            act({ type: "terminal", id, now: Date.now() });
          }}
        />
      ) : null}
    </>
  );
}
