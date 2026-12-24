"use client";

import { ImageOff, Move, Ruler, Trash2 } from "lucide-react";
import { ToggleField } from "@/components/calculadora/toggle-field";
import type { PlanDrawing } from "@/lib/planos/dibujo/modelo";
import type { StepProps } from "../editor";
import { ActionButton, PanelHeading } from "../piezas";

export interface UnderlayControls {
  /** La imagen no está en este dispositivo. */
  missing: boolean;
  magnetic: boolean;
  onMagnetic: (magnetic: boolean) => void;
  /** Elegir la imagen que se calca. */
  onChoose: () => void;
  /** Cambiarle la medida a la que hay. */
  onMeasure: () => void;
}

const LEAST_OPACITY = 0.15;

/** Cómo se ve y se mueve la imagen que se calca. */
export function UnderlayPanel({ state, dispatch, controls }: Pick<StepProps, "state" | "dispatch"> & { controls: UnderlayControls }) {
  const drawing: PlanDrawing = state.history.present;
  const { underlay } = drawing;
  if (!underlay) return null;
  const remove = () => {
    const rest = { ...drawing };
    delete rest.underlay;
    dispatch({ type: "commit", drawing: rest, tool: null });
  };
  if (controls.missing) {
    return (
      <section aria-label="Plano que calcas" className="flex flex-col gap-3 rounded-card border border-border bg-card p-3">
        <p className="flex items-start gap-2.5 text-sm leading-snug text-foreground">
          <ImageOff aria-hidden className="mt-px size-4.5 shrink-0 text-muted-foreground" />
          La imagen que calcabas no está en este dispositivo. Lo dibujado sigue igual.
        </p>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={controls.onChoose} className="min-h-11 rounded-control border-[1.5px] border-foreground px-3 text-sm font-semibold text-foreground hover:bg-muted">
            Elegirla otra vez
          </button>
          <button type="button" onClick={remove} className="min-h-11 rounded-control px-3 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground">
            Seguir sin ella
          </button>
        </div>
      </section>
    );
  }
  return (
    <section aria-label="Plano que calcas" className="flex flex-col gap-3">
      <PanelHeading>Plano que calcas</PanelHeading>
      <label className="flex min-h-11 items-center gap-3 text-sm font-medium text-foreground">
        <span className="shrink-0">Intensidad</span>
        <input
          type="range"
          min={LEAST_OPACITY}
          max={1}
          step={0.05}
          value={underlay.opacity}
          onChange={(event) => dispatch({ type: "commit", drawing: { ...drawing, underlay: { ...underlay, opacity: Number(event.target.value) } }, mark: "fondo" })}
          onPointerUp={() => dispatch({ type: "settle" })}
          className="h-11 min-w-0 flex-1 accent-foreground"
        />
      </label>
      <ToggleField label="Pegarse a sus paredes" detail="Lo que trazas se ajusta solo a la línea más cercana." checked={controls.magnetic} onChange={controls.onMagnetic} />
      <div className="grid grid-cols-3 gap-2">
        <ActionButton label="Mover" icon={<Move aria-hidden />} pressed={state.tool?.type === "underlay"} onClick={() => dispatch({ type: "tool", tool: state.tool?.type === "underlay" ? null : { type: "underlay" } })} />
        <ActionButton label="Cambiar medida" icon={<Ruler aria-hidden />} onClick={controls.onMeasure} />
        <ActionButton label="Quitar" tone="bad" icon={<Trash2 aria-hidden />} onClick={remove} />
      </div>
    </section>
  );
}
