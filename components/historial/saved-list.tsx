"use client";

import { useSyncExternalStore } from "react";
import Link from "next/link";
import { ArrowRight, Pin, PinOff, Trash2 } from "lucide-react";
import { statusMeta } from "@/components/calculadora/status";
import { cn } from "@/lib/utils";
import {
  readHistory,
  readHistoryOnServer,
  removeCalc,
  reopenHref,
  setPinned,
  subscribeHistory,
  updateHistory,
  writeHistory,
  type SavedCalc,
} from "@/lib/historial/historial";

/** Lista de cálculos guardados en este dispositivo, al día aunque cambie en otra pestaña. */
export function useSavedCalcs(): SavedCalc[] {
  return useSyncExternalStore(subscribeHistory, readHistory, readHistoryOnServer);
}

const dateFormat = new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

function when(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : dateFormat.format(date);
}

interface SavedCalcCardProps {
  entry: SavedCalc;
  /** Con botones de fijar y borrar (página de guardados). */
  editable?: boolean;
}

function SavedCalcCard({ entry, editable = false }: SavedCalcCardProps) {
  const meta = statusMeta[entry.status];
  return (
    <li className="relative flex flex-col gap-2 rounded-card border border-border bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="label-instrument truncate text-muted-foreground">
            {entry.pinned ? <Pin aria-label="Fijado" className="mr-1 inline size-3.5 -translate-y-px" /> : null}
            {entry.name}
          </p>
          <p className="mt-1 font-mono text-2xl font-bold tracking-tight text-foreground">
            {entry.valueText} <span className="text-base font-medium text-muted-foreground">{entry.unit}</span>
          </p>
          <p className="text-sm text-muted-foreground">{entry.label}</p>
          {!entry.query && <p className="mt-1 text-xs text-muted-foreground">Solo se guardó el resultado. La calculadora se abrirá con el ejemplo.</p>}
        </div>
        {entry.status !== "informativo" ? (
          <span className={cn("shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold", meta.softClass, meta.textClass)}>
            {meta.label}
          </span>
        ) : null}
      </div>
      {entry.details.length > 0 ? (
        <ul className="grid gap-0.5 text-[0.8125rem] leading-snug text-muted-foreground">
          {entry.details.slice(0, 3).map((detail) => (
            <li key={detail}>{detail}</li>
          ))}
        </ul>
      ) : null}
      <div className="mt-auto flex items-center justify-between gap-2 pt-1">
        <span className="text-xs text-muted-foreground">{when(entry.savedAt)}</span>
        <span className="flex items-center gap-1">
          {editable ? (
            <>
              <button
                type="button"
                onClick={() => updateHistory((list) => setPinned(list, entry.id, !entry.pinned))}
                className="inline-flex size-10 items-center justify-center rounded-control text-muted-foreground hover:bg-muted hover:text-foreground"
                aria-label={entry.pinned ? `Dejar de fijar ${entry.name}` : `Fijar ${entry.name}`}
                title={entry.pinned ? "Dejar de fijar" : "Fijar: no se borra con los nuevos"}
              >
                {entry.pinned ? <PinOff aria-hidden className="size-5" /> : <Pin aria-hidden className="size-5" />}
              </button>
              <button
                type="button"
                onClick={() => updateHistory((list) => removeCalc(list, entry.id))}
                className="inline-flex size-10 items-center justify-center rounded-control text-muted-foreground hover:bg-muted hover:text-foreground"
                aria-label={`Borrar ${entry.name}`}
                title="Borrar"
              >
                <Trash2 aria-hidden className="size-5" />
              </button>
            </>
          ) : null}
          <Link
            href={reopenHref(entry)}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-control border-[1.5px] border-input px-3 text-sm font-semibold text-foreground hover:bg-muted"
          >
            {entry.query ? "Abrir" : "Nuevo"}
            <span className="sr-only"> {entry.name}</span>
            <ArrowRight aria-hidden className="size-4" />
          </Link>
        </span>
      </div>
    </li>
  );
}

/** Página «Guardados»: todos, con fijar, borrar y borrar todo. */
export function SavedCalcsPage() {
  const list = useSavedCalcs();
  if (list.length === 0) {
    return (
      <p className="mt-8 rounded-card border border-dashed border-border p-6 text-[0.9375rem] leading-relaxed text-muted-foreground">
        Aún no hay cálculos guardados en este dispositivo. Usa cualquier calculadora: cuando dejes de tocar los datos,
        el cálculo aparece aquí solo. Con «Guardar» lo fijas para que no se borre.
      </p>
    );
  }
  const unpinned = list.filter((entry) => !entry.pinned).length;
  return (
    <>
      <ul className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {list.map((entry) => (
          <SavedCalcCard key={entry.id} entry={entry} editable />
        ))}
      </ul>
      {unpinned > 0 ? (
        <button
          type="button"
          onClick={() => writeHistory(list.filter((entry) => entry.pinned))}
          className="mt-6 inline-flex min-h-11 items-center gap-2 rounded-control border-[1.5px] border-input px-4 text-[0.9375rem] font-semibold text-foreground hover:bg-muted"
        >
          <Trash2 aria-hidden className="size-4" />
          Borrar los no fijados ({unpinned})
        </button>
      ) : null}
    </>
  );
}

/** Franja de la portada con los últimos cálculos. No pinta nada si no hay. */
export function RecentCalcsStrip() {
  const list = useSavedCalcs();
  if (list.length === 0) return null;
  return (
    <section aria-labelledby="recientes" className="mx-auto max-w-6xl px-4 pt-10 sm:px-6">
      <div className="flex items-baseline justify-between gap-4">
        <h2 id="recientes" className="text-xl font-bold tracking-tight text-foreground">
          Tus últimos cálculos
        </h2>
        <Link href="/guardados" className="text-[0.9375rem] font-semibold text-primary-text underline underline-offset-4">
          Ver todos ({list.length})
        </Link>
      </div>
      <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {list.slice(0, 4).map((entry) => (
          <SavedCalcCard key={entry.id} entry={entry} />
        ))}
      </ul>
    </section>
  );
}
