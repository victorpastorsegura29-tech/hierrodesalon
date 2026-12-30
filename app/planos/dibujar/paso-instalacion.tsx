"use client";

// Paso 3: los mecanismos. La herramienta pone los que pide la ITC-BT-25 y se
// retocan; cada estancia dice qué tiene y qué le falta.

import { useMemo, useState } from "react";
import { Check, ChevronDown, LocateFixed, RefreshCw, Trash2, TriangleAlert, WandSparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatNumber } from "@/lib/formato";
import { findLibraryBlock, LIBRARY_BLOCKS } from "@/lib/planos/bloques";
import { roomMeasuresLength } from "@/lib/normativa/itc-bt-25";
import { DWELLING_CIRCUITS, type DwellingCircuitCode } from "@/lib/normativa/rebt";
import { clearAuto, placeMissing, replaceAuto, type Extra } from "@/lib/planos/dibujo/colocar";
import { allNeeds, entranceNeeds, lackingOf, missingPoints, roomNeeds, type Need, type NeedId, type RoomNeeds } from "@/lib/planos/dibujo/exigencias";
import { boxOf } from "@/lib/planos/dibujo/geometria";
import { MAX_POINTS, ROOM_KINDS, roomById, type DrawnPoint, type DrawnRoom } from "@/lib/planos/dibujo/modelo";
import { edgeById } from "@/lib/planos/dibujo/paredes";
import { changePoint, circuitOf, dropPoint, goesHigh, movePoint, removePoint, settleOn } from "@/lib/planos/dibujo/puntos";
import { cn } from "@/lib/utils";
import { pointStroke } from "./capas";
import type { StepProps } from "./editor";
import { useCarry } from "./llevar";
import { endNames } from "./paso-huecos";
import { ActionButton, BlankPlan, Choice, IconButton, MeasureInput, Palette, PaletteButton, PanelHeading, PointGlyph } from "./piezas";

// ---------------------------------------------------------------------------
// Qué se puede poner
// ---------------------------------------------------------------------------

interface PaletteGroup {
  id: string;
  name: string;
  items: ReadonlyArray<{ block: string; label: string }>;
}

const GROUPS: ReadonlyArray<PaletteGroup> = [
  {
    id: "sockets",
    name: "Enchufes",
    items: [
      { block: "IC_ELEC_BASE_16A", label: "Enchufe" },
      { block: "IC_ELEC_BASE_16A_BANO_COCINA", label: "De baño o encimera" },
      { block: "IC_ELEC_TOMA_COCINA_HORNO", label: "Cocina y horno" },
      { block: "IC_ELEC_TOMA_LAVADORA", label: "Lavadora" },
      { block: "IC_ELEC_TOMA_LAVAVAJILLAS", label: "Lavavajillas" },
      { block: "IC_ELEC_TOMA_TERMO", label: "Termo" },
      { block: "IC_ELEC_TOMA_SECADORA", label: "Secadora" },
      { block: "IC_ELEC_RECARGA_VE", label: "Coche eléctrico" },
    ],
  },
  {
    id: "light",
    name: "Luz",
    items: [
      { block: "IC_ELEC_PUNTO_LUZ", label: "Luz de techo" },
      { block: "IC_ELEC_APLIQUE", label: "Aplique" },
      { block: "IC_ELEC_LUMINARIA_LINEAL", label: "Regleta" },
      { block: "IC_ELEC_INTERRUPTOR", label: "Interruptor" },
      { block: "IC_ELEC_INTERRUPTOR_DOBLE", label: "Doble" },
      { block: "IC_ELEC_CONMUTADOR", label: "Conmutador" },
      { block: "IC_ELEC_CRUZAMIENTO", label: "Cruzamiento" },
      { block: "IC_ELEC_PULSADOR", label: "Pulsador o timbre" },
      { block: "IC_ELEC_EMERGENCIA", label: "Emergencia" },
    ],
  },
  {
    id: "climate",
    name: "Clima",
    items: [
      { block: "IC_ELEC_TOMA_CALEFACCION", label: "Calefacción" },
      { block: "IC_ELEC_TOMA_AIRE_ACONDICIONADO", label: "Aire" },
      { block: "IC_ELEC_DOMOTICA", label: "Domótica" },
    ],
  },
  {
    id: "telecom",
    name: "Teleco",
    items: [
      { block: "IC_TEL_TOMA_RTV", label: "TV (RTV)" },
      { block: "IC_TEL_TOMA_RJ45", label: "Red (RJ45)" },
      { block: "IC_TEL_TOMA_RJ45_DOBLE", label: "Red doble" },
      { block: "IC_TEL_TOMA_TBA", label: "Coaxial (TBA)" },
      { block: "IC_TEL_TOMA_FIBRA", label: "Fibra" },
      { block: "IC_TEL_TOMA_CONFIGURABLE", label: "Reserva" },
      { block: "IC_TEL_PAU", label: "PAU" },
    ],
  },
  {
    id: "panel",
    name: "Cuadro",
    items: [
      { block: "IC_ELEC_CUADRO_GENERAL", label: "Cuadro general" },
      { block: "IC_ELEC_CAJA_REGISTRO", label: "Caja de registro" },
    ],
  },
];

const labelOf = (block: string): string => GROUPS.flatMap((group) => group.items).find((item) => item.block === block)?.label ?? findLibraryBlock(block)?.title ?? "Mecanismo";

const EXTRAS: ReadonlyArray<{ id: Extra; label: string }> = [
  { id: "telecom", label: "Teleco" },
  { id: "airConditioning", label: "Aire" },
  { id: "heating", label: "Calefacción eléctrica" },
  { id: "dryer", label: "Secadora" },
];

const NEED_NAMES: Record<NeedId, [string, string]> = {
  light: ["punto de luz", "puntos de luz"],
  switch: ["interruptor", "interruptores"],
  general: ["enchufe", "enchufes"],
  wet: ["enchufe de baño o encimera", "enchufes de baño o encimera"],
  cooker: ["toma de cocina y horno", "tomas de cocina y horno"],
  washer: ["toma de lavadora, lavavajillas o termo", "tomas de lavadora, lavavajillas y termo"],
  panel: ["cuadro", "cuadros"],
  bell: ["pulsador del timbre", "pulsadores del timbre"],
};

const lackingText = (need: Need): string => `${lackingOf(need)} ${NEED_NAMES[need.id][lackingOf(need) === 1 ? 0 : 1]}`;

export function PointsStep(props: StepProps & { extras: ReadonlySet<Extra>; onExtras: (extras: ReadonlySet<Extra>) => void }) {
  const { drawing, state, dispatch } = props;
  const point = state.selection?.type === "point" ? drawing.points.find((item) => item.id === state.selection?.id) : undefined;
  const room = state.selection?.type === "room" ? roomById(drawing, state.selection.id) : undefined;
  if (drawing.rooms.length === 0) return <BlankPlan onStart={() => dispatch({ type: "step", step: "rooms" })} />;
  return (
    <div className="flex flex-col gap-4">
      <PointPalette {...props} />
      {point ? <PointPanel key={point.id} {...props} point={point} /> : room ? <RoomNeedsPanel {...props} room={room} /> : <Requirements {...props} />}
    </div>
  );
}

function PointPalette({ state, dispatch, say, canvas }: StepProps) {
  const [group, setGroup] = useState(GROUPS[0].id);
  const shown = GROUPS.find((item) => item.id === group) ?? GROUPS[0];
  const ready = (): boolean => {
    if (state.history.present.points.length < MAX_POINTS) return true;
    say(`Hasta ${MAX_POINTS} mecanismos por plano.`, "bad");
    return false;
  };
  const { root, gripOf, tag } = useCarry({ canvas, ready });
  return (
    <section aria-label="Poner mecanismos" className="flex flex-col gap-1.5 in-data-typing:hidden">
      <div role="tablist" aria-label="Grupos de mecanismos" className="-mx-1 flex gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {GROUPS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={item.id === group}
            onClick={() => setGroup(item.id)}
            className={cn("min-h-11 shrink-0 border-b-[3px] px-2.5 text-sm font-semibold transition-colors", item.id === group ? "border-foreground text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}
          >
            {item.name}
          </button>
        ))}
      </div>
      <Palette ref={root} label={shown.name}>
        {shown.items.map(({ block, label }) => {
          const load = { piece: { type: "point", block } as const, label, icon: <PointGlyph block={block} /> };
          const pressed = state.tool?.type === "point" && state.tool.block === block;
          return (
            <PaletteButton
              key={block}
              label={label}
              title={findLibraryBlock(block)?.title}
              icon={load.icon}
              pressed={pressed}
              grip={gripOf(load)}
              onClick={() => {
                if (pressed || ready()) dispatch({ type: "tool", tool: pressed ? null : load.piece });
              }}
            />
          );
        })}
        {tag}
      </Palette>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Lo que pide la norma
// ---------------------------------------------------------------------------

function Requirements({ drawing, state, dispatch, say, show, extras, onExtras }: StepProps & { extras: ReadonlySet<Extra>; onExtras: (extras: ReadonlySet<Extra>) => void }) {
  const [open, setOpen] = useState(false);
  const needs = useMemo(() => allNeeds(drawing), [drawing]);
  const entrance = useMemo(() => entranceNeeds(drawing), [drawing]);
  const shared = [entrance.panel, ...(entrance.bell ? [entrance.bell] : [])];
  const missing = useMemo(() => missingPoints(drawing), [drawing]);
  const automatic = drawing.points.some((point) => point.auto);

  const place = () => {
    const present = state.history.present;
    const next = placeMissing(present, { extras });
    const added = next.points.length - present.points.length;
    if (added === 0) return say(missing === 0 ? "Ya están los mínimos de la ITC-BT-25." : "Lo que falta no cabe en las paredes libres: ponlo a mano.", missing === 0 ? "ok" : "bad");
    dispatch({ type: "commit", drawing: next, select: null, tool: null });
    say(added === 1 ? "Puesto 1. Tócalo para moverlo." : `Puestos ${added}. Toca uno para moverlo.`);
  };
  const toggleExtra = (id: Extra) => {
    const next = new Set(extras);
    if (!next.delete(id)) next.add(id);
    onExtras(next);
    // Con los automáticos ya puestos, el cambio se ve al momento.
    if (automatic) dispatch({ type: "commit", drawing: replaceAuto(state.history.present, { extras: next }), select: null });
  };

  return (
    <section aria-label="Lo que pide la ITC-BT-25" className="flex flex-col gap-3">
      <div className="flex flex-col gap-3 rounded-card border border-border bg-card p-3.5">
        <div className="flex items-start gap-2.5">
          {missing === 0 ? <Check aria-hidden className="mt-0.5 size-5 shrink-0 text-ok" /> : <TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0 text-warn" />}
          <p className="text-sm leading-snug text-foreground">
            <strong className="font-semibold">{missing === 0 ? "Están los mínimos de la ITC-BT-25" : missing === 1 ? "Falta 1 punto" : `Faltan ${missing} puntos`}</strong>
            <span className="text-muted-foreground"> {missing === 0 ? `con ${drawing.points.length} puestos.` : "para llegar a los mínimos de la ITC-BT-25 (tabla 2)."}</span>
          </p>
        </div>
        {missing > 0 || !automatic ? (
          <Button onClick={place} variant={missing > 0 ? "primary" : "outline"} block className="sideways:px-2 sideways:text-sm">
            <WandSparkles aria-hidden />
            {drawing.points.length === 0 ? "Poner lo que pide la norma" : "Completar lo que falta"}
          </Button>
        ) : null}
        <div role="group" aria-label="Poner también" className="flex flex-wrap items-center gap-1.5">
          <span className="mr-0.5 text-sm text-muted-foreground">Poner también:</span>
          {EXTRAS.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              aria-pressed={extras.has(id)}
              onClick={() => toggleExtra(id)}
              className={cn("inline-flex min-h-11 items-center gap-1.5 rounded-control border-[1.5px] px-2.5 text-sm font-medium transition-colors", extras.has(id) ? "border-primary bg-primary text-primary-foreground" : "border-border text-foreground hover:border-input")}
            >
              {extras.has(id) ? <Check aria-hidden className="size-4" /> : null}
              {label}
            </button>
          ))}
        </div>
        {automatic ? (
          <div className="-mx-1.5 -mb-1.5 flex flex-wrap gap-x-1 border-t border-border pt-1.5">
            <button type="button" onClick={() => dispatch({ type: "commit", drawing: replaceAuto(state.history.present, { extras }), select: null })} className="inline-flex min-h-11 items-center gap-1.5 rounded-control px-2 text-sm font-medium text-foreground hover:bg-muted">
              <RefreshCw aria-hidden className="size-4" />
              Volver a colocar
            </button>
            <button type="button" onClick={() => dispatch({ type: "commit", drawing: clearAuto(state.history.present), select: null })} className="inline-flex min-h-11 items-center gap-1.5 rounded-control px-2 text-sm font-medium text-foreground hover:bg-muted">
              <Trash2 aria-hidden className="size-4" />
              Quitar los automáticos
            </button>
          </div>
        ) : null}
      </div>

      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="-mx-2 flex min-h-11 items-center justify-between gap-3 rounded-control px-2 text-left font-display text-lg font-bold text-foreground hover:bg-muted lg:pointer-events-none">
        Estancia por estancia
        <ChevronDown aria-hidden className={cn("size-4 text-muted-foreground transition-transform lg:hidden", open && "rotate-180")} />
      </button>
      <ul className={cn("flex flex-col divide-y divide-border rounded-card border border-border bg-card", !open && "max-lg:hidden")}>
        <NeedsRow name="Junto a la entrada" missing={shared.filter((need) => lackingOf(need) > 0)} note={entrance.panelForbiddenIn ? `El cuadro no puede ir en «${entrance.panelForbiddenIn.name}» (ITC-BT-17).` : entrance.bell ? undefined : "Falta la puerta de entrada."} />
        {needs.map((item) => (
          <NeedsRow
            key={item.room.id}
            name={item.room.name}
            size={sizeText(item)}
            missing={item.needs.filter((need) => lackingOf(need) > 0)}
            onOpen={() => {
              dispatch({ type: "select", selection: { type: "room", id: item.room.id } });
              show({ type: "room", id: item.room.id });
            }}
          />
        ))}
      </ul>
    </section>
  );
}

const sizeText = ({ room, size }: RoomNeeds): string => (roomMeasuresLength(ROOM_KINDS[room.kind].table) ? `${formatNumber(size, 1)} m de largo` : `${formatNumber(size, 1)} m²`);

function NeedsRow({ name, size, missing, note, onOpen }: { name: string; size?: string; missing: ReadonlyArray<Need>; note?: string; onOpen?: () => void }) {
  const fine = missing.length === 0 && !note;
  const content = (
    <>
      {fine ? <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-ok" /> : <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-warn" />}
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-2">
          <span className="truncate text-sm font-medium text-foreground">{name}</span>
          {size ? <span className="shrink-0 font-mono text-xs text-muted-foreground">{size}</span> : null}
        </span>
        <span className={cn("block text-xs leading-snug", fine ? "text-muted-foreground" : "text-warn-text")}>{[missing.length > 0 ? `Falta: ${missing.map(lackingText).join(", ")}.` : null, note].filter(Boolean).join(" ") || "Completa"}</span>
      </span>
    </>
  );
  return <li>{onOpen ? <button type="button" onClick={onOpen} className="flex min-h-12 w-full items-start gap-2.5 px-3 py-2 text-left transition-colors hover:bg-muted">{content}</button> : <div className="flex min-h-12 items-start gap-2.5 px-3 py-2">{content}</div>}</li>;
}

function RoomNeedsPanel({ room, drawing, state, dispatch, say, extras }: StepProps & { room: DrawnRoom; extras: ReadonlySet<Extra> }) {
  const found = roomNeeds(drawing, room);
  const own = drawing.points.filter((point) => point.roomId === room.id);
  return (
    <section aria-label={room.name} className="flex flex-col gap-3">
      <PanelHeading
        aside={
          <span className="flex items-center gap-1">
            <span className="font-mono text-sm text-muted-foreground">{sizeText(found)}</span>
            <IconButton label="Cerrar la ficha" className="-my-1.5 -mr-2.5" onClick={() => dispatch({ type: "select", selection: null })}>
              <X aria-hidden />
            </IconButton>
          </span>
        }
      >
        {room.name}
      </PanelHeading>
      <table className="w-full text-sm">
        <thead className="sr-only">
          <tr>
            <th>Mecanismo</th>
            <th>Puestos</th>
            <th>Mínimo</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border border-y border-border">
          {found.needs.map((need) => (
            <tr key={need.id}>
              <td className="py-2 text-foreground first-letter:uppercase">{NEED_NAMES[need.id][1]}</td>
              <td className={cn("py-2 text-right font-mono font-semibold", lackingOf(need) > 0 ? "text-warn-text" : "text-foreground")}>{need.placed}</td>
              <td className="py-2 pl-2 text-right font-mono text-xs whitespace-nowrap text-muted-foreground">mín. {need.needed}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex flex-wrap gap-2">
        {found.met ? null : (
          <Button
            size="compact"
            onClick={() => {
              const next = placeMissing(state.history.present, { extras, rooms: new Set([room.id]) });
              if (next.points.length === state.history.present.points.length) return say("No cabe en las paredes libres: ponlo a mano.", "bad");
              dispatch({ type: "commit", drawing: next });
            }}
          >
            <WandSparkles aria-hidden />
            Poner lo que falta aquí
          </Button>
        )}
        {own.length > 0 ? (
          <Button size="compact" variant="ghost" onClick={() => dispatch({ type: "commit", drawing: { ...state.history.present, points: state.history.present.points.filter((point) => point.roomId !== room.id) } })}>
            <Trash2 aria-hidden />
            Vaciar la estancia
          </Button>
        ) : null}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Un mecanismo
// ---------------------------------------------------------------------------

const circuitName = (code: DwellingCircuitCode): string => `${code}, ${DWELLING_CIRCUITS[code].name.toLowerCase()}`;

function PointPanel({ point, state, dispatch }: StepProps & { point: DrawnPoint }) {
  const drawing = state.history.present;
  const room = roomById(drawing, point.roomId);
  const edge = room && point.edge !== undefined ? edgeById(room, point.edge) : undefined;
  const block = findLibraryBlock(point.block);
  const natural = circuitOf(drawing, { ...point, circuit: undefined });
  const current = circuitOf(drawing, point);
  const swaps = LIBRARY_BLOCKS.filter((item) => item.mount === block?.mount && !item.name.startsWith("IC_EDIF"));
  const names = edge ? endNames(edge) : null;

  const moveTo = (at: number): string | null => {
    const spot = edge && settleOn(drawing, edge, at, goesHigh(point.block));
    if (!edge || spot === null || spot === undefined || Math.abs(spot - at) > 0.006) return "Ahí hay una puerta, una ventana o la esquina.";
    dispatch({ type: "commit", drawing: movePoint(drawing, point.id, { roomId: point.roomId, edge: edge.id, at: spot, outside: point.outside }) });
    return null;
  };

  return (
    <section aria-label={labelOf(point.block)} className="flex flex-col gap-3">
      <PanelHeading
        aside={
          <IconButton label="Cerrar la ficha" className="-my-1.5 -mr-2.5" onClick={() => dispatch({ type: "select", selection: null })}>
            <X aria-hidden />
          </IconButton>
        }
      >
        {room?.name ?? ""}
      </PanelHeading>
      <div className="flex items-center gap-3">
        <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-control border border-border bg-card [&_svg]:size-8">
          <PointGlyph block={point.block} stroke={pointStroke(current)} />
        </span>
        <p className="min-w-0 text-sm leading-snug">
          <strong className="block font-semibold text-foreground">{block?.title}</strong>
          <span className="text-muted-foreground">{current ? circuitName(current) : "No va en un circuito de la vivienda"}</span>
        </p>
      </div>
      <Choice label="Cambiar por" value={point.block} options={swaps.map((item) => ({ value: item.name, label: item.title }))} onChange={(name) => dispatch({ type: "commit", drawing: changePoint(drawing, point.id, { block: name }) })} />
      {current ? (
        <Choice
          label="Circuito"
          value={point.circuit ?? ""}
          options={[{ value: "", label: natural ? `El que le toca: ${circuitName(natural)}` : "El que le toca" }, ...(Object.keys(DWELLING_CIRCUITS) as DwellingCircuitCode[]).map((code) => ({ value: code, label: circuitName(code) }))]}
          onChange={(code) => dispatch({ type: "commit", drawing: changePoint(drawing, point.id, { circuit: code === "" ? null : (code as DwellingCircuitCode) }) })}
        />
      ) : null}
      {edge && names && point.at !== undefined ? (
        <div className="grid grid-cols-2 gap-3">
          <MeasureInput label={`${names.start}, a la esquina`} value={point.at} onCommit={moveTo} />
          <MeasureInput label={`${names.end}, a la esquina`} value={edge.length - point.at} onCommit={(value) => moveTo(edge.length - value)} />
        </div>
      ) : null}
      <div className="grid grid-cols-3 gap-2">
        {room && point.edge === undefined ? (
          <ActionButton
            label="Centrar"
            icon={<LocateFixed aria-hidden />}
            onClick={() => {
              const box = boxOf(room.vertices);
              const place = dropPoint(drawing, point.block, { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 }, 0.1);
              if (place && place.roomId === room.id) dispatch({ type: "commit", drawing: movePoint(drawing, point.id, place) });
            }}
          />
        ) : null}
        <ActionButton label="Borrar" tone="bad" icon={<Trash2 aria-hidden />} onClick={() => dispatch({ type: "commit", drawing: removePoint(drawing, point.id), select: null })} />
      </div>
    </section>
  );
}
