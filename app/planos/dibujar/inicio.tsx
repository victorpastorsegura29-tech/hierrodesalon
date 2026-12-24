"use client";

// Entrada: empezar un plano o seguir con uno guardado.

import { useState } from "react";
import { Copy, SquarePen, Trash2 } from "lucide-react";
import { Notice } from "@/components/calculadora/notice";
import { DRAWING_TEMPLATES, drawingFromTemplate, type DrawingTemplate } from "@/lib/planos/dibujo/plantillas";
import type { PlanDrawing } from "@/lib/planos/dibujo/modelo";
import { PlanThumbnail } from "./capas";
import { summaryOf } from "./resumen";
import { deleteDrawing, freeDrawingName, newDrawingId, storeDrawing, useDrawings } from "./usar-dibujos";

const cardClass = "group flex w-full flex-col overflow-hidden rounded-card border border-border bg-card text-left transition-colors hover:border-foreground";

const samples = DRAWING_TEMPLATES.map((template) => ({ template, drawing: drawingFromTemplate(template, template.id, template.name, new Date(0)) }));

export function StartScreen({ onStart, onOpen, missing }: { onStart: (template?: DrawingTemplate) => boolean; onOpen: (drawing: PlanDrawing) => void; missing: boolean }) {
  const drawings = useDrawings();
  const [blocked, setBlocked] = useState(false);
  const start = (template?: DrawingTemplate) => setBlocked(!onStart(template));

  return (
    <div className="flex flex-col gap-10">
      {missing ? <Notice tone="warn">Ese plano no está en este dispositivo: los dibujos se guardan solo donde se hacen.</Notice> : null}
      {blocked ? <Notice tone="warn">Este navegador no deja guardar (¿modo privado o sin espacio?), así que el dibujo se perdería. Ábrelo en una ventana normal o libera sitio.</Notice> : null}

      <section aria-labelledby="empezar">
        <h2 id="empezar" className="text-xl font-extrabold tracking-[-0.02em] text-foreground">
          Empieza un plano
        </h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <button type="button" onClick={() => start()} className={cardClass}>
            <span className="flex h-36 items-center justify-center border-b border-border bg-[linear-gradient(var(--grid-line)_1px,transparent_1px),linear-gradient(90deg,var(--grid-line)_1px,transparent_1px)] bg-size-[18px_18px]">
              <SquarePen aria-hidden className="size-8 text-foreground" />
            </span>
            <span className="flex flex-col gap-0.5 p-3.5">
              <span className="text-base font-semibold text-foreground">En blanco</span>
              <span className="text-sm leading-snug text-muted-foreground">Pon cada estancia con las medidas que tomes en la obra.</span>
            </span>
          </button>
          {samples.map(({ template, drawing }) => (
            <button key={template.id} type="button" onClick={() => start(template)} className={cardClass}>
              <span className="flex h-36 items-center justify-center border-b border-border bg-background p-3">
                <PlanThumbnail drawing={drawing} pixels={200} className="h-full w-full" />
              </span>
              <span className="flex flex-col gap-0.5 p-3.5">
                <span className="text-base font-semibold text-foreground">{template.name}</span>
                <span className="text-sm leading-snug text-muted-foreground">{template.summary}</span>
              </span>
            </button>
          ))}
        </div>
      </section>

      {drawings.length > 0 ? (
        <section aria-labelledby="tus-planos">
          <h2 id="tus-planos" className="text-xl font-extrabold tracking-[-0.02em] text-foreground">
            Tus planos
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">Guardados en este dispositivo.</p>
          <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {drawings.map((drawing) => (
              <SavedCard key={drawing.id} drawing={drawing} onOpen={() => onOpen(drawing)} />
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

const dayFormat = new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "short", year: "numeric" });

function SavedCard({ drawing, onOpen }: { drawing: PlanDrawing; onOpen: () => void }) {
  const [asking, setAsking] = useState(false);
  const edited = new Date(drawing.updatedAt);
  return (
    <li className="flex flex-col overflow-hidden rounded-card border border-border bg-card">
      <button type="button" onClick={onOpen} className="group flex flex-1 flex-col text-left">
        <span className="flex h-36 w-full items-center justify-center border-b border-border bg-background p-3">
          {drawing.rooms.length > 0 ? <PlanThumbnail drawing={drawing} pixels={200} className="h-full w-full" /> : <span className="text-sm text-muted-foreground">En blanco</span>}
        </span>
        <span className="flex flex-col gap-0.5 p-3.5 pb-2">
          <span className="text-base font-semibold text-foreground underline-offset-4 group-hover:underline">{drawing.name.trim() || "Plano sin nombre"}</span>
          <span className="text-sm text-muted-foreground">
            {summaryOf(drawing)}
            {Number.isNaN(edited.getTime()) ? null : `, ${dayFormat.format(edited)}`}
          </span>
        </span>
      </button>
      <div className="flex min-h-12 items-center gap-1 px-1.5 pb-1.5">
        {asking ? (
          <>
            <span className="px-2 text-sm font-medium text-foreground">¿Borrarlo?</span>
            <button type="button" onClick={() => deleteDrawing(drawing.id)} className="min-h-11 rounded-control px-2.5 text-sm font-semibold text-bad-text hover:bg-bad-soft">
              Sí, borrar
            </button>
            <button type="button" onClick={() => setAsking(false)} className="min-h-11 rounded-control px-2.5 text-sm font-medium text-foreground hover:bg-muted">
              No
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={() => storeDrawing({ ...drawing, id: newDrawingId(), name: freeDrawingName(drawing.name.trim() || "Plano"), createdAt: new Date().toISOString() })}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-control px-2 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <Copy aria-hidden className="size-4" />
              Duplicar
            </button>
            <button type="button" onClick={() => setAsking(true)} className="inline-flex min-h-11 items-center gap-1.5 rounded-control px-2 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground">
              <Trash2 aria-hidden className="size-4" />
              Borrar
            </button>
          </>
        )}
      </div>
    </li>
  );
}
