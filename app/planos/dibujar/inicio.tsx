"use client";

// Entrada: empezar un plano o seguir con uno guardado.

import { useEffect, useState, type ReactNode } from "react";
import { Copy, Trash2 } from "lucide-react";
import { Notice } from "@/components/calculadora/notice";
import { Contact } from "@/components/esquemas/contact";
import { DRAWING_TEMPLATES, drawingFromTemplate } from "@/lib/planos/dibujo/plantillas";
import type { PlanDrawing } from "@/lib/planos/dibujo/modelo";
import { forgetTitleBlock } from "./cajetin";
import { sweepUnderlays } from "./calcar/fondos";
import { PlanThumbnail } from "./capas";
import type { StartOptions } from "./dibujar-app";
import { summaryOf } from "./resumen";
import { deleteDrawing, freeDrawingName, newDrawingId, storeDrawing, useDrawings } from "./usar-dibujos";

const samples = DRAWING_TEMPLATES.map((template) => ({ template, drawing: drawingFromTemplate(template, template.id, template.name, new Date(0)) }));

interface StartScreenProps {
  onStart: (options: StartOptions) => boolean;
  onOpen: (drawing: PlanDrawing) => void;
  /** El plano de la dirección no está en este dispositivo. */
  missing: boolean;
  /** Hay un dibujo abierto encima. */
  editing: boolean;
}

export function StartScreen({ onStart, onOpen, missing, editing }: StartScreenProps) {
  const drawings = useDrawings();
  const [blocked, setBlocked] = useState(false);
  const start = (options: StartOptions) => setBlocked(!onStart(options));

  // Las imágenes calcadas de dibujos que ya no están no se quedan ocupando sitio. Mientras se edita, no: se puede deshacer.
  useEffect(() => {
    if (!editing) void sweepUnderlays(new Set(drawings.flatMap((drawing) => (drawing.underlay ? [drawing.underlay.imageId] : []))));
  }, [drawings, editing]);

  return (
    <div className="flex flex-col gap-12">
      {missing ? <Notice tone="warn">Ese plano no está en este dispositivo: los dibujos se guardan solo donde se hacen.</Notice> : null}
      {blocked ? <Notice tone="warn">Este navegador no deja guardar (¿modo privado o sin espacio?), así que el dibujo se perdería. Ábrelo en una ventana normal o libera sitio.</Notice> : null}

      <section aria-labelledby="empezar">
        <h2 id="empezar" className="section-title">
          Empieza un plano
        </h2>
        <ul className="relative mt-4 lg:grid lg:grid-cols-2 lg:gap-x-10">
          <StartRow title="En blanco" text="Pon cada estancia con las medidas que tomes en la obra." onClick={() => start({})}>
            <BlankArt />
          </StartRow>
          <StartRow title="Calcar un plano" text="De una foto, un escaneo o un PDF. Se endereza y los trazos se pegan a las paredes." onClick={() => start({ trace: { file: null } })}>
            <TraceArt />
          </StartRow>
        </ul>
      </section>

      {drawings.length > 0 ? (
        <section aria-labelledby="tus-planos">
          <h2 id="tus-planos" className="section-title">
            Tus planos
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">Guardados en este dispositivo.</p>
          <ul className="mt-4 border-t-2 border-foreground lg:grid lg:grid-cols-2 lg:gap-x-10">
            {drawings.map((drawing) => (
              <SavedRow key={drawing.id} drawing={drawing} onOpen={() => onOpen(drawing)} />
            ))}
          </ul>
        </section>
      ) : null}

      <section aria-labelledby="plantas-hechas">
        <h2 id="plantas-hechas" className="section-title">
          O parte de una planta hecha
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">Le cambias las medidas y las estancias a tu gusto.</p>
        {/* Una sola lámina con las cuatro plantas: marco de tinta y líneas finas, como la hoja del unifilar */}
        <ul className="mt-4 grid grid-cols-2 gap-px overflow-hidden rounded-[6px] border-[1.5px] border-foreground bg-border lg:grid-cols-4">
          {samples.map(({ template, drawing }) => (
            <li key={template.id} className="bg-card">
              <button type="button" onClick={() => start({ template })} className="group flex h-full w-full flex-col text-left transition-colors duration-150 hover:bg-muted focus-visible:outline-offset-[-3px] active:bg-muted">
                <span className="flex h-32 items-center justify-center p-3 sm:h-44 sm:p-5">
                  <PlanThumbnail drawing={drawing} pixels={200} className="h-full w-full" />
                </span>
                <span className="flex flex-col gap-0.5 px-3 pb-3 sm:px-4 sm:pb-4">
                  <span className="text-base leading-snug font-bold text-foreground underline decoration-transparent underline-offset-4 transition-colors duration-150 group-hover:decoration-current">{template.name}</span>
                  <span className="text-sm leading-snug text-muted-foreground">{template.summary}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

/** Una forma de empezar, como derivación del cable: el contacto se cierra al pulsarla. */
function StartRow({ title, text, onClick, children }: { title: string; text: string; onClick: () => void; children: ReactNode }) {
  return (
    <li className="relative">
      <span aria-hidden className="feeder left-0" />
      <button type="button" onClick={onClick} className="circuit-link group flex min-h-24 w-full items-center gap-3 rounded-r-control py-3 pr-2 pl-[9px] text-left transition-colors duration-150 hover:bg-card focus-visible:outline-offset-[-2px] active:bg-card">
        <Contact className="text-primary max-sm:w-10" />
        <span className="min-w-0 flex-1">
          <span className="block text-lg leading-snug font-bold text-foreground underline decoration-transparent underline-offset-4 transition-colors duration-150 group-hover:decoration-current">{title}</span>
          <span className="mt-0.5 block text-[0.9375rem] leading-snug text-pretty text-muted-foreground">{text}</span>
        </span>
        <span className="flex w-20 shrink-0 items-center justify-center max-[24.25rem]:w-16 sm:w-28">{children}</span>
      </button>
    </li>
  );
}

/** Papel cuadriculado con la primera esquina ya marcada. */
const BlankArt = () => (
  <svg viewBox="0 0 112 80" className="w-full" fill="none" aria-hidden focusable="false">
    <path d="M1 1H111V79H1Z" className="fill-card stroke-border" strokeWidth={1.5} />
    <path d="M17 1V79M33 1V79M49 1V79M65 1V79M81 1V79M97 1V79M1 16H111M1 32H111M1 48H111M1 64H111" className="stroke-[var(--grid-line)]" />
    <path d="M33 64V24H81" className="stroke-foreground" strokeWidth={4} />
    <path d="M81 24V64H33" className="stroke-muted-foreground" strokeWidth={1.5} strokeDasharray="4 4" />
    <circle cx={33} cy={24} r={5} className="fill-accent stroke-foreground" strokeWidth={2} />
  </svg>
);

/** Una hoja torcida con un plano, y encima la estancia que se traza. */
const TraceArt = () => (
  <svg viewBox="0 0 160 112" className="w-full" fill="none" aria-hidden focusable="false">
    <g transform="rotate(-7 80 56)">
      <rect x={24} y={10} width={112} height={90} className="fill-card stroke-border" strokeWidth={1.5} />
      <path d="M38 24H122V86H38ZM84 24V86M84 58H122" className="stroke-muted-foreground" strokeWidth={3} />
      <path d="M40 26H82V84H40Z" className="fill-accent/60 stroke-foreground dark:fill-accent/40" strokeWidth={3} />
    </g>
    <circle cx={43} cy={29} r={4.5} className="fill-card stroke-foreground" strokeWidth={2} />
    <circle cx={92} cy={80} r={4.5} className="fill-card stroke-foreground" strokeWidth={2} />
  </svg>
);

const dayFormat = new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "short", year: "numeric" });

function SavedRow({ drawing, onOpen }: { drawing: PlanDrawing; onOpen: () => void }) {
  const [asking, setAsking] = useState(false);
  const edited = new Date(drawing.updatedAt);
  return (
    <li className="border-b border-border py-2">
      <button type="button" onClick={onOpen} className="group flex w-full items-center gap-4 rounded-control text-left transition-colors duration-150 hover:bg-card active:bg-card">
        <span className="flex h-16 w-24 shrink-0 items-center justify-center p-1">
          {drawing.rooms.length > 0 ? <PlanThumbnail drawing={drawing} pixels={96} className="h-full w-full" /> : <span className="text-sm text-muted-foreground">En blanco</span>}
        </span>
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 text-[1.0625rem] leading-snug font-bold break-words text-foreground underline decoration-transparent underline-offset-4 transition-colors duration-150 group-hover:decoration-current">{drawing.name.trim() || "Plano sin nombre"}</span>
          <span className="mt-0.5 block text-sm leading-snug text-muted-foreground">
            {summaryOf(drawing)}
            {Number.isNaN(edited.getTime()) ? null : `, ${dayFormat.format(edited)}`}
          </span>
        </span>
      </button>
      <div className="flex min-h-11 items-center gap-1 pl-[6.5rem] max-[22.4rem]:pl-0">
        {asking ? (
          <>
            <span className="px-2 text-sm font-medium text-foreground">¿Borrarlo?</span>
            <button
              type="button"
              onClick={() => {
                if (!deleteDrawing(drawing.id)) forgetTitleBlock(drawing.id);
              }}
              className="min-h-11 rounded-control px-2.5 text-sm font-semibold text-bad-text hover:bg-bad-soft">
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
