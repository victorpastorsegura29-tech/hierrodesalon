"use client";

import { X } from "lucide-react";
import { BREAKER_CHOICES_A, EXTRA_NAMES, TIMER_CHOICES_S, type ExtraKind } from "@/lib/cuadro/aparatos";
import { KITS, kitKindOf, type KitKind } from "@/lib/cuadro/cablear";
import { LIMITS, type CuadroDesign } from "@/lib/cuadro/diseno";
import type { EditorAction } from "@/lib/cuadro/editor";
import type { Panel } from "@/lib/cuadro/modelo";
import { Select } from "./configuracion";
import { toolButton, toolButtonPrimary } from "./estilos";
import { cn } from "@/lib/utils";

const ADDABLE: ExtraKind[] = ["tele", "mint", "rele", "cont", "pia", "id", "push", "lamp"];

/** Cajón para añadir aparatos al cuadro y a la obra, y ver los que ya se han añadido. */
export function AddTray({ design, panel, dispatch }: { design: CuadroDesign; panel: Panel; dispatch: (action: EditorAction) => void }) {
  const items = [...panel.devices.filter((device) => device.extra), ...panel.field];
  const order = design.extras.map((item) => item.id);
  items.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  const full = design.extras.length >= LIMITS.extras;
  let lastKit: string | null = null;
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <div>
        <p className="label-instrument text-muted-foreground">Aparatos sueltos</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {ADDABLE.map((kind) => (
            <button key={kind} type="button" disabled={full} className={toolButton} onClick={() => dispatch({ type: "addExtra", kind, now: Date.now() })}>
              {EXTRA_NAMES[kind]}
            </button>
          ))}
        </div>
        <p className="label-instrument mt-4 text-muted-foreground">Ejemplos ya cableados</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {(Object.keys(KITS) as KitKind[]).map((kind) => (
            <button key={kind} type="button" disabled={full} className={cn(toolButton, toolButtonPrimary)} onClick={() => dispatch({ type: "addKit", kind, now: Date.now() })}>
              {KITS[kind].name}
            </button>
          ))}
        </div>
        <p className="mt-2 text-sm text-muted-foreground">
          {full ? `Se pueden añadir ${LIMITS.extras} aparatos como mucho. Quita alguno que no uses.` : "Traen su PIA, sus pulsadores y sus luces, y se cuelgan de un diferencial con sitio."}
        </p>
      </div>
      <div>
        <p className="label-instrument text-muted-foreground">Añadido a este cuadro</p>
        {items.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">Aún no has añadido nada.</p> : null}
        {items.map((item) => {
          const extra = design.extras.find((entry) => entry.id === item.id);
          const kit = extra?.kit ?? null;
          const heading = kit && kit !== lastKit ? <p className="mt-3 mb-1 text-sm font-semibold text-foreground">{KITS[kitKindOf(kit) ?? "esc"].name}</p> : null;
          lastKit = kit;
          const kind = extra?.kind ?? "pia";
          return (
            <div key={item.id}>
              {heading}
              <div className="grid grid-cols-[minmax(0,1fr)_6rem_2.75rem] items-center gap-2 border-b border-border py-1.5 text-[0.9375rem]">
                <span className="min-w-0 truncate">
                  <b>{item.name}</b> {EXTRA_NAMES[kind]}
                </span>
                {kind === "pia" ? (
                  <Select label={`Calibre de ${item.name}`} value={extra?.ratingA ?? 10} options={BREAKER_CHOICES_A.map((value) => ({ value, label: `${value} A` }))} onChange={(ratingA) => dispatch({ type: "changeExtra", id: item.id, ratingA, now: Date.now() })} />
                ) : kind === "mint" ? (
                  <Select label={`Tiempo de ${item.name}`} value={extra?.seconds ?? 20} options={TIMER_CHOICES_S.map((value) => ({ value, label: `${value} s` }))} onChange={(seconds) => dispatch({ type: "changeExtra", id: item.id, seconds, now: Date.now() })} />
                ) : (
                  <span />
                )}
                <button type="button" aria-label={`Quitar ${item.name}`} className="flex h-11 items-center justify-center rounded-control hover:bg-muted" onClick={() => dispatch({ type: "removeExtra", id: item.id, now: Date.now() })}>
                  <X aria-hidden className="size-5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
