"use client";

// El lienzo: enseña el dibujo, lo mueve y lo acerca, y convierte los toques en
// cambios. El dibujo y lo elegido los tiene el editor; aquí solo está la vista.

import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, type Dispatch, type ReactNode } from "react";
import { Eye, EyeOff, Maximize, Minus, Plus } from "lucide-react";
import { formatNumber } from "@/lib/formato";
import { addOpening } from "@/lib/planos/dibujo/huecos";
import { depthBehind } from "@/lib/planos/dibujo/encajar";
import { bumpEdge, notchCorner, roomArea, roomSize, splitEdge } from "@/lib/planos/dibujo/estancias";
import { boxOf, distance, growBox, insidePolygon, middle, place, type Box, type Line, type Vec } from "@/lib/planos/dibujo/geometria";
import { OPENING_KINDS, ROOM_KINDS, roomById, type DrawnRoom, type PlanDrawing } from "@/lib/planos/dibujo/modelo";
import { backingsOf, edgeById, edgesOf, outlineOf, type Edge } from "@/lib/planos/dibujo/paredes";
import { addPoint, dropPoint, spotOf } from "@/lib/planos/dibujo/puntos";
import { cn } from "@/lib/utils";
import { ZOOM_STEP } from "../gesto-rueda";
import type { LoadedUnderlay } from "./calcar/usar-fondo";
import { FloorsLayer, type LabelObstacle, LabelsLayer, OpeningsLayer, PointsLayer, SYMBOL_M, symbolScale, WallsLayer } from "./capas";
import type { EditorAction, EditorState } from "./estado";
import { watchGestures } from "./gestos";
import { dragTarget, grabs, openingSpot, pickTarget, reachOf, selectionBox, vertexUnder, type DragResult, type Scene, type Target } from "./tocar";
import { bringIntoView, fitView, keepInSight, panBy, resizeView, scaleBar, toScreen, toWorld, zoomAt, type Insets, type Size, type View } from "./vista";

/** Lo que se ve al empezar con el papel en blanco, en metros. */
const BLANK: Box = { minX: -1, minY: -1, maxX: 8, maxY: 7 };
/** Esquina que se quita y pilar que se saca de primeras, en metros: luego se ponen a su medida. */
const NOTCH_M = 0.8;
const PILLAR_M = 0.3;
/** Lo que acercan los botones y las teclas + y −. */
const KEY_ZOOM = ZOOM_STEP * ZOOM_STEP;

/** Lo que se deja libre alrededor del plano al encuadrarlo: en el móvil, lo justo. */
function insetsOf(size: Size, bar: boolean): Insets {
  const small = size.width < 700;
  return { top: bar ? 78 : small ? 22 : 40, right: small ? 22 : 72, bottom: small ? 62 : 44, left: small ? 22 : 44 };
}
/** Con el plano entero a la vista más pequeño que esto (px/m), para poner mecanismos se acerca la estancia. */
const CLOSE_K = 55;

const metres = (value: number): string => `${formatNumber(value, 2)} m`;

export interface CanvasProps {
  state: EditorState;
  dispatch: Dispatch<EditorAction>;
  /** Dibujo a medio arrastrar. */
  draft: DragResult | null;
  onDraft: (draft: DragResult | null) => void;
  /** Se ha tocado la medida de una pared (o la pared). */
  onMeasure: (edge: { roomId: string; edgeId: string }) => void;
  /** Pared que se está midiendo, para señalarla. */
  measuring: string | null;
  say: (message: string, tone?: "ok" | "bad") => void;
  /** Al cambiar, trae esa caja a la vista (o encuadra todo, si es `null`). */
  focus: { box: Box | null; nonce: number };
  /** Imagen que se calca, si la hay. */
  underlay: LoadedUnderlay | null;
  underlayShown: boolean;
  onUnderlayShown: (shown: boolean) => void;
  /** Que lo que se traza se pegue a las paredes de la imagen. */
  magnetic: boolean;
  /** Aviso que se enseña un momento, en la franja de abajo para no tapar el plano. */
  note: ReactNode;
}

export function Canvas({ state, dispatch, draft, onDraft, onMeasure, measuring, say, focus, underlay, underlayShown, onUnderlayShown, magnetic, note }: CanvasProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<Size | null>(null);
  const [view, setView] = useState<View>({ k: 40, x: 0, y: 0 });
  const [hover, setHover] = useState<Vec | null>(null);
  /** Escena en la que empezó el arrastre: se calcula siempre desde ella. */
  const started = useRef<Scene | null>(null);
  const flight = useRef(0);
  /** Mientras nadie acerque ni mueva la vista, el plano se queda encuadrado; `room` si se ha acercado una estancia al elegirla. */
  const framing = useRef<"plan" | "room" | "free">("plan");

  const { step, selection, tool } = state;
  const drawing = draft?.drawing ?? state.history.present;
  const shownSelection = draft?.selection ?? selection;
  const scale = symbolScale(view.k, step === "result" ? "look" : "touch");
  const symbolM = SYMBOL_M * scale;

  // --- Vista ---------------------------------------------------------------

  // En el resultado ya no hace falta la imagen de debajo.
  const placed = underlayShown && step !== "result" ? (drawing.underlay ?? null) : null;
  const image = underlay ? placed : null;
  const tracing = step === "rooms" ? placed : null;
  const below = tracing && underlay ? underlay.ink : null;
  // Mientras se calca se encuadra lo que hay dibujado en la imagen; después, el plano.
  const plan = useMemo(() => {
    const own = planBox(drawing);
    if (!own || !below) return own ?? below;
    return { minX: Math.min(own.minX, below.minX), minY: Math.min(own.minY, below.minY), maxX: Math.max(own.maxX, below.maxX), maxY: Math.max(own.maxY, below.maxY) };
  }, [drawing, below]);

  const fly = useCallback((to: View) => {
    cancelAnimationFrame(flight.current);
    const duration = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 260;
    let from: View | null = null;
    let begin = 0;
    const next = (now: number) => {
      if (begin === 0) begin = now;
      const t = duration === 0 ? 1 : Math.min(1, (now - begin) / duration);
      const ease = 1 - Math.pow(1 - t, 3);
      setView((current) => {
        from ??= current;
        // El zoom, en proporción; el sitio, siguiendo al zoom para que no se vea dar un rodeo.
        const k = from.k * Math.pow(to.k / from.k, ease);
        const share = Math.abs(to.k - from.k) < 1e-6 ? ease : (1 / from.k - 1 / k) / (1 / from.k - 1 / to.k);
        return t === 1 ? to : { k, x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share };
      });
      if (t < 1) flight.current = requestAnimationFrame(next);
    };
    flight.current = requestAnimationFrame(next);
  }, []);

  const land = () => cancelAnimationFrame(flight.current);

  const bar = tool !== null || measuring !== null;
  const wholePlan = (room: Size): View => fitView(plan ?? BLANK, room, insetsOf(room, bar));

  const onResize = useEffectEvent((next: Size) => {
    if (next.width < 1 || next.height < 1) return;
    if (!size) setView(wholePlan(next));
    else if (framing.current === "plan") fly(wholePlan(next));
    // Si cambia el ancho (se gira el móvil) se guarda el centro; si solo sube el panel, lo elegido no se queda debajo.
    else if (Math.abs(next.width - size.width) > 1) setView((current) => resizeView(current, size, next));
    else {
      const box = selectionBox(drawing, selection);
      if (box) fly(bringIntoView(view, box, next, insetsOf(next, bar)));
    }
    setSize(next);
  });
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const observer = new ResizeObserver(([entry]) => onResize({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(root);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(flight.current);
    };
  }, []);

  const onFocus = useEffectEvent(() => {
    if (!size) return;
    if (!focus.box || framing.current === "plan") {
      framing.current = "plan";
      fly(wholePlan(size));
    } else fly(bringIntoView(view, focus.box, size, insetsOf(size, bar)));
  });
  useEffect(() => {
    if (focus.nonce > 0) onFocus();
  }, [focus.nonce]);

  // Con el plano lejos no se acierta a poner un enchufe: al elegir una estancia se acerca, y al soltarla se vuelve.
  const chosenId = selection?.type === "room" ? selection.id : null;
  const nothing = selection === null;
  const onChosen = useEffectEvent(() => {
    if (!size) return;
    const room = chosenId && step === "points" ? roomById(drawing, chosenId) : undefined;
    if (room && (framing.current === "room" || (framing.current === "plan" && wholePlan(size).k < CLOSE_K))) {
      framing.current = "room";
      fly(fitView(growBox(boxOf(room.vertices), 0.35), size, insetsOf(size, bar)));
    } else if ((nothing || step !== "points") && framing.current === "room") {
      framing.current = "plan";
      fly(wholePlan(size));
    }
  });
  useEffect(() => onChosen(), [chosenId, nothing, step]);

  // La imagen que se calca llega un momento después que el dibujo.
  const loaded = below !== null;
  const onLoaded = useEffectEvent(() => {
    if (size && framing.current === "plan") fly(wholePlan(size));
  });
  useEffect(() => {
    if (loaded) onLoaded();
  }, [loaded]);

  // La barra de arriba no tapa el plano: si le cae encima, baja un poco.
  const onBar = useEffectEvent(() => {
    if (size && framing.current === "plan" && (!bar || (plan && toScreen(view, { x: 0, y: plan.minY }).y < 72))) fly(wholePlan(size));
  });
  useEffect(() => onBar(), [bar]);

  // --- Gestos ----------------------------------------------------------------

  const scene: Scene = { drawing: state.history.present, view, step, selection, tool, magnet: magnetic && tracing && underlay ? underlay.magnet : null };

  const settleView = (next: View): View => (size ? keepInSight(next, plan ?? BLANK, size) : next);

  const tap = (target: Target, at: Vec, touch: boolean) => {
    const present = state.history.present;
    const p = toWorld(view, at);
    if (target.type === "underlay") return;
    if (target.type === "draw") {
      // Un toque sin arrastrar la pone con su medida corriente alrededor del dedo.
      const [width, height] = ROOM_KINDS[target.kind].size;
      const half = { x: (width / 2) * view.k, y: (height / 2) * view.k };
      const next = dragTarget(scene, target, { x: at.x - half.x, y: at.y - half.y }, { x: at.x + half.x, y: at.y + half.y }, touch);
      if (next) dispatch({ type: "commit", drawing: next.drawing, select: next.selection, tool: null });
      return;
    }
    if (target.type === "chip") {
      if (selection?.type === "room") onMeasure({ roomId: selection.id, edgeId: target.edgeId });
      return;
    }
    if (tool?.type === "opening" && target.type !== "opening") {
      const spot = openingSpot(present, tool.kind, p, reachOf(view, touch) * 1.4);
      const added = spot && addOpening(present, tool.kind, spot.edge, spot.at, { reach: 10 / view.k });
      if (added) {
        dispatch({ type: "commit", drawing: added.drawing });
        say(`${OPENING_KINDS[tool.kind].name}: puesta. Tócala para cambiarla.`);
      } else say(OPENING_KINDS[tool.kind].outside ? "Ahí no cabe: toca una pared que dé fuera." : tool.kind === "open" ? "Toca el tabique entre dos estancias." : "Ahí no cabe: toca una pared con sitio.", "bad");
      return;
    }
    if (tool?.type === "point" && target.type !== "point") {
      const place = dropPoint(present, tool.block, p, reachOf(view, touch) * 1.4);
      if (place) dispatch({ type: "commit", drawing: addPoint(present, tool.block, place).drawing });
      else say("Toca dentro de una estancia, cerca de la pared.", "bad");
      return;
    }
    const room = selection?.type === "room" ? roomById(present, selection.id) : undefined;
    if (tool?.type === "notch" && room) {
      const vertex = vertexUnder(room, view, at, 90) ?? (insidePolygon(room.vertices, p) ? vertexUnder(room, view, at, Infinity) : null);
      const next = vertex && notchCorner(present, room.id, vertex, NOTCH_M, NOTCH_M);
      if (next) {
        dispatch({ type: "commit", drawing: next, tool: null });
        say("Esquina quitada. Toca sus medidas para ajustarla.");
      } else say(vertex ? "La estancia es muy pequeña para quitarle esa esquina." : "Toca cerca de una esquina de la estancia.", "bad");
      return;
    }
    if (tool?.type === "pillar" && room) {
      const next = target.type === "wall" ? pillarAt(present, room, target.edgeId, p) : null;
      if (next) {
        dispatch({ type: "commit", drawing: next, tool: null });
        say("Pilar puesto. Toca sus medidas para ajustarlo.");
      } else say(target.type === "wall" ? "Ahí no cabe un pilar." : "Toca la pared en la que va el pilar.", "bad");
      return;
    }
    if (tool?.type === "corners" && room) {
      if (target.type === "vertex") dispatch({ type: "tool", tool: { type: "corners", vertex: target.vertexId === tool.vertex ? null : target.vertexId } });
      else if (target.type === "wall") {
        const edge = edgeById(room, target.edgeId);
        const split = edge && splitEdge(present, room.id, edge.id, Math.round(nearestAlong(edge, p) * 20) / 20);
        if (split) dispatch({ type: "commit", drawing: split.drawing, tool: { type: "corners", vertex: split.second } });
      } else if (tool.vertex) dispatch({ type: "tool", tool: { type: "corners", vertex: null } });
      return;
    }
    switch (target.type) {
      case "wall":
        onMeasure({ roomId: target.roomId, edgeId: target.edgeId });
        break;
      case "vertex":
        break;
      case "empty":
        dispatch({ type: "select", selection: null });
        break;
      case "room":
        dispatch({ type: "select", selection: step === "openings" ? null : { type: "room", id: target.id } });
        break;
      default:
        if (tool) dispatch({ type: "tool", tool: null });
        dispatch({ type: "select", selection: { type: target.type, id: target.id } });
    }
  };

  const handlers = useEffectEvent(() => ({
    pick: (at: Vec, touch: boolean, element: Element | null): Target => {
      land();
      const chip = element?.closest<HTMLElement>("[data-chip]")?.dataset.chip;
      return chip ? { type: "chip", edgeId: chip } : pickTarget(scene, at, touch, symbolM);
    },
    grabs: (target: Target, touch: boolean) => target.type !== "chip" && grabs(scene, target, touch),
    onTap: tap,
    onDrag: (target: Target, from: Vec, at: Vec, touch: boolean) => {
      started.current ??= scene;
      const next = dragTarget(started.current, target, from, at, touch);
      if (next) onDraft(next);
    },
    onDrop: (target: Target, keep: boolean) => {
      started.current = null;
      if (keep && draft) dispatch({ type: "commit", drawing: draft.drawing, select: draft.selection, ...(target.type === "draw" ? { tool: null } : {}) });
      onDraft(null);
    },
    onPan: (dx: number, dy: number) => {
      land();
      framing.current = "free";
      setView((current) => settleView(panBy(current, dx, dy)));
    },
    onZoom: (at: Vec, factor: number) => {
      land();
      framing.current = "free";
      setView((current) => settleView(zoomAt(current, at, factor)));
    },
    onHover: setHover,
  }));

  useEffect(() => {
    const root = rootRef.current;
    return root ? watchGestures<Target>(root, () => handlers()) : undefined;
  }, []);

  const zoomBy = (factor: number) => {
    if (!size) return;
    framing.current = "free";
    fly(settleView(zoomAt(view, { x: size.width / 2, y: size.height / 2 }, factor)));
  };
  const zoomOut = () => {
    if (!size) return;
    framing.current = "plan";
    fly(wholePlan(size));
  };

  const onKey = useEffectEvent((event: KeyboardEvent) => {
    const target = event.target instanceof HTMLElement ? event.target : null;
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || target?.matches("input, select, textarea") || document.querySelector("[aria-modal='true']")) return;
    if (event.key === "+") zoomBy(KEY_ZOOM);
    else if (event.key === "-") zoomBy(1 / KEY_ZOOM);
    else if (event.key === "0") zoomOut();
  });
  useEffect(() => {
    const listen = (event: KeyboardEvent) => onKey(event);
    document.addEventListener("keydown", listen);
    return () => document.removeEventListener("keydown", listen);
  }, []);

  // --- Lo que se enseña ------------------------------------------------------

  const hovered = hover && !draft ? pickTarget(scene, hover, false, symbolM) : null;
  const ghost = hover && !draft ? ghostOf(state, view, hover, hovered) : null;
  const chosenRoom = shownSelection?.type === "room" ? roomById(drawing, shownSelection.id) : undefined;
  const editing = step === "rooms" && chosenRoom !== undefined;
  const pickingShape = tool?.type === "notch" || tool?.type === "corners";
  const wiring = step === "points" || step === "result";
  const symbols = useMemo(
    () =>
      wiring
        ? drawing.points.flatMap((point) => {
            const spot = spotOf(drawing, point);
            const out = point.edge === undefined ? 0 : symbolM / 2;
            return spot ? [{ x: spot.position.x + spot.facing.x * out, y: spot.position.y + spot.facing.y * out }] : [];
          })
        : undefined,
    [drawing, symbolM, wiring],
  );
  const [ox, oy] = [-view.x * view.k, -view.y * view.k];
  const peek = underlay !== null && drawing.underlay !== undefined && step !== "result";
  const chips = size && editing && !pickingShape && tool?.type !== "pillar" ? chipsOf(drawing, chosenRoom, view, size, peek ? 4 : 3) : NO_CHIPS;
  // El nombre de la de al lado se aparta de la medida que le cae encima. Con este peso, si le tapa una sola cifra, no sale.
  const over = chips.map(({ x, y }): LabelObstacle => ({ at: { x: x - ox, y: y - oy }, half: { x: CHIP.width / 2, y: CHIP.height / 2 }, weight: 6 }));
  const grid = view.k >= 13 ? view.k : view.k * 5;
  const ruler = scaleBar(view.k);

  return (
    <div className="relative h-full w-full overflow-hidden bg-[var(--stage)]">
      <div
        ref={rootRef}
        role="application"
        aria-label="Plano. Se elige una estancia tocándola; con las flechas se mueve lo elegido."
        tabIndex={0}
        data-canvas
        className="absolute inset-0 touch-none overflow-hidden outline-none select-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring [-webkit-touch-callout:none]"
        style={{ cursor: cursorOf(state, hovered, drawing, draft !== null) }}
      >
        {size ? (
          <>
            {image && underlay ? (
              // eslint-disable-next-line @next/next/no-img-element -- es una imagen del propio dispositivo, no de la web
              <img
                src={underlay.url}
                alt=""
                draggable={false}
                data-underlay
                className="pointer-events-none absolute top-0 left-0 max-w-none origin-top-left dark:hue-rotate-180 dark:invert"
                style={{ width: image.width, height: image.height, opacity: image.opacity, transform: `translate(${(image.x - view.x) * view.k}px, ${(image.y - view.y) * view.k}px) scale(${image.metersPerPixel * view.k})` }}
              />
            ) : null}
            <svg width={size.width} height={size.height} className="absolute inset-0 block" aria-hidden focusable="false">
              <defs>
                <pattern id="dibujar-cuadricula" width={grid} height={grid} patternUnits="userSpaceOnUse" patternTransform={`translate(${ox} ${oy})`}>
                  <path d={`M0 0H${grid}M0 0V${grid}`} stroke="var(--grid-line)" strokeWidth={1} fill="none" />
                </pattern>
              </defs>
              <rect width={size.width} height={size.height} fill="url(#dibujar-cuadricula)" />
              <g transform={`translate(${ox} ${oy}) scale(${view.k})`}>
                <WallsLayer drawing={drawing} over={image !== null} />
                <FloorsLayer rooms={drawing.rooms} selected={chosenRoom?.id ?? null} over={image !== null} />
                <OpeningsLayer drawing={drawing} selected={shownSelection?.type === "opening" ? shownSelection.id : null} />
                {ghost?.opening ? <OpeningsLayer drawing={ghost.drawing} only={ghost.opening} ghost /> : null}
              </g>
              <g transform={`translate(${ox} ${oy})`}>
                <LabelsLayer rooms={drawing.rooms} k={view.k} areas={!wiring} avoid={symbols} radius={(symbolM * view.k) / 2} over={over.length > 0 ? over : undefined} />
              </g>
              <g transform={`translate(${ox} ${oy}) scale(${view.k})`}>
                <PointsLayer drawing={drawing} scale={scale} selected={shownSelection?.type === "point" ? shownSelection.id : null} faint={step === "rooms" || step === "openings"} />
                {ghost?.point ? <PointsLayer drawing={ghost.drawing} scale={scale} only={ghost.point} selected={ghost.point} /> : null}
                {draft?.guides.map((guide, index) => <Guide key={index} line={guide} />)}
              </g>
              {editing && !draft ? <Handles room={chosenRoom} view={view} measuring={measuring} corners={pickingShape} vertex={tool?.type === "corners" ? tool.vertex : null} /> : null}
            </svg>
            {chosenRoom ? chips.map((chip) => <Chip key={chip.edgeId} {...chip} active={measuring === chip.edgeId} live={draft !== null} onOpen={() => onMeasure({ roomId: chosenRoom.id, edgeId: chip.edgeId })} />) : null}
          </>
        ) : null}
      </div>

      {draft ? <Readout drawing={drawing} draft={draft} /> : null}

      <div className="pointer-events-none absolute inset-x-2.5 bottom-2.5 flex items-end gap-2.5">
        <div aria-hidden className={cn("ml-0.5 shrink-0 font-mono text-[0.6875rem] leading-none text-muted-foreground", note && "max-lg:hidden")}>
          {ruler.metres < 1 ? `${Math.round(ruler.metres * 100)} cm` : `${ruler.metres} m`}
          <div className="mt-1 h-1.5 border-x-[1.5px] border-b-[1.5px] border-foreground/70" style={{ width: ruler.pixels }} />
        </div>
        <div className="flex min-w-0 flex-1 lg:justify-center">{note}</div>
        <div className="pointer-events-auto flex shrink-0 overflow-hidden rounded-control border-[1.5px] border-foreground bg-card lg:flex-col-reverse">
          {peek ? (
            <CanvasButton label={underlayShown ? "Ocultar el plano calcado" : "Ver el plano calcado"} onClick={() => onUnderlayShown(!underlayShown)}>
              {underlayShown ? <Eye aria-hidden /> : <EyeOff aria-hidden />}
            </CanvasButton>
          ) : null}
          <CanvasButton label="Ver el plano entero" onClick={zoomOut}>
            <Maximize aria-hidden />
          </CanvasButton>
          <CanvasButton label="Alejar" onClick={() => zoomBy(1 / KEY_ZOOM)}>
            <Minus aria-hidden />
          </CanvasButton>
          <CanvasButton label="Acercar" onClick={() => zoomBy(KEY_ZOOM)}>
            <Plus aria-hidden />
          </CanvasButton>
        </div>
      </div>
    </div>
  );
}

const planBox = (drawing: PlanDrawing): Box | null => {
  const points = outlineOf(drawing).flatMap((loop) => loop.points);
  return points.length > 0 ? boxOf(points) : null;
};

const nearestAlong = (edge: Edge, p: Vec): number => Math.min(edge.length, Math.max(0, (p.x - edge.a.x) * edge.u.x + (p.y - edge.a.y) * edge.u.y));

/** Pilar en una pared; cerca de la esquina, pegado a ella. */
function pillarAt(drawing: PlanDrawing, room: DrawnRoom, edgeId: string, p: Vec): PlanDrawing | null {
  const edge = edgeById(room, edgeId);
  if (!edge) return null;
  const along = nearestAlong(edge, p);
  const half = PILLAR_M / 2;
  const at = along < PILLAR_M * 1.2 ? half : along > edge.length - PILLAR_M * 1.2 ? edge.length - half : Math.round(along * 20) / 20;
  return bumpEdge(drawing, room.id, edge.id, at, PILLAR_M, PILLAR_M);
}

// ---------------------------------------------------------------------------
// Piezas del lienzo
// ---------------------------------------------------------------------------

function CanvasButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className="inline-flex size-11 items-center justify-center border-border text-foreground transition-colors not-first:border-l hover:bg-muted active:bg-border lg:not-first:border-l-0 lg:not-last:border-t [&_svg]:size-5">
      {children}
    </button>
  );
}

/** Línea con la que encaja lo que se arrastra. */
function Guide({ line }: { line: Line }) {
  const d = `M${line.a.x} ${line.a.y}L${line.b.x} ${line.b.y}`;
  return (
    <>
      <path d={d} className="stroke-accent" strokeWidth={5} strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      <path d={d} className="stroke-foreground" strokeWidth={1.2} strokeDasharray="5 4" vectorEffect="non-scaling-stroke" />
    </>
  );
}

/** Tiradores de las paredes de la estancia elegida o, con las herramientas de forma, sus esquinas. */
function Handles({ room, view, measuring, corners, vertex }: { room: DrawnRoom; view: View; measuring: string | null; corners: boolean; vertex: string | null }) {
  return (
    <>
      {edgesOf(room).map((edge) => {
        const [a, b] = [toScreen(view, edge.a), toScreen(view, edge.b)];
        const long = distance(a, b);
        if (edge.id === measuring) {
          return <path key={edge.id} d={`M${a.x} ${a.y}L${b.x} ${b.y}`} className="stroke-accent" strokeWidth={5} strokeLinecap="round" />;
        }
        if (corners || long < 34) return null;
        const c = middle(a, b);
        const angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
        return <rect key={edge.id} x={-13} y={-4} width={26} height={8} rx={4} transform={`translate(${c.x} ${c.y}) rotate(${angle})`} className="fill-accent stroke-accent-foreground" strokeWidth={1.5} />;
      })}
      {corners
        ? room.vertices.map((item) => {
            const c = toScreen(view, item);
            return <circle key={item.id} cx={c.x} cy={c.y} r={item.id === vertex ? 10 : 7.5} className={cn(item.id === vertex ? "fill-accent-foreground stroke-accent" : "fill-accent stroke-accent-foreground")} strokeWidth={item.id === vertex ? 4 : 2} />;
          })
        : null}
    </>
  );
}

interface ChipSpot {
  edgeId: string;
  x: number;
  y: number;
  text: string;
  name: string;
}

const CHIP = { width: 62, height: 28 };
const NO_CHIPS: ChipSpot[] = [];

/** Con los botones de acercar abajo a la derecha, en fila o (en pantallas anchas) en columna: lo que caiga debajo no se puede tocar. */
function underControls(p: Vec, size: Size, buttons: number): boolean {
  const [long, short] = [buttons * 44 + 16, 60];
  const inside = (width: number, height: number): boolean => p.x + CHIP.width / 2 > size.width - width && p.y + CHIP.height / 2 > size.height - height;
  return inside(long, short) || (size.width >= 650 && inside(short, long));
}

/** Dónde va la medida de cada pared: por dentro si la estancia es amplia y, si no, por fuera. En un rectángulo basta con dos. */
function chipsOf(drawing: PlanDrawing, room: DrawnRoom, view: View, size: Size, buttons: number): ChipSpot[] {
  const inView = (p: Vec): boolean => p.x > CHIP.width / 2 + 2 && p.x < size.width - CHIP.width / 2 - 2 && p.y > CHIP.height / 2 + 2 && p.y < size.height - CHIP.height / 2 - 2 && !underControls(p, size, buttons);
  const spots = edgesOf(room).flatMap((edge) => {
    if (edge.length * view.k < 22) return [];
    const half = Math.abs(edge.n.x) * (CHIP.width / 2) + Math.abs(edge.n.y) * (CHIP.height / 2);
    const thickness = Math.max(...backingsOf(drawing, edge).map((backing) => backing.thickness), 0.1);
    const centre = middle(edge.a, edge.b);
    const outside = toScreen(view, place(centre, edge.n, -(thickness + (half + 5) / view.k)));
    const inside = toScreen(view, place(centre, edge.n, (half + 10) / view.k));
    // Por dentro, sin llegar al rótulo del centro.
    const roomy = (depthBehind(edge) ?? 0) * view.k > 4 * half + 90 && inView(inside);
    const out = !roomy && inView(outside);
    const free = backingsOf(drawing, edge).every((backing) => backing.other === null);
    const spot = out ? outside : inside;
    return [{ edge, spot, rank: (roomy ? 0 : out ? 1 : 3) + (free || roomy ? 0 : 1) + (inView(spot) ? 0 : 6) }];
  });
  const rectangle = room.vertices.length === 4 && spots.length === 4 && [0, 1].every((index) => Math.abs(spots[index].edge.length - spots[index + 2].edge.length) < 0.002);
  const chosen = rectangle ? [0, 1].map((index) => (spots[index + 2].rank < spots[index].rank ? spots[index + 2] : spots[index])) : spots;
  return chosen.map(({ edge, spot }) => ({ edgeId: edge.id, x: spot.x, y: spot.y, text: formatNumber(edge.length, 2), name: `Medida de la pared de ${formatNumber(edge.length, 2)} metros` }));
}

function Chip({ edgeId, x, y, text, name, active, live, onOpen }: ChipSpot & { active: boolean; live: boolean; onOpen: () => void }) {
  return (
    <button
      type="button"
      data-chip={edgeId}
      aria-label={`${name}: tocar para cambiarla`}
      // Con el dedo o el ratón lo atiende el lienzo; esto es para el teclado.
      onClick={(event) => event.detail === 0 && onOpen()}
      style={{ transform: `translate(${Math.round(x - CHIP.width / 2)}px, ${Math.round(y - CHIP.height / 2)}px)`, width: CHIP.width, height: CHIP.height }}
      className={cn(
        "absolute top-0 left-0 inline-flex items-center justify-center rounded-thumb border-[1.5px] font-mono text-[0.8125rem] font-semibold before:absolute before:-inset-2 before:content-['']",
        active ? "border-accent-foreground bg-accent text-accent-foreground" : live ? "border-transparent bg-foreground text-background" : "border-foreground bg-card text-foreground",
      )}
    >
      {text}
    </button>
  );
}

/** Medida en vivo de lo que se arrastra. */
function Readout({ drawing, draft }: { drawing: PlanDrawing; draft: DragResult }) {
  const text = readoutOf(drawing, draft);
  if (!text) return null;
  return (
    <p className="pointer-events-none absolute top-3 left-1/2 max-w-[calc(100%-1.5rem)] -translate-x-1/2 truncate rounded-control bg-foreground px-3 py-1.5 font-mono text-sm font-semibold text-background" role="status">
      {text}
    </p>
  );
}

function readoutOf(drawing: PlanDrawing, { selection }: DragResult): string | null {
  if (selection?.type === "room") {
    const room = roomById(drawing, selection.id);
    if (!room) return null;
    const { width, height } = roomSize(room);
    return `${formatNumber(width, 2)} × ${metres(height)} · ${formatNumber(roomArea(room), 2)} m²`;
  }
  if (selection?.type === "opening") {
    const opening = drawing.openings.find((item) => item.id === selection.id);
    const room = opening && roomById(drawing, opening.roomId);
    const edge = room && edgeById(room, opening.edge);
    if (!opening || !edge) return null;
    return `A ${metres(Math.max(0, Math.min(opening.at, edge.length - opening.at) - opening.width / 2))} de la esquina`;
  }
  const point = drawing.points.find((item) => item.id === selection?.id);
  const room = point && roomById(drawing, point.roomId);
  if (!point || !room) return null;
  const edge = point.edge === undefined ? undefined : edgeById(room, point.edge);
  return edge && point.at !== undefined ? `A ${metres(Math.min(point.at, edge.length - point.at))} de la esquina` : room.name;
}

/** Lo que se pondría al pulsar, para verlo antes con el ratón. */
function ghostOf(state: EditorState, view: View, at: Vec, hovered: Target | null): { drawing: PlanDrawing; opening?: string; point?: string } | null {
  const drawing = state.history.present;
  const p = toWorld(view, at);
  if (state.tool?.type === "opening" && hovered?.type !== "opening") {
    const spot = openingSpot(drawing, state.tool.kind, p, reachOf(view, false) * 1.4);
    const added = spot && addOpening(drawing, state.tool.kind, spot.edge, spot.at, { reach: 10 / view.k });
    return added ? { drawing: added.drawing, opening: added.opening.id } : null;
  }
  if (state.tool?.type === "point" && hovered?.type !== "point") {
    const place = dropPoint(drawing, state.tool.block, p, reachOf(view, false) * 1.4);
    if (!place) return null;
    const added = addPoint(drawing, state.tool.block, place);
    return { drawing: added.drawing, point: added.point.id };
  }
  return null;
}

function cursorOf({ tool, step, selection }: EditorState, hovered: Target | null, drawing: PlanDrawing, dragging: boolean): string {
  if (dragging) return "grabbing";
  if (tool?.type === "room") return "crosshair";
  if (tool?.type === "underlay") return "grab";
  if (!hovered) return tool ? "crosshair" : "grab";
  if (hovered.type === "chip") return "pointer";
  if (hovered.type === "vertex") return "move";
  if (hovered.type === "wall") {
    if (tool?.type === "corners") return "copy";
    const room = roomById(drawing, hovered.roomId);
    const edge = room && edgeById(room, hovered.edgeId);
    return edge && Math.abs(edge.n.x) > Math.abs(edge.n.y) ? "ew-resize" : "ns-resize";
  }
  if (tool) return hovered.type === "opening" || hovered.type === "point" ? "pointer" : "crosshair";
  if (hovered.type === "empty") return "grab";
  if (hovered.type === "room") return step === "rooms" && selection?.id === hovered.id ? "move" : step === "openings" ? "grab" : "pointer";
  return "pointer";
}
