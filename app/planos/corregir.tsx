"use client";

// Corregir a mano lo que se ha leído del plano: el tipo, el sitio y el
// circuito de cada punto, puntos que faltan o sobran y el nombre y el tipo de
// cada estancia. Aquí solo se apuntan los cambios; el cálculo los aplica
// (/lib/planos/correcciones.ts) y lo vuelve a medir todo.

import { useId, useState } from "react";
import { ChevronDown, Move, RotateCcw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { PlanPoint } from "@/lib/planos/analizar";
import { CIRCUIT_BY_KIND, POINT_KIND_NAMES, type PointKind, type RoomType } from "@/lib/planos/clasificar";
import { addedPointId, roomEditKey, type AddedPoint, type FloorEdits, type PointEdit, type RoomEdit } from "@/lib/planos/correcciones";
import type { Point2 } from "@/lib/planos/dxf";
import type { Room } from "@/lib/planos/estancias";
import { ADDITIONAL_DWELLING_CIRCUITS, DWELLING_CIRCUITS, type DwellingCircuitCode } from "@/lib/normativa/rebt";
import { cn } from "@/lib/utils";

/** Orden de los tipos en los desplegables: primero los más corrientes. */
export const EDITABLE_KINDS: PointKind[] = [
  "light",
  "switch",
  "socket",
  "wetSocket",
  "cooker",
  "washer",
  "heating",
  "airConditioning",
  "dryer",
  "automation",
  "panel",
  "telecom",
  "ev",
  "ignored",
];

export const ROOM_TYPE_NAMES: Record<RoomType, string> = {
  living: "Salón o comedor",
  bedroom: "Dormitorio",
  kitchen: "Cocina",
  bathroom: "Baño o aseo",
  hall: "Pasillo o vestíbulo",
  other: "Otra (terraza, trastero, despacho…)",
};

/**
 * Circuitos a los que tiene sentido mandar cada tipo de punto: el suyo y su
 * adicional (ITC-BT-25, 2.3.2). Una base de enchufe puede ir al C5 si está
 * junto a la encimera aunque la estancia no sea la cocina.
 */
const CIRCUIT_CHOICES: Partial<Record<PointKind, string[]>> = {
  light: ["C1", "C6"],
  switch: ["C1", "C6"],
  socket: ["C2", "C7", "C5", "C12"],
  wetSocket: ["C5", "C12", "C2", "C7"],
};

/** Nombre de un circuito para el desplegable: «C6 · Iluminación (adicional)». */
function circuitLabel(code: string): string {
  if (code in DWELLING_CIRCUITS) return `${code} · ${DWELLING_CIRCUITS[code as DwellingCircuitCode].name}`;
  const base = ADDITIONAL_DWELLING_CIRCUITS[code as keyof typeof ADDITIONAL_DWELLING_CIRCUITS];
  return base ? `${code} · ${DWELLING_CIRCUITS[base].name} (adicional)` : code;
}

/** Lo que se puede pedir sobre un punto. */
export type PointChange = PointEdit | "reset";

/** Órdenes para corregir la medición de una planta. */
export interface PlanEditor {
  edits: FloorEdits;
  editPoint: (point: PlanPoint, change: PointChange) => void;
  addPoint: (kind: PointKind, position: Point2) => void;
  editRoom: (room: Room, change: Omit<RoomEdit, "at"> | "reset") => void;
}

/** Cambia las correcciones de una planta (función pura: devuelve unas nuevas). */
export function changePoint(edits: FloorEdits, point: PlanPoint, change: PointChange): FloorEdits {
  const added = addedPointId(point.editKey);
  if (added !== null) {
    const list = edits.added ?? [];
    if (change === "reset" || change.removed) return { ...edits, added: list.filter((item) => item.id !== added) };
    return {
      ...edits,
      added: list.map((item): AddedPoint => (item.id === added ? { ...item, ...(change.kind ? { kind: change.kind } : {}), ...(change.position ? { position: change.position } : {}), ...(change.circuit !== undefined ? { circuit: change.circuit } : {}) } : item)),
    };
  }
  const points = { ...edits.points };
  if (change === "reset") delete points[point.editKey];
  else points[point.editKey] = { ...points[point.editKey], ...change };
  return { ...edits, points };
}

export function addPoint(edits: FloorEdits, kind: PointKind, position: Point2): FloorEdits {
  const list = edits.added ?? [];
  const id = list.reduce((max, item) => Math.max(max, item.id), 0) + 1;
  return { ...edits, added: [...list, { id, kind, position }] };
}

export function changeRoom(edits: FloorEdits, room: Room, change: Omit<RoomEdit, "at"> | "reset"): FloorEdits {
  const key = roomEditKey(room.center);
  const rooms = { ...edits.rooms };
  if (change === "reset") delete rooms[key];
  else rooms[key] = { ...rooms[key], ...change, at: room.center };
  return { ...edits, rooms };
}

/** Desplegable pequeño, para las fichas. */
function SmallSelect<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: ReadonlyArray<{ value: T; label: string }>; onChange: (value: T) => void }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm text-muted-foreground">
        {label}
      </label>
      <div className="relative">
        <select
          id={id}
          value={value}
          onChange={(event) => onChange(event.target.value as T)}
          className="h-11 w-full appearance-none truncate rounded-control border-[1.5px] border-input bg-card pr-9 pl-3 text-[0.9375rem] font-medium text-foreground focus:border-primary focus:ring-3 focus:ring-primary/25 focus:outline-none"
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <ChevronDown aria-hidden className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground" />
      </div>
    </div>
  );
}

/** Corrección del punto elegido, dentro de su ficha. */
export function PointEditor({ point, editor, onMove }: { point: PlanPoint; editor: PlanEditor; onMove: () => void }) {
  const added = addedPointId(point.editKey) !== null;
  const edit = added ? editor.edits.added?.find((item) => item.id === addedPointId(point.editKey)) : editor.edits.points?.[point.editKey];
  const automatic = CIRCUIT_BY_KIND[point.kind === "socket" && point.wet ? "wetSocket" : point.kind];
  const choices = CIRCUIT_CHOICES[point.kind];
  const forced = edit?.circuit ?? null;
  return (
    <div className="mt-3 border-t border-border pt-3" data-editor="punto">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h4 className="text-sm font-semibold text-foreground">Corregir a mano</h4>
        {point.edited ? <span className="rounded-full bg-primary-soft px-2 py-0.5 text-xs font-medium text-primary-text">{added ? "Añadido a mano" : "Corregido"}</span> : null}
      </div>
      <div className="grid gap-2.5">
        <SmallSelect
          label="Qué es"
          value={point.kind}
          options={EDITABLE_KINDS.map((kind) => ({ value: kind, label: POINT_KIND_NAMES[kind] }))}
          onChange={(kind) => editor.editPoint(point, { kind, circuit: null })}
        />
        {choices && automatic ? (
          <SmallSelect
            label="Circuito"
            value={forced ?? "auto"}
            options={[{ value: "auto", label: `Automático (${automatic})` }, ...choices.map((code) => ({ value: code, label: circuitLabel(code) }))]}
            onChange={(value) => editor.editPoint(point, { circuit: value === "auto" ? null : value })}
          />
        ) : null}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="outline" size="compact" onClick={onMove}>
          <Move aria-hidden />
          Mover
        </Button>
        <Button variant="outline" size="compact" onClick={() => editor.editPoint(point, { removed: true })}>
          <Trash2 aria-hidden />
          Quitar
        </Button>
        {point.edited === "changed" ? (
          <Button variant="ghost" size="compact" onClick={() => editor.editPoint(point, "reset")}>
            <RotateCcw aria-hidden />
            Como en el plano
          </Button>
        ) : null}
      </div>
    </div>
  );
}

/** Campo de texto que solo avisa al salir de él (o con Intro): así no se recalcula a cada letra. */
function NameField({ value, label, onCommit }: { value: string; label: string; onCommit: (value: string) => void }) {
  const [draft, setDraft] = useState(value);
  // Si el nombre cambia desde fuera (deshacer), el campo lo sigue.
  const [shown, setShown] = useState(value);
  if (shown !== value) {
    setShown(value);
    setDraft(value);
  }
  const commit = () => {
    if (draft.trim() !== value) onCommit(draft.trim());
  };
  return (
    <input
      type="text"
      aria-label={label}
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") commit();
      }}
      className="h-11 w-full min-w-0 rounded-control border-[1.5px] border-input bg-card px-3 text-[0.9375rem] font-medium text-foreground focus:border-primary focus:ring-3 focus:ring-primary/25 focus:outline-none"
    />
  );
}

/** Lista para corregir el nombre y el tipo de cada estancia. */
export function RoomsEditor({ rooms, editor }: { rooms: Room[]; editor: PlanEditor }) {
  return (
    <details className="mt-5 border-t border-border pt-4" data-editor="estancias">
      <summary className="cursor-pointer text-[0.9375rem] font-medium text-foreground">Corregir estancias</summary>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
        El tipo cuenta para la medición: las bases de enchufe de una cocina o un baño van al C5 (ITC-BT-25). Cambia el nombre si el plano no lo traía o se ha leído mal.
      </p>
      <ul className="mt-3 grid gap-3">
        {rooms.map((room) => {
          const edited = Boolean(editor.edits.rooms?.[roomEditKey(room.center)]);
          return (
            <li key={room.id} className={cn("grid gap-2 rounded-control border border-border p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-center", edited && "border-primary/40 bg-primary-soft/40")}>
              <NameField value={room.name} label={`Nombre de la estancia ${room.id}`} onCommit={(name) => editor.editRoom(room, { name })} />
              <div className="relative">
                <select
                  aria-label={`Tipo de ${room.name || `la estancia ${room.id}`}`}
                  value={room.type}
                  onChange={(event) => editor.editRoom(room, { type: event.target.value as RoomType })}
                  className="h-11 w-full appearance-none truncate rounded-control border-[1.5px] border-input bg-card pr-9 pl-3 text-[0.9375rem] font-medium text-foreground focus:border-primary focus:ring-3 focus:ring-primary/25 focus:outline-none"
                >
                  {(Object.keys(ROOM_TYPE_NAMES) as RoomType[]).map((type) => (
                    <option key={type} value={type}>
                      {ROOM_TYPE_NAMES[type]}
                    </option>
                  ))}
                </select>
                <ChevronDown aria-hidden className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground" />
              </div>
              {edited ? (
                <Button variant="ghost" size="compact" onClick={() => editor.editRoom(room, "reset")}>
                  <RotateCcw aria-hidden />
                  Como en el plano
                </Button>
              ) : (
                <span aria-hidden className="max-sm:hidden" />
              )}
            </li>
          );
        })}
      </ul>
    </details>
  );
}
