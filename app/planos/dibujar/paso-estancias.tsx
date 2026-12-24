"use client";

// Paso 1: las estancias. Se añaden de un toque o llevándolas al plano, se les da
// su medida y se arrastran a su sitio; los muros salen solos.

import { useState } from "react";
import { ChevronDown, Copy, FlipHorizontal2, ImageUp, MoveHorizontal, MoveVertical, RotateCw, Spline, Square, SquareDashedMousePointer, Trash2, X } from "lucide-react";
import { formatNumber } from "@/lib/formato";
import { duplicateRoom, isRectangle, mirrorRoom, removeRoom, renameRoom, roomArea, roomSize, rotateRoom, setEdgeLength, setRoomKind, squareRoom } from "@/lib/planos/dibujo/estancias";
import { perimeterOf } from "@/lib/planos/dibujo/geometria";
import { INNER_WALL_OPTIONS, MAX_ROOMS, MAX_SIDE_M, OUTER_WALL_OPTIONS, ROOM_KIND_ORDER, ROOM_KINDS, roomById, type DrawnRoom, type DrawnRoomKind, type PlanDrawing } from "@/lib/planos/dibujo/modelo";
import { edgesOf } from "@/lib/planos/dibujo/paredes";
import { cn } from "@/lib/utils";
import { UnderlayPanel, type UnderlayControls } from "./calcar/panel-fondo";
import type { StepProps } from "./editor";
import { useCarry } from "./llevar";
import { ActionButton, Choice, IconButton, MeasureInput, Palette, PaletteButton, PanelHeading, QuickPick, ROOM_ICONS, TextInput } from "./piezas";
import { usefulArea } from "./resumen";
import { FIRST_KIND } from "./tocar";

/** Pone una pared a su medida; si no se puede, dice por qué. */
export function putEdgeLength(drawing: PlanDrawing, roomId: string, edgeId: string, wanted: number): { drawing: PlanDrawing } | { problem: string } {
  if (wanted > MAX_SIDE_M) return { problem: `Como mucho, ${MAX_SIDE_M} m.` };
  const next = setEdgeLength(drawing, roomId, edgeId, wanted);
  return next ? { drawing: next } : { problem: "Con esa medida la estancia no cierra bien." };
}

interface PaletteProps {
  /** Pone una con su medida corriente. */
  onAdd: (kind: DrawnRoomKind) => void;
  /** Se dibujan arrastrando: elegir una estancia de la fila la deja en la mano. */
  tracing: boolean;
  onTracing: (tracing: boolean) => void;
  /** La que se acaba de poner, lista para escribir su medida. */
  onFresh: (id: string) => void;
}

export function RoomsStep(props: StepProps & PaletteProps & { fresh: string | null; underlay: UnderlayControls }) {
  const { drawing, state, dispatch, fresh, underlay } = props;
  const room = state.selection?.type === "room" ? roomById(drawing, state.selection.id) : undefined;
  // Mientras se arrastra la primera, el panel no cambia: si encogiera, el lienzo se movería debajo del dedo.
  const started = state.history.present.rooms.length > 0;
  return (
    <div className="flex flex-col gap-4">
      <RoomPalette {...props} />
      {room ? (
        <RoomPanel key={room.id} {...props} room={room} fresh={room.id === fresh} />
      ) : (
        <>
          {started ? <RoomsSummary {...props} onUnderlay={underlay.onChoose} /> : drawing.underlay ? <TraceHint /> : <BlankHint onUnderlay={underlay.onChoose} />}
          <UnderlayPanel state={state} dispatch={dispatch} controls={underlay} />
        </>
      )}
    </div>
  );
}

function RoomPalette({ state, dispatch, say, canvas, onAdd, tracing, onTracing, onFresh }: StepProps & PaletteProps) {
  const { rooms } = state.history.present;
  const ready = (): boolean => {
    if (rooms.length < MAX_ROOMS) return true;
    say(`Hasta ${MAX_ROOMS} estancias por plano.`, "bad");
    return false;
  };
  const { root, gripOf, tag } = useCarry({ canvas, ready, onPut: onFresh });
  return (
    <Palette ref={root} label="Añadir una estancia">
      <PaletteButton
        mode
        label="Trazar"
        title="Dibujar la estancia arrastrando sobre el plano"
        icon={<SquareDashedMousePointer aria-hidden />}
        pressed={tracing}
        onClick={() => {
          onTracing(!tracing);
          // Se empieza ya con una en la mano; si era otra, se elige en la fila.
          if (!tracing) dispatch({ type: "tool", tool: { type: "room", kind: rooms.length === 0 ? FIRST_KIND : "bedroom" } });
          else if (state.tool?.type === "room") dispatch({ type: "tool", tool: null });
        }}
      />
      {ROOM_KIND_ORDER.map((kind) => {
        const Icon = ROOM_ICONS[kind];
        const load = { piece: { type: "room", kind } as const, label: ROOM_KINDS[kind].name, icon: <Icon aria-hidden /> };
        const inHand = state.tool?.type === "room" && state.tool.kind === kind;
        return (
          <PaletteButton
            key={kind}
            label={load.label}
            icon={load.icon}
            pressed={tracing ? inHand : undefined}
            grip={gripOf(load)}
            onClick={() => {
              if (!ready()) return;
              if (tracing) dispatch({ type: "tool", tool: inHand ? null : load.piece });
              else onAdd(kind);
            }}
          />
        );
      })}
      {tag}
    </Palette>
  );
}

function BlankHint({ onUnderlay }: { onUnderlay: () => void }) {
  return (
    <div className="flex flex-col gap-3 text-sm leading-relaxed text-muted-foreground">
      <p>
        Empieza por la más grande: tócala o arrástrala al plano, ponle su medida por dentro y ve pegando las demás. <strong className="font-semibold text-foreground">Los muros salen solos.</strong>
      </p>
      <button type="button" onClick={onUnderlay} className="inline-flex min-h-12 items-center justify-center gap-2 self-start rounded-control border-[1.5px] border-foreground bg-card px-3.5 text-sm font-semibold text-foreground hover:bg-muted">
        <ImageUp aria-hidden className="size-4.5" />
        Calcar una foto o un escaneo
      </button>
    </div>
  );
}

const TraceHint = () => (
  <p className="text-sm leading-relaxed text-muted-foreground">
    Elige arriba qué estancia es y arrastra sobre el plano de una esquina a la contraria, <strong className="font-semibold text-foreground">por dentro de las paredes</strong>. <span className="pointer-fine:hidden">Con dos dedos lo acercas y lo mueves.</span>
    <span className="hidden pointer-fine:inline">Con la rueda del ratón lo acercas.</span>
  </p>
);

const roomKindOptions = ROOM_KIND_ORDER.map((kind) => ({ value: kind, label: ROOM_KINDS[kind].name }));

function RoomPanel({ room, fresh, state, dispatch, say, show }: StepProps & { room: DrawnRoom; fresh: boolean }) {
  const drawing = state.history.present;
  const edges = edgesOf(room);
  const rectangle = isRectangle(room);
  // En un rectángulo, la pared que va más a lo ancho de la pantalla da el ancho.
  const [wide, tall] = Math.abs(edges[0].u.x) >= Math.abs(edges[0].u.y) ? [edges[0], edges[1]] : [edges[1], edges[0]];
  const { width, height } = roomSize(room);
  const put = (edgeId: string) => (wanted: number) => {
    const result = putEdgeLength(drawing, room.id, edgeId, wanted);
    if ("problem" in result) return result.problem;
    dispatch({ type: "commit", drawing: result.drawing });
    show({ type: "room", id: room.id }, result.drawing);
    return null;
  };
  const change = (next: PlanDrawing | null, problem: string) => {
    if (next) dispatch({ type: "commit", drawing: next });
    else say(problem, "bad");
  };
  const toggle = (type: "notch" | "pillar" | "corners") => dispatch({ type: "tool", tool: state.tool?.type === type ? null : type === "corners" ? { type, vertex: null } : { type } });

  return (
    <section aria-label={room.name} className="flex flex-col gap-3">
      <PanelHeading
        aside={
          <span className="flex items-center gap-1">
            <span className="font-mono text-sm font-semibold text-foreground">{formatNumber(roomArea(room), 2)} m²</span>
            <IconButton label="Cerrar la ficha de la estancia" className="-my-1.5 -mr-2.5" onClick={() => dispatch({ type: "select", selection: null })}>
              <X aria-hidden />
            </IconButton>
          </span>
        }
      >
        {room.name || ROOM_KINDS[room.kind].name}
      </PanelHeading>

      {rectangle ? (
        <div data-measures className="grid grid-cols-2 gap-3">
          <MeasureInput label="Ancho" value={wide.length} onCommit={put(wide.id)} autoFocus={fresh && window.matchMedia("(pointer: fine)").matches} />
          <MeasureInput label="Largo" value={tall.length} onCommit={put(tall.id)} />
        </div>
      ) : (
        <p className="text-sm leading-snug text-muted-foreground">
          <span className="font-mono text-foreground">
            <MoveHorizontal aria-hidden className="mr-1 inline size-4" />
            {formatNumber(width, 2)} m <MoveVertical aria-hidden className="mr-0.5 ml-1.5 inline size-4" />
            {formatNumber(height, 2)} m
          </span>{" "}
          de punta a punta, {formatNumber(perimeterOf(room.vertices), 2)} m de perímetro. Toca cada medida en el plano para cambiarla.
        </p>
      )}

      <div className="grid grid-cols-2 gap-3">
        <TextInput label="Nombre" value={room.name} maxLength={60} placeholder={ROOM_KINDS[room.kind].name} onChange={(name) => dispatch({ type: "commit", drawing: renameRoom(drawing, room.id, name), mark: `nombre-${room.id}` })} onDone={() => dispatch({ type: "settle" })} />
        <Choice label="Qué es" value={room.kind} options={roomKindOptions} onChange={(kind) => dispatch({ type: "commit", drawing: setRoomKind(drawing, room.id, kind as DrawnRoomKind) })} />
      </div>

      <div className="grid grid-cols-4 gap-2 sideways:grid-cols-3">
        <ActionButton label="Girar" icon={<RotateCw aria-hidden />} onClick={() => change(rotateRoom(drawing, room.id), "")} />
        <ActionButton label="Espejo" icon={<FlipHorizontal2 aria-hidden />} onClick={() => change(mirrorRoom(drawing, room.id), "")} />
        <ActionButton
          label="Duplicar"
          icon={<Copy aria-hidden />}
          onClick={() => {
            const copy = duplicateRoom(drawing, room.id);
            if (!copy) return say(`Hasta ${MAX_ROOMS} estancias por plano.`, "bad");
            const selection = { type: "room" as const, id: copy.room.id };
            dispatch({ type: "commit", drawing: copy.drawing, select: selection });
            show(selection, copy.drawing);
          }}
        />
        <ActionButton label="Borrar" tone="bad" icon={<Trash2 aria-hidden />} onClick={() => dispatch({ type: "commit", drawing: removeRoom(drawing, room.id), select: null })} />
        <ActionButton label="Quitar esquina" icon={<CornerIcon />} pressed={state.tool?.type === "notch"} onClick={() => toggle("notch")} />
        <ActionButton label="Pilar" icon={<PillarIcon />} pressed={state.tool?.type === "pillar"} onClick={() => toggle("pillar")} />
        <ActionButton label="Mover esquinas" icon={<Spline aria-hidden />} pressed={state.tool?.type === "corners"} onClick={() => toggle("corners")} />
        <ActionButton label="Rectángulo" icon={<Square aria-hidden />} disabled={rectangle} onClick={() => change(squareRoom(drawing, room.id), "No cabe como rectángulo.")} />
      </div>
    </section>
  );
}

const CornerIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" aria-hidden focusable="false">
    <path d="M4 4H12V12H20V20H4Z" />
    <path d="M15 4H20V9" strokeWidth={1.5} strokeDasharray="2 2.2" />
  </svg>
);
const PillarIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" aria-hidden focusable="false">
    <path d="M4 4H9V10H15V4H20V20H4Z" />
  </svg>
);

function RoomsSummary({ drawing, state, dispatch, show, onUnderlay }: StepProps & { onUnderlay: () => void }) {
  const [open, setOpen] = useState(false);
  const count = drawing.rooms.length;
  return (
    <section aria-label="Estancias dibujadas" className="flex flex-col gap-2">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="-mx-2 flex min-h-11 items-center justify-between gap-3 rounded-control px-2 text-left hover:bg-muted lg:pointer-events-none">
        <span className="text-sm text-foreground">
          <strong className="font-semibold">{count === 1 ? "1 estancia" : `${count} estancias`}</strong>, <span className="font-mono">{formatNumber(usefulArea(drawing), 2)} m²</span> útiles
        </span>
        <span className="inline-flex items-center gap-1 text-sm font-medium text-muted-foreground lg:hidden">
          {open ? "Ocultar" : "Ver"}
          <ChevronDown aria-hidden className={cn("size-4 transition-transform", open && "rotate-180")} />
        </span>
      </button>
      <div className={cn("flex flex-col gap-4", !open && "max-lg:hidden")}>
        <ul className="flex flex-col divide-y divide-border rounded-card border border-border bg-card">
          {drawing.rooms.map((room) => {
            const Icon = ROOM_ICONS[room.kind];
            const { width, height } = roomSize(room);
            return (
              <li key={room.id}>
                <button
                  type="button"
                  onClick={() => {
                    dispatch({ type: "select", selection: { type: "room", id: room.id } });
                    show({ type: "room", id: room.id });
                  }}
                  className="flex min-h-12 w-full items-center gap-3 px-3 py-1.5 text-left transition-colors hover:bg-muted"
                >
                  <Icon aria-hidden className="size-4.5 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">{room.name || ROOM_KINDS[room.kind].name}</span>
                  <span className="shrink-0 font-mono text-xs text-muted-foreground">
                    {formatNumber(width, 2)} × {formatNumber(height, 2)}
                  </span>
                  <span className="w-16 shrink-0 text-right font-mono text-xs font-semibold text-foreground">{formatNumber(roomArea(room), 1)} m²</span>
                </button>
              </li>
            );
          })}
        </ul>
        <WallSettings drawing={state.history.present} onChange={(next) => dispatch({ type: "commit", drawing: next })} />
        {drawing.underlay ? null : (
          <button type="button" onClick={onUnderlay} className="inline-flex min-h-11 items-center gap-2 self-start rounded-control px-2 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground">
            <ImageUp aria-hidden className="size-4.5" />
            Calcar una foto o un escaneo
          </button>
        )}
      </div>
    </section>
  );
}

const centimetres = (value: number) => ({ value, label: `${formatNumber(value * 100, 0)} cm` });

function WallSettings({ drawing, onChange }: { drawing: PlanDrawing; onChange: (drawing: PlanDrawing) => void }) {
  return (
    <details className="group rounded-card border border-border bg-card">
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-3 text-sm font-medium text-foreground [&::-webkit-details-marker]:hidden">
        Muros y techo
        <ChevronDown aria-hidden className="size-4 text-muted-foreground transition-transform group-open:rotate-180" />
      </summary>
      <div className="flex flex-col gap-4 border-t border-border p-3">
        <div className="flex flex-col gap-1.5">
          <p className="text-sm font-medium text-foreground">Muros de fuera</p>
          <QuickPick label="Grosor de los muros de fuera" options={OUTER_WALL_OPTIONS.map(centimetres)} value={drawing.walls.outer} onPick={(outer) => onChange({ ...drawing, walls: { ...drawing.walls, outer } })} />
        </div>
        <div className="flex flex-col gap-1.5">
          <p className="text-sm font-medium text-foreground">Tabiques</p>
          <QuickPick label="Grosor de los tabiques" options={INNER_WALL_OPTIONS.map(centimetres)} value={drawing.walls.inner} onPick={(inner) => onChange({ ...drawing, walls: { ...drawing.walls, inner } })} />
          <p className="text-xs leading-snug text-muted-foreground">Es la distancia a la que se pegan las estancias al arrastrarlas. Las que ya están puestas no se mueven.</p>
        </div>
        <MeasureInput
          label="Altura del techo"
          value={drawing.ceilingM}
          className="max-w-40"
          onCommit={(ceilingM) => {
            if (ceilingM < 2 || ceilingM > 6) return "Entre 2 y 6 m.";
            onChange({ ...drawing, ceilingM });
            return null;
          }}
        />
      </div>
    </details>
  );
}
