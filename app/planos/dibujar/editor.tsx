"use client";

// El editor a pantalla completa: el lienzo, el panel del paso en el que se está
// y la barra de pasos. En el móvil el panel va debajo; en el ordenador, al lado.

import dynamic from "next/dynamic";
import { Fragment, useCallback, useEffect, useEffectEvent, useMemo, useReducer, useRef, useState, type Dispatch } from "react";
import { createPortal, flushSync } from "react-dom";
import { ArrowLeft, Check, DoorOpen, LayoutDashboard, LayoutGrid, Minus, MousePointer2, Plus, Plug, Pointer, Redo2, Undo2 } from "lucide-react";
import { StepTerminal } from "@/components/esquemas/step-terminal";
import { Button } from "@/components/ui/button";
import { usePendingSave } from "@/lib/dispositivo/use-guardado-local";
import type { LocalSaveProblem } from "@/lib/dispositivo/guardar";
import { findLibraryBlock } from "@/lib/planos/bloques";
import { checkDrawing } from "@/lib/planos/dibujo/comprobar";
import type { Extra } from "@/lib/planos/dibujo/colocar";
import { addRoom, moveRoom, outlineForNew, removeRoom, removeVertex } from "@/lib/planos/dibujo/estancias";
import { isBlank } from "@/lib/planos/dibujo/guardar";
import { fitOpening, changeOpening, removeOpening } from "@/lib/planos/dibujo/huecos";
import { OPENING_KINDS, ROOM_KINDS, roomById, type DrawnRoomKind, type PlanDrawing } from "@/lib/planos/dibujo/modelo";
import { edgeById } from "@/lib/planos/dibujo/paredes";
import { dropPoint, movePoint, removePoint, spotOf } from "@/lib/planos/dibujo/puntos";
import { boxOf, type Box } from "@/lib/planos/dibujo/geometria";
import { cn } from "@/lib/utils";
import type { TracedImage } from "./calcar/calcar";
import { useUnderlay } from "./calcar/usar-fondo";
import { editorReducer, FIRST_ROOM_HINT, startEditor, type EditorAction, type EditorState, type Selection, type Step, type Tool } from "./estado";
import { Canvas, type CanvasHandle } from "./lienzo";
import { useCarry } from "./llevar";
import { OpeningsStep } from "./paso-huecos";
import { PointsStep } from "./paso-instalacion";
import { putEdgeLength, RoomsStep } from "./paso-estancias";
import { ResultStep } from "./paso-resultado";
import { IconButton, MeasureInput, ROOM_ICONS } from "./piezas";
import { FIRST_KIND, selectionBox, type DragResult } from "./tocar";
import { useFieldInView, useVisibleArea } from "./ventana";

const TraceWindow = dynamic(() => import("./calcar/calcar").then((module) => module.TraceWindow), { ssr: false });

/** Con esto se ve la imagen que se calca sin que tape lo que se dibuja. */
const UNDERLAY_OPACITY = 0.7;

export interface StepProps {
  /** El dibujo que se ve: el de verdad o cómo quedaría lo que se está arrastrando. */
  drawing: PlanDrawing;
  state: EditorState;
  dispatch: Dispatch<EditorAction>;
  say: (message: string, tone?: "ok" | "bad") => void;
  /** Trae una pieza a la vista. `drawing`: si acaba de cambiar. */
  show: (selection: Selection, drawing?: PlanDrawing) => void;
  /** El lienzo, para llevarle lo que se coge de las filas de botones. */
  canvas: () => CanvasHandle | null;
}

const STEPS: ReadonlyArray<{ id: Step; name: string; short: string; icon: typeof LayoutGrid }> = [
  { id: "rooms", name: "Estancias", short: "Estancias", icon: LayoutGrid },
  { id: "openings", name: "Puertas y ventanas", short: "Puertas", icon: DoorOpen },
  { id: "points", name: "Instalación", short: "Instalación", icon: Plug },
  { id: "result", name: "Resultado", short: "Resultado", icon: LayoutDashboard },
];

interface EditorProps {
  initial: PlanDrawing;
  /** Empezar por la imagen que se va a calcar; `file`, si ya se trae. */
  trace?: { file: File | null } | null;
  onSave: (drawing: PlanDrawing) => LocalSaveProblem | null;
  onExit: () => void;
}

export function Editor({ initial, trace = null, onSave, onExit }: EditorProps) {
  const [state, act] = useReducer(editorReducer, initial, startEditor);
  const [draft, setDraft] = useState<DragResult | null>(null);
  const [measuring, setMeasuring] = useState<{ roomId: string; edgeId: string } | null>(null);
  const [notice, setNotice] = useState<{ message: string; tone: "ok" | "bad"; nonce: number } | null>(null);
  const [focus, setFocus] = useState<{ box: Box | null; nonce: number }>({ box: null, nonce: 0 });
  /** La estancia que se acaba de añadir: en el ordenador, lista para teclear su medida. */
  const [fresh, setFresh] = useState<string | null>(null);
  /** Con un plano debajo, lo natural es trazar encima. */
  const [tracing, setTracing] = useState(initial.underlay !== undefined);
  const [extras, setExtras] = useState<ReadonlySet<Extra>>(new Set());
  const [underlayWindow, setUnderlayWindow] = useState<{ mode: "choose" | "measure"; file: File | null } | null>(trace ? { mode: "choose", file: trace.file } : null);
  const [underlayShown, setUnderlayShown] = useState(true);
  const [magnetic, setMagnetic] = useState(true);
  const area = useVisibleArea();
  const canvasRef = useRef<CanvasHandle>(null);
  const present = state.history.present;
  const drawing = draft?.drawing ?? present;

  // --- Guardado ---------------------------------------------------------------

  const [saved, setSaved] = useState(initial);
  const [problem, setProblem] = useState<LocalSaveProblem | null>(null);
  const save = useMemo(
    () =>
      present === saved
        ? null
        : () => {
            const failed = onSave(present);
            setProblem(failed);
            if (!failed) setSaved(present);
            return !failed;
          },
    [present, saved, onSave],
  );
  const { flush } = usePendingSave(save);

  // --- Avisos y vista -----------------------------------------------------------

  const say = useCallback((message: string, tone: "ok" | "bad" = "ok") => setNotice((last) => ({ message, tone, nonce: (last?.nonce ?? 0) + 1 })), []);
  // Un aviso habla de lo último que se ha hecho: con lo siguiente se quita, y no tapa el plano.
  const dispatch = useCallback((action: EditorAction) => {
    if (action.type !== "settle") setNotice(null);
    act(action);
  }, []);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), notice.tone === "bad" ? 5200 : 3800);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const show = useCallback(
    (selection: Selection, from: PlanDrawing = present) => {
      const box = selectionBox(from, selection);
      if (box) setFocus((last) => ({ box, nonce: last.nonce + 1 }));
    },
    [present],
  );

  const goTo = (step: Step, selection: Selection = null) => {
    setMeasuring(null);
    dispatch({ type: "step", step, selection });
    if (selection) show(selection);
  };

  /** Pone una estancia con su medida corriente, pegada a la elegida si la hay. */
  const putRoom = (kind: DrawnRoomKind) => {
    const added = addRoom(present, kind, outlineForNew(present, kind, state.selection?.type === "room" ? state.selection.id : undefined));
    const selection: Selection = { type: "room", id: added.room.id };
    dispatch({ type: "commit", drawing: added.drawing, select: selection, tool: null });
    show(selection, added.drawing);
    setFresh(added.room.id);
    if (present.rooms.length === 0) say(FIRST_ROOM_HINT);
  };

  const { loaded: underlay, missing: underlayMissing } = useUnderlay(present.underlay);
  const placeUnderlay = (image: TracedImage) => {
    const size = { x: image.width * image.metersPerPixel, y: image.height * image.metersPerPixel };
    const before = present.underlay;
    const around = before
      ? { minX: before.x, minY: before.y, maxX: before.x + before.width * before.metersPerPixel, maxY: before.y + before.height * before.metersPerPixel }
      : present.rooms.length > 0
        ? boxOf(present.rooms.flatMap((room) => room.vertices))
        : { minX: 0, minY: 0, maxX: size.x, maxY: size.y };
    // Con el centro donde estaba la de antes, o en el de lo ya dibujado.
    const corner = { x: (around.minX + around.maxX - size.x) / 2, y: (around.minY + around.maxY - size.y) / 2 };
    const loose = !before && present.rooms.length > 0;
    dispatch({
      type: "commit",
      drawing: { ...present, underlay: { ...image, ...corner, opacity: before?.opacity ?? UNDERLAY_OPACITY } },
      select: null,
      tool: loose ? { type: "underlay" } : present.rooms.length === 0 ? { type: "room", kind: "living" } : null,
    });
    setUnderlayWindow(null);
    setUnderlayShown(true);
    setTracing(true);
    setFocus((last) => ({ box: null, nonce: last.nonce + 1 }));
  };

  const issues = useMemo(() => (state.step === "result" ? checkDrawing(present) : []), [present, state.step]);

  // La medida abierta es de una pared de la estancia elegida: si deja de estarlo, se cierra.
  const measured = measuring && state.selection?.type === "room" && state.selection.id === measuring.roomId ? roomById(present, measuring.roomId) : undefined;
  const measuredEdge = measured && measuring ? edgeById(measured, measuring.edgeId) : undefined;

  // --- Teclado ------------------------------------------------------------------

  const onKey = useEffectEvent((event: KeyboardEvent) => {
    const target = event.target instanceof HTMLElement ? event.target : null;
    if (event.defaultPrevented || document.querySelector("[aria-modal='true']")) return;
    const writing = target?.matches("input, select, textarea") ?? false;
    const command = event.ctrlKey || event.metaKey;
    // En una medida que aún no se ha tocado no hay nada escrito que deshacer: se deshace lo del plano.
    if (command && (!writing || target?.dataset.untouched) && (event.key.toLowerCase() === "z" || event.key.toLowerCase() === "y")) {
      event.preventDefault();
      dispatch({ type: event.shiftKey || event.key.toLowerCase() === "y" ? "redo" : "undo" });
      return;
    }
    if (event.key === "Escape") {
      if (measuring) setMeasuring(null);
      else if (state.tool) dispatch({ type: "tool", tool: null });
      else if (state.selection) dispatch({ type: "select", selection: null });
      return;
    }
    if (writing || command || event.altKey) return;
    if ((event.key === "Delete" || event.key === "Backspace") && state.selection) {
      event.preventDefault();
      dispatch({ type: "commit", drawing: without(present, state.selection), select: null });
      return;
    }
    const arrow = { ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 } }[event.key];
    if (arrow && state.selection && !target?.closest("[role='tablist']")) {
      event.preventDefault();
      const by = event.shiftKey ? 0.1 : 0.01;
      const next = nudge(present, state.selection, { x: arrow.x * by, y: arrow.y * by });
      if (next) dispatch({ type: "commit", drawing: next, mark: `flechas-${state.selection.id}` });
    }
  });
  useEffect(() => {
    const listen = (event: KeyboardEvent) => onKey(event);
    document.addEventListener("keydown", listen);
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", listen);
      document.body.style.overflow = overflow;
    };
  }, []);

  // La página de detrás no se toca ni se lee mientras se dibuja; al salir se vuelve a donde se estaba.
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const behind = [...document.body.children].filter((element): element is HTMLElement => element instanceof HTMLElement && element !== root && !element.inert && !element.matches("script, style, next-route-announcer"));
    for (const element of behind) element.inert = true;
    root.focus({ preventScroll: true });
    return () => {
      for (const element of behind) element.inert = false;
      previous?.focus({ preventScroll: true });
    };
  }, []);

  // Al cambiar de paso o de pieza, el panel empieza por arriba.
  const panelRef = useRef<HTMLElement>(null);
  const shown = state.selection?.id ?? state.step;
  useEffect(() => {
    panelRef.current?.scrollTo({ top: 0 });
  }, [shown]);
  useFieldInView(panelRef, area);

  const canvas = () => canvasRef.current;
  const stepProps: StepProps = { drawing, state, dispatch, say, show, canvas };

  return createPortal(
    <div
      ref={rootRef}
      role="dialog"
      aria-label={`Editor del plano ${present.name}`}
      tabIndex={-1}
      // El editor ocupa lo que deja libre el teclado. Mientras sube y baja, el fondo lo cubre todo y la página de detrás no asoma.
      className="fixed inset-x-0 z-50 flex flex-col bg-background text-foreground outline-none before:fixed before:inset-x-0 before:-inset-y-1/2 before:-z-10 before:bg-background"
      style={{ top: area.top, height: area.height || "100dvh" }}
    >
      <header className={cn("flex h-14 shrink-0 items-center gap-1 border-b border-border bg-background px-1.5 lg:gap-3 lg:px-3 sideways:h-12", area.keyboard && "sideways:not-focus-within:hidden")}>
        <IconButton
          label="Salir a mis planos"
          onClick={() => {
            flush();
            onExit();
          }}
        >
          <ArrowLeft aria-hidden />
        </IconButton>
        <div className="flex min-w-0 flex-1 flex-col lg:max-w-60 lg:flex-none lg:basis-60">
          <input
            aria-label="Nombre del plano"
            value={present.name}
            maxLength={80}
            autoComplete="off"
            enterKeyHint="done"
            onChange={(event) => dispatch({ type: "commit", drawing: { ...present, name: event.target.value }, mark: "nombre" })}
            onBlur={() => dispatch({ type: "settle" })}
            onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
            className="h-6 w-full min-w-0 truncate rounded-[3px] bg-transparent text-[0.9375rem] font-semibold text-foreground outline-none focus:bg-card focus:ring-2 focus:ring-ring"
          />
          <span className={cn("text-[0.6875rem] leading-4", problem ? "font-medium text-bad-text" : "text-muted-foreground")} role="status">
            {problem === "lleno" ? "Sin sitio para guardar" : problem ? "Este navegador no deja guardar" : present === saved ? "Guardado en este dispositivo" : "Guardando…"}
          </span>
        </div>
        <nav aria-label="Pasos" className="hidden min-w-0 flex-1 justify-center lg:flex sideways:flex sideways:flex-none sideways:gap-1">
          {STEPS.map((step, index) => (
            <Fragment key={step.id}>
              {index > 0 ? <span aria-hidden className="feeder-across w-6 min-w-1.5 self-center xl:w-10 sideways:hidden" /> : null}
              <button
                type="button"
                aria-current={step.id === state.step ? "step" : undefined}
                onClick={() => goTo(step.id)}
                className={cn(
                    "inline-flex min-h-11 shrink-0 items-center gap-2 rounded-control pr-2 text-sm whitespace-nowrap transition-colors sideways:px-2.5",
                    step.id === state.step ? "font-bold text-foreground sideways:bg-primary sideways:text-primary-foreground" : "font-medium text-muted-foreground hover:text-foreground",
                  )}
              >
                <StepTerminal number={index + 1} current={step.id === state.step} className="sideways:hidden" />
                <span className="sideways:hidden">{step.name}</span>
                <span className="hidden sideways:inline">{step.short}</span>
              </button>
            </Fragment>
          ))}
        </nav>
        <div className="flex shrink-0 items-center">
          <IconButton label="Deshacer" disabled={state.history.past.length === 0} onClick={() => dispatch({ type: "undo" })}>
            <Undo2 aria-hidden />
          </IconButton>
          <IconButton label="Rehacer" disabled={state.history.future.length === 0} onClick={() => dispatch({ type: "redo" })}>
            <Redo2 aria-hidden />
          </IconButton>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row sideways:flex-row">
        <div className="relative min-h-0 min-w-0 flex-1">
          <Canvas
            ref={canvasRef}
            state={state}
            dispatch={dispatch}
            draft={draft}
            onDraft={setDraft}
            // Sin esperar a React: el iPhone solo saca el teclado si el campo aparece durante el toque.
            onMeasure={(edge) => flushSync(() => setMeasuring(edge))}
            measuring={measuredEdge ? measuredEdge.id : null}
            say={say}
            focus={focus}
            underlay={underlay}
            underlayShown={underlayShown && !underlayMissing}
            onUnderlayShown={setUnderlayShown}
            magnetic={magnetic}
            note={
              notice && !draft ? (
                <p key={notice.nonce} role={notice.tone === "bad" ? "alert" : "status"} className={cn("max-w-md rounded-control px-3 py-2 text-sm leading-snug font-medium", notice.tone === "bad" ? "bg-warn-soft text-warn-text ring-1 ring-warn/40" : "bg-foreground text-background")}>
                  {notice.message}
                </p>
              ) : null
            }
            typing={area.keyboard}
          />
          {state.step === "rooms" && isBlank(present) && !state.tool ? (
            <FirstRoom canvas={canvas} hidden={draft !== null} onAdd={() => putRoom(FIRST_KIND)} onPut={setFresh} />
          ) : null}
          <div className="pointer-events-none absolute inset-x-0 top-0 flex justify-center p-2.5">
            {draft ? null : measured && measuredEdge ? (
              <MeasureBar
                key={`${measured.id}-${measuredEdge.id}`}
                length={measuredEdge.length}
                onCommit={(wanted) => {
                  const result = putEdgeLength(present, measured.id, measuredEdge.id, wanted);
                  if ("problem" in result) return result.problem;
                  dispatch({ type: "commit", drawing: result.drawing });
                  return null;
                }}
                onDone={() => setMeasuring(null)}
              />
            ) : state.tool ? (
              <ToolBar tool={state.tool} state={state} dispatch={dispatch} say={say} />
            ) : null}
          </div>
        </div>

        <aside
          ref={panelRef}
          aria-label={STEPS.find((step) => step.id === state.step)?.name}
          data-typing={area.keyboard || undefined}
          className={cn(
            "shrink-0 overflow-y-auto overscroll-contain border-border bg-background px-4 pt-2 pb-4 max-lg:border-t lg:w-[23rem] lg:border-l lg:pt-3 sideways:w-72 sideways:border-t-0 sideways:border-l",
            // Con el teclado fuera casi no queda sitio: el panel solo está si se escribe en él; si se escribe en el plano, el plano se queda con todo.
            area.keyboard ? "max-lg:max-h-[min(56%,8.75rem)] max-lg:not-focus-within:hidden sideways:max-h-none" : "max-lg:max-h-[max(42%,13.25rem)] sideways:max-h-none",
          )}
        >
          {state.step === "rooms" ? <RoomsStep {...stepProps} fresh={fresh} onFresh={setFresh} onAdd={putRoom} tracing={tracing} onTracing={setTracing} underlay={{ missing: underlayMissing, magnetic, onMagnetic: setMagnetic, onChoose: () => setUnderlayWindow({ mode: "choose", file: null }), onMeasure: () => setUnderlayWindow({ mode: "measure", file: null }) }} /> : null}
          {state.step === "openings" ? <OpeningsStep {...stepProps} /> : null}
          {state.step === "points" ? <PointsStep {...stepProps} extras={extras} onExtras={setExtras} /> : null}
          {state.step === "result" ? <ResultStep {...stepProps} issues={issues} onGo={goTo} onFlush={flush} /> : null}
        </aside>
      </div>

      <nav aria-label="Pasos" className={cn("grid shrink-0 grid-cols-4 border-t border-border bg-background pb-[env(safe-area-inset-bottom)] lg:hidden sideways:hidden", area.keyboard && "hidden")}>
        {STEPS.map((step) => {
          const Icon = step.icon;
          const active = step.id === state.step;
          return (
            <button key={step.id} type="button" aria-current={active ? "step" : undefined} onClick={() => goTo(step.id)} className={cn("relative flex min-h-14 flex-col items-center justify-center gap-0.5 text-[0.6875rem] font-semibold transition-colors", active ? "text-foreground" : "text-muted-foreground")}>
              {active ? <span aria-hidden className="absolute inset-x-3 top-0 h-[3px] bg-foreground" /> : null}
              <Icon aria-hidden className="size-5" />
              {step.short}
            </button>
          );
        })}
      </nav>

      {underlayWindow ? <TraceWindow current={underlayWindow.mode === "measure" ? (present.underlay ?? null) : null} file={underlayWindow.file} onDone={placeUnderlay} onClose={() => setUnderlayWindow(null)} /> : null}
    </div>,
    document.body,
  );
}

/**
 * Con el papel en blanco, por dónde se empieza: el salón de un toque, o dibujado
 * con el dedo. Todo lo que no es el botón es papel. `hidden`: ya se está dibujando.
 * Los márgenes son los del lienzo: el salón sale justo ahí.
 */
function FirstRoom({ canvas, hidden, onAdd, onPut }: { canvas: () => CanvasHandle | null; hidden: boolean; onAdd: () => void; onPut: (id: string) => void }) {
  const { root, gripOf, tag } = useCarry({ canvas, onPut });
  const Icon = ROOM_ICONS[FIRST_KIND];
  return (
    <div ref={root} className={cn("pointer-events-none absolute inset-0 flex items-center justify-center pr-15 pl-4.5 lg:pr-18 lg:pl-11", hidden && "invisible")}>
      <div className="relative flex w-64 flex-col items-center gap-3 px-4 py-7 text-center">
        <span aria-hidden className="draw-corner absolute top-0 left-0 rounded-thumb border-[1.5px] border-dashed border-foreground/50 text-foreground">
          <Pointer className="absolute -right-4 -bottom-5 size-6 fill-background pointer-fine:hidden" />
          <MousePointer2 className="absolute -right-4 -bottom-4 hidden size-5 fill-background pointer-fine:block" />
        </span>
        <Button variant="accent" onClick={onAdd} {...gripOf({ piece: { type: "room", kind: FIRST_KIND }, label: ROOM_KINDS[FIRST_KIND].name, icon: <Icon aria-hidden /> })} className={cn("relative touch-none select-none", !hidden && "pointer-events-auto")}>
          <Plus aria-hidden />
          Poner el salón
        </Button>
        <p className="relative text-sm leading-snug text-muted-foreground">
          O dibújalo: arrastra <span className="pointer-fine:hidden">el dedo</span>
          <span className="hidden pointer-fine:inline">con el ratón</span> de una esquina a la contraria.
        </p>
        {tag}
      </div>
    </div>
  );
}

/** Quita lo elegido. */
function without(drawing: PlanDrawing, selection: NonNullable<Selection>): PlanDrawing {
  return selection.type === "room" ? removeRoom(drawing, selection.id) : selection.type === "opening" ? removeOpening(drawing, selection.id) : removePoint(drawing, selection.id);
}

/** Mueve lo elegido con las flechas. */
function nudge(drawing: PlanDrawing, selection: NonNullable<Selection>, by: { x: number; y: number }): PlanDrawing | null {
  if (selection.type === "room") return moveRoom(drawing, selection.id, by);
  if (selection.type === "opening") {
    const opening = drawing.openings.find((item) => item.id === selection.id);
    const room = opening && roomById(drawing, opening.roomId);
    const edge = room && edgeById(room, opening.edge);
    if (!opening || !edge) return null;
    const spot = fitOpening(drawing, edge, opening.kind, opening.at + by.x * edge.u.x + by.y * edge.u.y, opening.width, opening.id);
    return spot ? changeOpening(drawing, opening.id, { at: spot.at }) : null;
  }
  const point = drawing.points.find((item) => item.id === selection.id);
  const spot = point && spotOf(drawing, point);
  if (!point || !spot || point.outside) return null;
  const place = dropPoint(drawing, point.block, { x: spot.position.x + by.x + spot.facing.x * (point.edge === undefined ? 0 : 0.01), y: spot.position.y + by.y + spot.facing.y * (point.edge === undefined ? 0 : 0.01) }, 0.2);
  return place ? movePoint(drawing, point.id, place) : null;
}

const barClass = "pointer-events-auto flex w-full max-w-md items-center gap-2 rounded-card border-[1.5px] border-foreground bg-card p-1.5";

/** Medida exacta de una pared, arriba para que no la tape el teclado del móvil. */
function MeasureBar({ length, onCommit, onDone }: { length: number; onCommit: (length: number) => string | null; onDone: () => void }) {
  const by = (step: number) => onCommit(Math.round((length + step) * 1000) / 1000);
  return (
    <div role="group" aria-label="Medida de la pared" className={cn(barClass, "max-w-xs items-start")}>
      <IconButton label="Quitar 5 centímetros" className="border border-border" onClick={() => by(-0.05)}>
        <Minus aria-hidden />
      </IconButton>
      <MeasureInput label="Medida de la pared" hideLabel value={length} onCommit={onCommit} autoFocus onDone={onDone} className="min-w-0 flex-1" />
      <IconButton label="Añadir 5 centímetros" className="border border-border" onClick={() => by(0.05)}>
        <Plus aria-hidden />
      </IconButton>
      <IconButton label="Hecho" className="bg-primary text-primary-foreground hover:bg-primary-hover" onClick={onDone}>
        <Check aria-hidden />
      </IconButton>
    </div>
  );
}

function hintOf(tool: Tool): string {
  switch (tool.type) {
    case "room":
      return `${ROOM_KINDS[tool.kind].name}: arrastra de esquina a esquina.`;
    case "opening":
      return `${OPENING_KINDS[tool.kind].name}: ${tool.kind === "open" ? "toca el tabique que no hay." : "toca la pared en la que va."}`;
    case "point": {
      const block = findLibraryBlock(tool.block);
      return `${block?.title ?? "Mecanismo"}: toca ${block?.mount === "pared" ? "la pared en la que va." : "su sitio en el techo."}`;
    }
    case "notch":
      return "Toca la esquina que quieres quitar.";
    case "pillar":
      return "Toca la pared en la que va el pilar.";
    case "corners":
      return tool.vertex ? "Arrastra la esquina a su sitio." : "Arrastra una esquina, o toca una pared para añadir otra.";
    case "underlay":
      return "Arrastra la imagen hasta que cuadre con lo dibujado.";
  }
}

/** Qué hacer con la herramienta que se tiene en la mano. */
function ToolBar({ tool, state, dispatch, say }: { tool: Tool; state: EditorState; dispatch: Dispatch<EditorAction>; say: StepProps["say"] }) {
  const present = state.history.present;
  const vertex = tool.type === "corners" ? tool.vertex : null;
  const roomId = state.selection?.type === "room" ? state.selection.id : null;
  return (
    <div className={cn(barClass, "justify-between pl-3")}>
      <p role="status" className="min-w-0 text-sm leading-snug font-medium text-foreground">
        {hintOf(tool)}
      </p>
      <div className="flex shrink-0 gap-1.5">
        {vertex && roomId ? (
          <button
            type="button"
            onClick={() => {
              const next = removeVertex(present, roomId, vertex);
              if (next) dispatch({ type: "commit", drawing: next, tool: { type: "corners", vertex: null } });
              else say("Esa esquina no se puede quitar.", "bad");
            }}
            className="min-h-11 rounded-control border-[1.5px] border-border px-3 text-sm font-semibold text-bad-text hover:border-bad"
          >
            Quitarla
          </button>
        ) : null}
        <button type="button" onClick={() => dispatch({ type: "tool", tool: null })} className="min-h-11 rounded-control bg-primary px-3.5 text-sm font-semibold text-primary-foreground hover:bg-primary-hover">
          Listo
        </button>
      </div>
    </div>
  );
}
