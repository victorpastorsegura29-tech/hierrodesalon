"use client";

// Paso 2: puertas y ventanas. Se elige una y se toca la pared, o se lleva hasta
// ella; o se ponen solas las que faltan y se retocan.

import { FlipHorizontal2, FlipVertical2, Trash2, WandSparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatNumber } from "@/lib/formato";
import { changeOpening, fitOpening, placeOf, removeOpening, resizeOpening, setOpeningKind } from "@/lib/planos/dibujo/huecos";
import { OPENING_KINDS, roomById, type DrawnOpening, type DrawnOpeningKind } from "@/lib/planos/dibujo/modelo";
import { edgeById, type Edge } from "@/lib/planos/dibujo/paredes";
import { placeDoors, placeWindows } from "@/lib/planos/dibujo/puertas";
import type { StepProps } from "./editor";
import { useCarry } from "./llevar";
import { ActionButton, BlankPlan, Choice, IconButton, MeasureInput, OpeningGlyph, Palette, PaletteButton, PanelHeading, QuickPick } from "./piezas";

/** Lo que se ofrece, con el nombre corto de su botón. */
const ORDER: ReadonlyArray<[DrawnOpeningKind, string]> = [
  ["door", "Puerta"],
  ["window", "Ventana"],
  ["entrance", "Entrada"],
  ["balcony", "A la terraza"],
  ["sliding", "Corredera"],
  ["passage", "Paso libre"],
  ["open", "Sin tabique"],
  ["double", "Dos hojas"],
  ["garage", "Garaje"],
];

/** Cómo se llama en pantalla cada punta de una pared: por el lado del plano en el que cae. */
export function endNames(edge: Edge): { start: string; end: string } {
  if (Math.abs(edge.u.x) >= Math.abs(edge.u.y)) return edge.u.x > 0 ? { start: "Por la izquierda", end: "Por la derecha" } : { start: "Por la derecha", end: "Por la izquierda" };
  return edge.u.y > 0 ? { start: "Por arriba", end: "Por abajo" } : { start: "Por abajo", end: "Por arriba" };
}

export function OpeningsStep(props: StepProps) {
  const { drawing, state, dispatch, say, canvas } = props;
  const { root, gripOf, tag } = useCarry({ canvas });
  const opening = state.selection?.type === "opening" ? drawing.openings.find((item) => item.id === state.selection?.id) : undefined;
  // Mientras se lleva la primera, el panel no cambia: si encogiera, el lienzo se movería debajo del dedo.
  const started = state.history.present.openings.length > 0;

  const placeAll = () => {
    const present = state.history.present;
    const next = placeWindows(placeDoors(present));
    const added = next.openings.length - present.openings.length;
    if (added === 0) return say("No falta ninguna: a todas las estancias se puede entrar.");
    dispatch({ type: "commit", drawing: next, select: null, tool: null });
    say(added === 1 ? "Puesta 1. Tócala para moverla." : `Puestas ${added}. Toca una para moverla.`);
  };

  if (drawing.rooms.length === 0) return <BlankPlan onStart={() => dispatch({ type: "step", step: "rooms" })} />;
  return (
    <div className="flex flex-col gap-4">
      <Palette ref={root} label="Poner puertas y ventanas">
        <PaletteButton mode label="Ponerlas solas" icon={<WandSparkles aria-hidden />} onClick={placeAll} />
        {ORDER.map(([kind, label]) => {
          const load = { piece: { type: "opening", kind } as const, label, icon: <OpeningGlyph kind={kind} /> };
          const pressed = state.tool?.type === "opening" && state.tool.kind === kind;
          return <PaletteButton key={kind} label={label} title={OPENING_KINDS[kind].name} icon={load.icon} pressed={pressed} grip={gripOf(load)} onClick={() => dispatch({ type: "tool", tool: pressed ? null : load.piece })} />;
        })}
        {tag}
      </Palette>
      {opening ? (
        <OpeningPanel key={opening.id} {...props} opening={opening} />
      ) : !started ? (
        <Offer onPlace={placeAll} />
      ) : (
        <p className="text-sm leading-relaxed text-muted-foreground max-lg:hidden">Toca una puerta o una ventana para cambiar su ancho, la mano o el lado al que abre. Arrastrándola se cambia de sitio.</p>
      )}
    </div>
  );
}

function Offer({ onPlace }: { onPlace: () => void }) {
  return (
    <div className="flex flex-col gap-3 rounded-card border border-border bg-card p-3.5">
      <p className="text-sm leading-relaxed text-muted-foreground">Una puerta para llegar a cada estancia, la de entrada y una ventana en las que dan a la calle. Luego mueves las que quieras.</p>
      <Button onClick={onPlace} className="self-start sideways:self-stretch sideways:px-3">
        <WandSparkles aria-hidden />
        Poner puertas y ventanas
      </Button>
    </div>
  );
}

function OpeningPanel({ opening, state, dispatch, say }: StepProps & { opening: DrawnOpening }) {
  const drawing = state.history.present;
  const spec = OPENING_KINDS[opening.kind];
  const room = roomById(drawing, opening.roomId);
  const edge = room && edgeById(room, opening.edge);
  const placed = placeOf(drawing, opening);
  const from = opening.at - opening.width / 2;
  const names = edge ? endNames(edge) : null;

  const moveTo = (at: number): string | null => {
    const spot = edge && fitOpening(drawing, edge, opening.kind, at, opening.width, opening.id);
    if (!spot || Math.abs(spot.at - at) > 0.006 || Math.abs(spot.width - opening.width) > 0.006) return "Ahí no cabe.";
    dispatch({ type: "commit", drawing: changeOpening(drawing, opening.id, { at: spot.at }) });
    return null;
  };
  const widen = (width: number): string | null => {
    if (width < spec.min || width > spec.max) return `Entre ${formatNumber(spec.min, 2)} y ${formatNumber(spec.max, 2)} m.`;
    const next = resizeOpening(drawing, opening.id, width);
    const fitted = next?.openings.find((item) => item.id === opening.id)?.width ?? 0;
    if (!next || fitted < width - 0.006) return "Con ese ancho no cabe en la pared.";
    dispatch({ type: "commit", drawing: next });
    return null;
  };

  return (
    <section aria-label={spec.name} className="flex flex-col gap-3">
      <PanelHeading
        aside={
          <IconButton label="Cerrar la ficha" className="-my-1.5 -mr-2.5" onClick={() => dispatch({ type: "select", selection: null })}>
            <X aria-hidden />
          </IconButton>
        }
      >
        {placed ? (placed.other ? `${placed.room.name} y ${placed.other.name}` : `${placed.room.name}, a la calle`) : (room?.name ?? "")}
      </PanelHeading>
      {placed ? null : <p className="text-sm leading-snug font-medium text-bad-text">Se ha quedado sin muro: arrástrala a una pared o bórrala.</p>}
      <Choice
        label="Qué es"
        value={opening.kind}
        options={ORDER.map(([kind]) => ({ value: kind, label: OPENING_KINDS[kind].name }))}
        onChange={(kind) => {
          const next = setOpeningKind(drawing, opening.id, kind as DrawnOpeningKind);
          if (next) dispatch({ type: "commit", drawing: next });
          else say(`${OPENING_KINDS[kind as DrawnOpeningKind].name}: ahí no cabe o no va.`, "bad");
        }}
      />
      {opening.kind === "open" ? null : (
        <>
          <div className="grid grid-cols-[minmax(0,7.5rem)_minmax(0,1fr)] items-end gap-3">
            <MeasureInput label="Ancho" value={opening.width} onCommit={widen} />
            <QuickPick
              label="Anchos corrientes"
              value={opening.width}
              options={spec.presets.map((value) => ({ value, label: formatNumber(value, 2) }))}
              onPick={(value) => {
                const problem = widen(value);
                if (problem) say(problem, "bad");
              }}
            />
          </div>
          {edge && names && placed ? (
            <div className="grid grid-cols-2 gap-3">
              <MeasureInput label={`${names.start}, a la esquina`} value={from} onCommit={(value) => moveTo(value + opening.width / 2)} />
              <MeasureInput label={`${names.end}, a la esquina`} value={edge.length - opening.at - opening.width / 2} onCommit={(value) => moveTo(edge.length - value - opening.width / 2)} />
            </div>
          ) : null}
        </>
      )}
      <div className="grid grid-cols-3 gap-2">
        {spec.leaf === 1 ? <ActionButton label="Cambiar la mano" icon={<FlipHorizontal2 aria-hidden />} onClick={() => dispatch({ type: "commit", drawing: changeOpening(drawing, opening.id, { hinge: opening.hinge === "end" ? "start" : "end" }) })} /> : null}
        {spec.leaf ? <ActionButton label="Abrir al otro lado" icon={<FlipVertical2 aria-hidden />} onClick={() => dispatch({ type: "commit", drawing: changeOpening(drawing, opening.id, { swing: opening.swing === "out" ? "in" : "out" }) })} /> : null}
        <ActionButton label="Borrar" tone="bad" icon={<Trash2 aria-hidden />} onClick={() => dispatch({ type: "commit", drawing: removeOpening(drawing, opening.id), select: null })} />
      </div>
    </section>
  );
}
