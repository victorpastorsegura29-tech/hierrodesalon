"use client";

// Elegir la pieza y sus opciones: qué lleva el marco, de qué color, cuánto mide
// el aire... Se usa en la página y encima de la foto, al añadir otra.

import { useId, useSyncExternalStore } from "react";
import { Plus, X } from "lucide-react";
import { SegmentedField } from "@/components/calculadora/segmented-field";
import { SelectField } from "@/components/calculadora/select-field";
import { ToggleField } from "@/components/calculadora/toggle-field";
import { AIR_WIDTHS_CM, FINISH_KEYS, FINISHES, MAX_ITEMS, MECHANISM_KINDS, MECHANISMS, MOUNTING_KEYS, MOUNTINGS, PIECE_KINDS, PIECES, RADIATOR_ELEMENTS, type PieceChoice } from "@/lib/pared/catalogo";
import { cn } from "@/lib/utils";
import { panelGroups, withLinked, type PanelGroup } from "./cuadros";

interface PieceChooserProps {
  choice: PieceChoice;
  onChange: (choice: PieceChoice) => void;
}

export function PieceChooser({ choice, onChange }: PieceChooserProps) {
  const name = useId();
  const set = (change: Partial<PieceChoice>) => onChange({ ...choice, ...change });
  return (
    <div className="flex flex-col gap-5">
      <fieldset className="min-w-0">
        <legend className="mb-1.5 text-[0.9375rem] font-medium text-foreground">Qué vas a poner</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {PIECE_KINDS.map((kind) => (
            <label
              key={kind}
              className={cn(
                "flex min-h-12 cursor-pointer items-center rounded-control border-[1.5px] px-3 py-2 text-[0.9375rem] leading-tight transition-colors has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring",
                choice.kind === kind ? "border-primary bg-primary-soft font-bold text-foreground" : "border-input bg-card font-medium text-foreground hover:bg-muted",
              )}
            >
              <input type="radio" name={name} value={kind} checked={choice.kind === kind} onChange={() => set({ kind })} className="sr-only" />
              {PIECES[kind].name}
            </label>
          ))}
        </div>
      </fieldset>
      {choice.kind === "mechanisms" ? <FrameFields choice={choice} set={set} /> : null}
      {choice.kind === "panel" ? <PanelFields choice={choice} set={set} /> : null}
      {choice.kind === "air" ? (
        <SegmentedField label="Ancho" value={String(choice.airCm)} options={AIR_WIDTHS_CM.map((width) => ({ value: String(width), label: `${width} cm` }))} onChange={(width) => set({ airCm: Number(width) })} />
      ) : null}
      {choice.kind === "radiator" ? (
        <SegmentedField label="Elementos" value={String(choice.elements)} options={RADIATOR_ELEMENTS.map((count) => ({ value: String(count), label: String(count) }))} onChange={(count) => set({ elements: Number(count) })} />
      ) : null}
    </div>
  );
}

interface FieldsProps {
  choice: PieceChoice;
  set: (change: Partial<PieceChoice>) => void;
}

/** Lo que lleva el marco, de izquierda a derecha. */
function FrameFields({ choice, set }: FieldsProps) {
  const { items } = choice;
  const full = items.length >= MAX_ITEMS;
  return (
    <>
      <div role="group" aria-label="Lo que lleva el marco">
        <p className="mb-1.5 text-[0.9375rem] font-medium text-foreground">Lo que lleva el marco, de izquierda a derecha</p>
        <ul className="flex flex-wrap gap-2">
          {items.map((item, index) => (
            <li key={index}>
              <button
                type="button"
                disabled={items.length === 1}
                aria-label={`Quitar ${MECHANISMS[item].name}`}
                onClick={() => set({ items: items.filter((_, at) => at !== index) })}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-control border-[1.5px] border-primary bg-primary-soft px-3 text-[0.9375rem] font-bold text-foreground transition-colors not-disabled:hover:bg-muted [&_svg]:size-4 [&_svg]:text-muted-foreground"
              >
                {MECHANISMS[item].name}
                {items.length > 1 ? <X aria-hidden /> : null}
              </button>
            </li>
          ))}
        </ul>
        <p className="mt-3 mb-1.5 text-sm text-muted-foreground">{full ? `Un marco lleva hasta ${MAX_ITEMS}. Quita alguno para poner otro.` : "Añade al lado:"}</p>
        {full ? null : (
          <ul className="flex flex-wrap gap-2">
            {MECHANISM_KINDS.map((kind) => (
              <li key={kind}>
                <button
                  type="button"
                  aria-label={`Añadir ${MECHANISMS[kind].name}`}
                  onClick={() => set({ items: [...items, kind] })}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-control border-[1.5px] border-dashed border-input bg-card px-3 text-[0.9375rem] font-medium text-foreground transition-colors hover:bg-muted [&_svg]:size-4 [&_svg]:text-muted-foreground"
                >
                  <Plus aria-hidden />
                  {MECHANISMS[kind].name}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <SegmentedField label="Color" value={choice.finish} options={FINISH_KEYS.map((key) => ({ value: key, label: FINISHES[key].name }))} onChange={(finish) => set({ finish })} />
    </>
  );
}

// Los cuadros guardados se leen del dispositivo: en el servidor no hay, y mientras se elige no cambian.
let stored: readonly PanelGroup[] | null = null;
const readStored = () => (stored ??= panelGroups());
const watch = () => {
  stored = null;
  return () => undefined;
};
const none: readonly PanelGroup[] = [];

function PanelFields({ choice, set }: FieldsProps) {
  const groups = withLinked(useSyncExternalStore(watch, readStored, () => none), choice.panelId);
  const known = groups.some((group) => group.options.some((option) => option.value === choice.panelId));
  return (
    <>
      <SelectField label="Cuadro" value={known ? choice.panelId : (groups.at(-1)?.options[0].value ?? choice.panelId)} groups={groups} onChange={(panelId) => set({ panelId })} hint="Salen los que tienes guardados en «Cuadro eléctrico» en este dispositivo." />
      <SegmentedField label="Montaje" value={choice.mounting} options={MOUNTING_KEYS.map((key) => ({ value: key, label: MOUNTINGS[key].name }))} onChange={(mounting) => set({ mounting })} />
      <ToggleField label="Con la puerta cerrada" checked={choice.door} onChange={(door) => set({ door })} />
    </>
  );
}
