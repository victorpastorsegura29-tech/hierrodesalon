"use client";

// Los planos dibujados aquí, a mano en la página de los planos.

import Link from "next/link";
import type { PlanDrawing } from "@/lib/planos/dibujo/modelo";
import { PlanThumbnail } from "./capas";
import { summaryOf } from "./resumen";
import { useDrawings } from "./usar-dibujos";

/** Los que se enseñan; el resto está en la página de dibujar. */
const SHOWN = 3;

export function DrawnPlansList({ disabled, onOpen }: { disabled: boolean; onOpen: (drawing: PlanDrawing) => void }) {
  const drawings = useDrawings().filter((drawing) => drawing.rooms.length > 0);
  if (drawings.length === 0) return null;
  return (
    <section aria-labelledby="planos-dibujados" className="mt-5 border-t border-border pt-4">
      <h3 id="planos-dibujados" className="font-display text-lg font-bold text-foreground">
        Dibujados aquí
      </h3>
      <ul className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {drawings.slice(0, SHOWN).map((drawing) => (
          <li key={drawing.id}>
            <button type="button" disabled={disabled} onClick={() => onOpen(drawing)} className="flex min-h-16 w-full items-center gap-3 rounded-control border border-border p-2 text-left transition-colors hover:border-foreground disabled:opacity-55">
              <span className="flex size-14 shrink-0 items-center justify-center">
                <PlanThumbnail drawing={drawing} pixels={56} className="h-full w-full" />
              </span>
              <span className="min-w-0">
                <span className="block truncate text-[0.9375rem] font-medium text-foreground">{drawing.name.trim() || "Plano sin nombre"}</span>
                <span className="block text-sm text-muted-foreground">{summaryOf(drawing)}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {drawings.length > SHOWN ? (
        <Link href="/planos/dibujar" className="mt-1 inline-flex min-h-11 items-center text-sm font-medium text-primary-text underline underline-offset-4">
          Ver los {drawings.length}
        </Link>
      ) : null}
    </section>
  );
}
