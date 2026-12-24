"use client";

// El lienzo: enseña el dibujo, lo mueve y lo acerca, y convierte los toques en
// cambios. El dibujo y lo elegido los tiene el editor; aquí solo está la vista.

import { useEffect, useEffectEvent, useImperativeHandle, useMemo, useRef, useState, type Dispatch, type ReactNode, type Ref } from "react";
import { Eye, EyeOff, Maximize, Minus, Plus } from "lucide-react";
import { formatNumber } from "@/lib/formato";
import { findLibraryBlock } from "@/lib/planos/bloques";
import { crowdedBy, depthBehind } from "@/lib/planos/dibujo/encajar";
import { bumpEdge, notchCorner, roomArea, roomSize, splitEdge } from "@/lib/planos/dibujo/estancias";
import { boxOf, distance, insidePolygon, middle, place, type Box, type Line, type Vec } from "@/lib/planos/dibujo/geometria";
import { isBlank } from "@/lib/planos/dibujo/guardar";
import { OPENING_KINDS, roomById, type DrawnRoom, type PlanDrawing } from "@/lib/planos/dibujo/modelo";
import { backingsOf, edgeById, edgesOf, outlineOf, type Edge } from "@/lib/planos/dibujo/paredes";
import { spotOf } from "@/lib/planos/dibujo/puntos";
import { cn } from "@/lib/utils";
import { ZOOM_STEP } from "../gesto-rueda";
import type { LoadedUnderlay } from "./calcar/usar-fondo";
import { FloorsLayer, type LabelObstacle, LabelsLayer, OpeningsLayer, PointsLayer, SYMBOL_M, symbolScale, WallsLayer } from "./capas";
import { FIRST_ROOM_HINT, type EditorAction, type EditorState, type Fixture, type Piece, type Selection } from "./estado";
import { watchGestures } from "./gestos";
import { dragTarget, grabs, pickTarget, roomAround, selectionBox, vertexUnder, type DragResult, type Scene, type Target } from "./tocar";
import { useCanvasView } from "./usar-vista";
import { edgePull, isInView, reachesRuler, scaleBar, toScreen, toWorld, underControls, type Size, type View } from "./vista";

/** Esquina que se quita y pilar que se saca de primeras, en metros: luego se ponen a su medida. */
const NOTCH_M = 0.8;
const PILLAR_M = 0.3;
/** Lo que acercan los botones y las teclas + y −. */
const KEY_ZOOM = ZOOM_STEP * ZOOM_STEP;
/** Lo que va por encima del dedo lo que se trae de la fila, en píxeles: así no lo tapa. */
const LIFT_PX = 40;
const EDGES = { top: 0, right: 0, bottom: 0, left: 0 };

const metres = (value: number): string => `${formatNumber(value, 2)} m`;

/** Dónde tiene que ir una puerta o un mecanismo que no se ha podido poner. */
function missed(fixture: Fixture): string {
  if (fixture.type === "point") return findLibraryBlock(fixture.block)?.mount === "pared" ? "Ahí no hay ninguna pared cerca." : "Va en el techo de una estancia.";
  if (fixture.kind === "open") return "Va en el tabique entre dos estancias.";
  return OPENING_KINDS[fixture.kind].outside ? "Ahí no cabe: va en una pared que dé fuera." : "Ahí no cabe: va en una pared con sitio.";
}

/** Algo que se está arrastrando. Se calcula siempre desde cómo estaba todo al cogerlo. */
interface Drag {
  scene: Scene;
  target: Target;
  from: Vec;
  /** Dónde va el dedo o el ratón. */
  at: Vec;
  touch: boolean;
  /** Se está poniendo ahora: viene de una fila de botones o se dibuja. */
  fresh: boolean;
  /** Lo que no se puede perder de vista si el papel se corre al llegar al borde. Sin nada más dibujado, no se corre. */
  anchor: Box | null;
  /** Está sobre el lienzo: lo que viene de la fila sale de fuera. */
  over: boolean;
  /** Cómo queda ahora mismo. */
  result: DragResult | null;
}

export interface CanvasHandle {
  /** Trae una pieza de la fila: por dónde va el dedo o el ratón, en la ventana. Dice si ya se ve en su sitio del plano. */
  carry: (piece: Piece, pointer: Vec, touch: boolean) => boolean;
  /** La suelta; `keep`: se queda donde está. Devuelve la estancia puesta, si era una. */
  letGo: (keep: boolean) => string | null;
}

export interface CanvasProps {
  ref?: Ref<CanvasHandle>;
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
  /** Al cambiar, esa caja tiene que verse (o el plano entero, si es `null`). */
  focus: { box: Box | null; nonce: number };
  /** Imagen que se calca, si la hay. */
  underlay: LoadedUnderlay | null;
  underlayShown: boolean;
  onUnderlayShown: (shown: boolean) => void;
  /** Que lo que se traza se pegue a las paredes de la imagen. */
  magnetic: boolean;
  /** Aviso que se enseña un momento, abajo. */
  note: ReactNode;
  /** El teclado del móvil está fuera y queda poco sitio: solo se enseña el plano. */
  typing: boolean;
}

export function Canvas({ ref, state, dispatch, draft, onDraft, onMeasure, measuring, say, focus, underlay, underlayShown, onUnderlayShown, magnetic, note, typing }: CanvasProps) {
  const [hover, setHover] = useState<Vec | null>(null);
  const held = useRef<Drag | null>(null);

  const { step, selection, tool } = state;
  const { present } = state.history;
  const drawing = draft?.drawing ?? present;
  const shownSelection = draft?.selection ?? selection;

  // --- Vista ---------------------------------------------------------------

  // En el resultado ya no hace falta la imagen de debajo.
  const placed = underlayShown && step !== "result" ? (drawing.underlay ?? null) : null;
  const image = underlay ? placed : null;
  const tracing = step === "rooms" ? placed : null;
  const below = tracing && underlay ? underlay.ink : null;
  // Mientras se calca se encuadra lo que hay dibujado en la imagen; después, el plano.
  const plan = useMemo(() => around(planBox(present), below), [present, below]);
  const chosen = useMemo(() => selectionBox(present, selection), [present, selection]);
  const peek = underlay !== null && drawing.underlay !== undefined && step !== "result";
  const controls = typing ? 0 : peek ? 4 : 3;
  const camera = useCanvasView({
    step,
    plan,
    chosen,
    closeUp: step === "points" && selection?.type === "room" && chosen ? { id: selection.id, box: chosen } : null,
    // Al calcar, la barra va y viene con cada estancia: se le deja siempre su sitio para que el plano no baile.
    bar: tool !== null || measuring !== null || below !== null,
    controls,
    focus,
  });
  const { size, view } = camera;
  const scale = symbolScale(view.k, step === "result" ? "look" : "touch");
  const symbolM = SYMBOL_M * scale;

  // La imagen que se calca llega un momento después que el dibujo.
  const loaded = below !== null;
  const onLoaded = useEffectEvent(() => camera.refit());
  useEffect(() => {
    if (loaded) onLoaded();
  }, [loaded]);

  // --- Gestos ----------------------------------------------------------------

  const scene: Scene = {
    drawing: present,
    view,
    step,
    selection,
    tool,
    magnet: magnetic && tracing && underlay ? underlay.magnet : null,
    whole: size !== null && plan !== null && !present.underlay && isInView(view, plan, size, EDGES),
  };

  /** Deja puesta una puerta o un mecanismo, sin elegirlo: así se puede seguir poniendo. */
  const settleFixture = (result: DragResult | null, fixture: Fixture, fresh: boolean) => {
    if (!result) return say(missed(fixture), "bad");
    dispatch({ type: "commit", drawing: result.drawing, ...(fresh ? { tool: null } : {}) });
    // Con la primera basta para saberlo; con las demás solo taparía el plano.
    if (fixture.type === "opening" && present.openings.length === 0) say("Toca encima para cambiar el ancho.");
  };

  /** Deja puesto lo que se ha dibujado o movido, a la vista, y avisa si pisa a otra. `before`: cómo estaba todo al empezar. */
  const settle = (before: Scene, result: DragResult, select: Selection, fresh: boolean) => {
    dispatch({ type: "commit", drawing: result.drawing, select, ...(fresh ? { tool: null } : {}) });
    const box = selectionBox(result.drawing, result.selection);
    // Si se veía todo lo dibujado, se sigue viendo todo aunque algo haya quedado más lejos.
    if (box) camera.reveal(box, before.whole ? planBox(result.drawing) : null);
    const room = result.selection?.type === "room" ? roomById(result.drawing, result.selection.id) : undefined;
    if (!room) return;
    const [under] = crowdedBy(room, result.drawing.rooms.filter((other) => other.id !== room.id));
    if (under) say(`«${room.name}» y «${under.name}» se pisan. Separa una de las dos.`, "bad");
    else if (isBlank(present)) say(FIRST_ROOM_HINT);
  };

  const begin = (base: Scene, target: Target, from: Vec, touch: boolean, fresh: boolean): Drag => {
    const rest = target.type === "room" ? { ...base.drawing, rooms: base.drawing.rooms.filter((room) => room.id !== target.id) } : base.drawing;
    const drag: Drag = { scene: base, target, from, at: from, touch, fresh, anchor: around(planBox(rest), below), over: true, result: null };
    held.current = drag;
    return drag;
  };

  /** Lleva lo que se arrastra a donde está el dedo. El papel puede haberse corrido desde que se cogió. */
  const follow = (drag: Drag) => {
    const next = drag.over ? dragTarget(drag.scene, drag.target, drag.from, toScreen(drag.scene.view, toWorld(camera.live(), drag.at)), drag.touch) : null;
    // Si ahí no puede ir, se queda en el último sitio bueno; lo que viene de la fila, en la mano.
    if (!next && drag.over && drag.target.type !== "put") return;
    drag.result = next;
    onDraft(next);
  };

  const drop = (keep: boolean): Selection => {
    const drag = held.current;
    held.current = null;
    onDraft(null);
    if (!drag?.over || !keep) return null;
    const { target, result, touch, fresh } = drag;
    if (target.type === "put") {
      settleFixture(result, target.fixture, fresh);
      return null;
    }
    if (!result) return null;
    if (result.small) {
      say("Arrastra en diagonal, de una esquina a la contraria.", "bad");
      return null;
    }
    // Con el dedo y sin nada elegido, al soltar tampoco se elige: así no sube el panel ni se mueve el plano.
    settle(drag.scene, result, touch && !fresh && !drag.scene.selection ? null : result.selection, fresh);
    return result.selection;
  };

  // Cerca del borde, el papel se corre solo mientras se arrastra.
  const onCreep = useEffectEvent((seconds: number) => {
    const drag = held.current;
    if (!drag?.anchor || !size) return;
    const pull = edgePull(drag.at, drag.from, size, drag.touch);
    if ((pull.x !== 0 || pull.y !== 0) && camera.creep(pull.x * seconds, pull.y * seconds, drag.anchor)) follow(drag);
  });
  const dragging = draft !== null;
  useEffect(() => {
    if (!dragging) return;
    let last = 0;
    let frame = requestAnimationFrame(function step(time) {
      if (last > 0) onCreep(Math.min(0.05, (time - last) / 1000));
      last = time;
      frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [dragging]);

  /** Coge una pieza de la fila. La estancia va ya dibujada, con su centro en el dedo. */
  const pickUp = (piece: Piece, at: Vec, touch: boolean): Drag => {
    camera.hold();
    const base = { ...scene, view: camera.live() };
    if (piece.type !== "room") return begin(base, { type: "put", fixture: piece }, at, touch, true);
    const added = roomAround(present, piece.kind, toWorld(base.view, at));
    return begin({ ...base, drawing: added.drawing }, { type: "room", id: added.room.id }, at, touch, true);
  };

  useImperativeHandle(ref, () => ({
    carry: (piece, pointer, touch) => {
      const box = camera.rootRef.current?.getBoundingClientRect();
      if (!size || !box) return false;
      const at = { x: pointer.x - box.left, y: pointer.y - box.top - (touch ? LIFT_PX : 0) };
      const drag = held.current ?? pickUp(piece, at, touch);
      drag.at = at;
      drag.over = at.x > 0 && at.y > 0 && at.x < size.width && at.y < size.height;
      follow(drag);
      return drag.result !== null;
    },
    letGo: (keep) => {
      const placed = drop(keep);
      camera.release();
      return placed?.id ?? null;
    },
  }));

  const tap = (target: Target, at: Vec, touch: boolean) => {
    const p = toWorld(view, at);
    if (target.type === "underlay") return;
    if (target.type === "draw") {
      // Un toque sin arrastrar la pone con su medida corriente alrededor del dedo; al calcar, sus lados se van a las paredes de la imagen.
      const added = roomAround(present, target.kind, p);
      const box = boxOf(added.room.vertices);
      const next = scene.magnet
        ? dragTarget(scene, target, toScreen(view, { x: box.minX, y: box.minY }), toScreen(view, { x: box.maxX, y: box.maxY }), touch)
        : dragTarget({ ...scene, drawing: added.drawing }, { type: "room", id: added.room.id }, at, at, touch);
      if (next) settle(scene, next, next.selection, true);
      return;
    }
    if (target.type === "chip") {
      if (selection?.type === "room") onMeasure({ roomId: selection.id, edgeId: target.edgeId });
      return;
    }
    if ((tool?.type === "opening" || tool?.type === "point") && target.type !== tool.type) return settleFixture(dragTarget(scene, { type: "put", fixture: tool }, at, at, touch), tool, false);
    const room = selection?.type === "room" ? roomById(present, selection.id) : undefined;
    if (tool?.type === "notch" && room) {
      const vertex = vertexUnder(room, view, at, 90) ?? (insidePolygon(room.vertices, p) ? vertexUnder(room, view, at, Infinity) : null);
      const next = vertex && notchCorner(present, room.id, vertex, NOTCH_M, NOTCH_M);
      if (next) {
        dispatch({ type: "commit", drawing: next, tool: null });
        say("Esquina quitada. Toca sus medidas.");
      } else say(vertex ? "La estancia es muy pequeña para quitarle esa esquina." : "Toca cerca de una esquina de la estancia.", "bad");
      return;
    }
    if (tool?.type === "pillar" && room) {
      const next = target.type === "wall" ? pillarAt(present, room, target.edgeId, p) : null;
      if (next) {
        dispatch({ type: "commit", drawing: next, tool: null });
        say("Pilar puesto. Toca sus medidas.");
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
      case "put":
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
      camera.hold();
      // Con otro dedo se está trayendo algo de la fila.
      if (held.current) return { type: "empty" };
      const chip = element?.closest<HTMLElement>("[data-chip]")?.dataset.chip;
      return chip ? { type: "chip", edgeId: chip } : pickTarget(scene, at, touch, symbolM);
    },
    grabs: (target: Target, touch: boolean) => target.type !== "chip" && grabs(scene, target, touch),
    onTap: tap,
    onDrag: (target: Target, from: Vec, at: Vec, touch: boolean) => {
      const drag = held.current ?? begin(scene, target, from, touch, target.type === "draw");
      drag.at = at;
      follow(drag);
    },
    onDrop: (_target: Target, keep: boolean) => void drop(keep),
    onPan: camera.pan,
    onZoom: camera.zoom,
    onEnd: camera.release,
    onHover: setHover,
  }));

  const { rootRef } = camera;
  useEffect(() => {
    const root = rootRef.current;
    return root ? watchGestures<Target>(root, () => handlers()) : undefined;
  }, [rootRef]);

  const onKey = useEffectEvent((event: KeyboardEvent) => {
    const target = event.target instanceof HTMLElement ? event.target : null;
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || target?.matches("input, select, textarea") || document.querySelector("[aria-modal='true']")) return;
    if (event.key === "+") camera.zoomBy(KEY_ZOOM);
    else if (event.key === "-") camera.zoomBy(1 / KEY_ZOOM);
    else if (event.key === "0") camera.showAll();
  });
  useEffect(() => {
    const listen = (event: KeyboardEvent) => onKey(event);
    document.addEventListener("keydown", listen);
    return () => document.removeEventListener("keydown", listen);
  }, []);

  // --- Lo que se enseña ------------------------------------------------------

  const hovered = hover && !draft ? pickTarget(scene, hover, false, symbolM) : null;
  // Lo que se pondría al pulsar, para verlo antes con el ratón.
  const ghost = hover && !draft && (tool?.type === "opening" || tool?.type === "point") && hovered?.type !== tool.type ? dragTarget(scene, { type: "put", fixture: tool }, hover, hover, false) : null;
  const chosenRoom = shownSelection?.type === "room" ? roomById(drawing, shownSelection.id) : undefined;
  const editing = step === "rooms" && chosenRoom !== undefined;
  const pickingShape = tool?.type === "notch" || tool?.type === "corners";
  // Mientras se ponen estancias y puertas, los mecanismos van muy claros.
  const faint = step === "rooms" || step === "openings";
  const symbols = useMemo(
    () =>
      drawing.points.flatMap((point) => {
        const spot = spotOf(drawing, point);
        const out = point.edge === undefined ? 0 : symbolM / 2;
        return spot ? [{ x: spot.position.x + spot.facing.x * out, y: spot.position.y + spot.facing.y * out }] : [];
      }),
    [drawing, symbolM],
  );
  const [ox, oy] = [-view.x * view.k, -view.y * view.k];
  const lid = dragging ? READOUT : measuring ? MEASURE_BAR : null;
  const chips = size && editing && !pickingShape && tool?.type !== "pillar" ? chipsOf(drawing, chosenRoom, view, size, controls, lid) : NO_CHIPS;
  // El nombre de la de al lado se aparta de la medida que le cae encima. Con este peso, si le tapa una sola cifra, no sale.
  const over = chips.map(({ x, y }): LabelObstacle => ({ at: { x: x - ox, y: y - oy }, half: { x: CHIP.width / 2, y: CHIP.height / 2 }, weight: 6 }));
  const grid = view.k >= 13 ? view.k : view.k * 5;
  const ruler = scaleBar(view.k);
  // En el móvil el plano se acerca más al borde: si llega hasta la barra de escala, manda el plano.
  const overRuler = size !== null && plan !== null && reachesRuler(view, plan, size);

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
                {ghost?.selection?.type === "opening" ? <OpeningsLayer drawing={ghost.drawing} only={ghost.selection.id} ghost /> : null}
              </g>
              <g transform={`translate(${ox} ${oy})`}>
                <LabelsLayer rooms={drawing.rooms} k={view.k} areas={faint} avoid={symbols} radius={(symbolM * view.k) / 2} faint={faint} over={over.length > 0 ? over : undefined} />
              </g>
              <g transform={`translate(${ox} ${oy}) scale(${view.k})`}>
                <PointsLayer drawing={drawing} scale={scale} selected={shownSelection?.type === "point" ? shownSelection.id : null} faint={faint} />
                {ghost?.selection?.type === "point" ? <PointsLayer drawing={ghost.drawing} scale={scale} only={ghost.selection.id} selected={ghost.selection.id} /> : null}
                {draft?.guides.map((guide, index) => <Guide key={index} line={guide} />)}
              </g>
              {editing && !draft ? <Handles room={chosenRoom} view={view} measuring={measuring} corners={pickingShape} vertex={tool?.type === "corners" ? tool.vertex : null} /> : null}
            </svg>
            {chosenRoom ? chips.map((chip) => <Chip key={chip.edgeId} {...chip} active={measuring === chip.edgeId} live={draft !== null} onOpen={() => onMeasure({ roomId: chosenRoom.id, edgeId: chip.edgeId })} />) : null}
          </>
        ) : null}
      </div>

      {draft ? <Readout drawing={drawing} draft={draft} /> : null}

      <div className={cn("pointer-events-none absolute inset-x-2.5 bottom-2.5 flex items-end gap-2.5", typing && "hidden")}>
        <div aria-hidden className={cn("ml-0.5 shrink-0 font-mono text-[0.6875rem] leading-none text-muted-foreground", note && "max-lg:hidden", overRuler && "max-lg:invisible")}>
          {ruler.metres < 1 ? `${Math.round(ruler.metres * 100)} cm` : `${ruler.metres} m`}
          <div className="mt-1 h-1.5 border-x-[1.5px] border-b-[1.5px] border-foreground/70" style={{ width: ruler.pixels }} />
        </div>
        <div className="flex min-w-0 flex-1 lg:justify-center">{note}</div>
        <div className={cn("pointer-events-auto flex shrink-0 flex-col-reverse overflow-hidden rounded-control border-[1.5px] border-foreground bg-card", dragging && "max-lg:invisible")}>
          {peek ? (
            <CanvasButton label={underlayShown ? "Ocultar el plano calcado" : "Ver el plano calcado"} onClick={() => onUnderlayShown(!underlayShown)}>
              {underlayShown ? <Eye aria-hidden /> : <EyeOff aria-hidden />}
            </CanvasButton>
          ) : null}
          <CanvasButton label="Ver el plano entero" onClick={camera.showAll}>
            <Maximize aria-hidden />
          </CanvasButton>
          <CanvasButton label="Alejar" onClick={() => camera.zoomBy(1 / KEY_ZOOM)}>
            <Minus aria-hidden />
          </CanvasButton>
          <CanvasButton label="Acercar" onClick={() => camera.zoomBy(KEY_ZOOM)}>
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

/** Una caja que abarca las dos, si las hay. */
const around = (a: Box | null, b: Box | null): Box | null => (a && b ? { minX: Math.min(a.minX, b.minX), minY: Math.min(a.minY, b.minY), maxX: Math.max(a.maxX, b.maxX), maxY: Math.max(a.maxY, b.maxY) } : (a ?? b));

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
    <button type="button" aria-label={label} title={label} onClick={onClick} className="inline-flex size-11 items-center justify-center border-border text-foreground transition-colors not-last:border-t hover:bg-muted active:bg-border [&_svg]:size-5">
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
/** Lo que hay arriba en el centro, encima del plano, con su margen: la medida en vivo o el campo para escribirla. */
const READOUT = { width: 232, height: 48 };
const MEASURE_BAR = { width: 320, height: 72 };
const NO_CHIPS: ChipSpot[] = [];

/** Dónde va la medida de cada pared: por dentro si la estancia es amplia y, si no, por fuera. En un rectángulo basta con dos. */
function chipsOf(drawing: PlanDrawing, room: DrawnRoom, view: View, size: Size, controls: number, lid: Size | null): ChipSpot[] {
  const [x, y] = [CHIP.width / 2, CHIP.height / 2];
  const underLid = (p: Vec): boolean => lid !== null && p.y - y < lid.height && Math.abs(p.x - size.width / 2) < lid.width / 2 + x;
  const inView = (p: Vec): boolean =>
    p.x > x + 2 && p.x < size.width - x - 2 && p.y > y + 2 && p.y < size.height - y - 2 && !underControls({ x: p.x + x, y: p.y + y }, size, controls) && !underLid(p);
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

function cursorOf({ tool, step, selection }: EditorState, hovered: Target | null, drawing: PlanDrawing, dragging: boolean): string {
  if (dragging) return "grabbing";
  if (hovered?.type === "draw") return "crosshair";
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
