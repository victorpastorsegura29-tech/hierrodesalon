"use client";

import { useEffect, useState } from "react";
import { pulseLogoContact } from "@/components/layout/logo-contact";
import { Card } from "@/components/ui/card";
import type { Check } from "@/lib/cuadro/comprobar";
import type { EditorMessage } from "@/lib/cuadro/editor";
import { VERDICT_LABELS, type Tally, type Verdict } from "@/lib/cuadro/veredicto";
import { cn } from "@/lib/utils";
import { flatOnMobile } from "./estilos";

const STAMP_CLASS: Record<Verdict, string> = {
  "por-empezar": "border-dashed border-on-display-muted/60 text-on-display-muted",
  "sin-cablear": "border-dashed border-on-display-muted/60 text-on-display-muted",
  "faltan-cables": "border-dashed border-on-display-muted/60 text-on-display-muted",
  "con-fallos": "border-current text-bad-text",
  "con-avisos": "border-current text-warn-text",
  "sin-fallos": "border-current text-ok-text",
};

/** Icono de cada veredicto: visto, exclamación, aspa o un cable a medio poner. */
const STAMP_ICON: Record<Verdict, string> = {
  "por-empezar": "M9 6l6 6-6 6",
  "sin-cablear": "M5 12h4M15 12h4",
  "faltan-cables": "M5 12h4M15 12h4",
  "con-fallos": "M6 6l12 12M18 6L6 18",
  "con-avisos": "M12 5v9M12 19h.01",
  "sin-fallos": "M5 12.5l4.5 4.5L19 7.5",
};

interface Gesture {
  signature: string;
  verdict: Verdict;
  trace: number;
  stamp: number;
}

/**
 * Cuenta los cambios del resultado para lanzar el gesto de la casa: la línea
 * flúor que recorre la pantalla (`trace`) y el sello que cae si cambia el
 * veredicto (`stamp`). Con lo que ya trae la página no se anima nada.
 */
function useGesture(signature: string, verdict: Verdict): Gesture {
  const [state, setState] = useState<Gesture>({ signature, verdict, trace: 0, stamp: 0 });
  // Se ajusta durante el render para que la animación salga en el mismo pintado
  if (state.signature !== signature) {
    const next: Gesture = { signature, verdict, trace: state.trace + 1, stamp: verdict !== state.verdict ? state.stamp + 1 : state.stamp };
    setState(next);
    return next;
  }
  return state;
}

interface StatusDisplayProps {
  /** Nombre del cuadro. */
  name: string;
  /** Lo que sale de la instalación: «Vivienda de 85 m² · electrificación básica». */
  title: string;
  wireCount: number;
  powered: number;
  circuits: number;
  /** Cables que faltan según la guía. */
  missing: number;
  tally: Tally;
  /** Qué hacer ahora. */
  hint: string;
  /** Lo último que ha pasado. */
  message: EditorMessage | null;
}

/**
 * Pantalla del cuadro, como la de un instrumento: el veredicto en un sello,
 * cuántos circuitos tienen tensión y qué toca hacer ahora.
 */
export function StatusDisplay({ name, title, wireCount, powered, circuits, missing, tally, hint, message }: StatusDisplayProps) {
  const gesture = useGesture(`${tally.verdict}|${powered}|${circuits}`, tally.verdict);
  // Cuando el cuadro queda sin fallos, el contacto del logo de la cabecera se cierra un momento
  useEffect(() => {
    if (gesture.stamp > 0 && gesture.verdict === "sin-fallos") pulseLogoContact(900);
  }, [gesture.stamp, gesture.verdict]);
  /** Tiene un nombre puesto a mano, no el que sale de la instalación. */
  const named = !title.startsWith(name);
  const landing = gesture.stamp > 0;
  const firm = tally.verdict === "con-fallos" || tally.verdict === "con-avisos" || tally.verdict === "sin-fallos";

  return (
    <div data-theme="dark" className="screen-corners relative overflow-hidden rounded-card bg-display px-4 py-3.5 text-on-display sm:px-5 sm:py-4">
      <span key={gesture.trace} aria-hidden className={cn("display-trace", gesture.trace > 0 && "is-running")} />
      <div className={cn("flex flex-wrap items-start justify-between gap-x-4 gap-y-2 pr-4", !named && "max-sm:items-center max-sm:min-[24rem]:flex-nowrap in-data-obra:flex-wrap!")}>
        <div className="min-w-0">
          {/* En el móvil no se repite el nombre si es el de la instalación; uno puesto a mano sí, que en la lista puede no caber */}
          <p className="label-instrument text-on-display-muted max-sm:hidden">Cuadro</p>
          <h2 className={cn("panel-title mt-0.5 break-words text-on-display", !named && "max-sm:sr-only")}>{name}</h2>
          <p className={cn("mt-0.5 text-sm leading-snug text-on-display-muted max-sm:mt-0", title === name && "sm:hidden")}>{title}</p>
        </div>
        <span
          key={gesture.stamp}
          className={cn(
            "stamp inline-flex items-center gap-[7px] rounded-tag border-2 py-2 pr-2.5 pl-[9px] font-mono text-[0.78125rem] leading-none font-bold tracking-[0.14em] whitespace-nowrap uppercase",
            STAMP_CLASS[tally.verdict],
            landing && firm && "stamp-land",
            landing && tally.verdict === "con-fallos" && "stamp-shake",
          )}
        >
          <svg viewBox="0 0 24 24" aria-hidden className="size-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round">
            <path d={STAMP_ICON[tally.verdict]} />
          </svg>
          {VERDICT_LABELS[tally.verdict]}
        </span>
      </div>
      <p className="mt-2.5 font-mono text-[0.8125rem] tracking-wide text-on-display">
        {tally.verdict === "por-empezar" ? (
          <>
            {circuits} {circuits === 1 ? "circuito" : "circuitos"} por cablear<span className="text-on-display-muted"> · la llegada y el IGA ya están puestos</span>
          </>
        ) : (
          <>
            {wireCount} {wireCount === 1 ? "cable" : "cables"} · {powered} de {circuits} {circuits === 1 ? "circuito" : "circuitos"} con tensión
            {missing > 0 ? <span className="text-on-display-muted"> · {missing === 1 ? "falta 1 cable" : `faltan ${missing} cables`}</span> : null}
          </>
        )}
      </p>
      <p aria-live="polite" className="mt-2.5 border-t border-display-line pt-2.5 text-[0.9375rem] leading-relaxed text-on-display">
        {hint}
      </p>
      {message ? (
        <p role="status" className={cn("mt-2 text-[0.9375rem] leading-relaxed font-medium", message.tone === "err" ? "text-bad-text" : message.tone === "ok" ? "text-ok-text" : "text-on-display-muted")}>
          {message.text}
        </p>
      ) : null}
    </div>
  );
}

const DOT: Record<"err" | "pending" | "warn" | "ok", string> = {
  err: "bg-bad",
  pending: "border-2 border-muted-foreground bg-transparent",
  warn: "rounded-[2px] bg-warn",
  ok: "bg-ok",
};

const kindOf = (check: Check) => (check.pending ? "pending" : check.level);
const SR_PREFIX = { err: "Fallo: ", pending: "Falta: ", warn: "Aviso: ", ok: "Bien: " } as const;

function CheckItem({ check }: { check: Check }) {
  const kind = kindOf(check);
  return (
    <li className="grid grid-cols-[1rem_minmax(0,1fr)] gap-2 border-t border-border py-2 text-[0.9375rem]">
      <span aria-hidden className={cn("mt-1.5 size-2.5 rounded-full", DOT[kind])} />
      <div>
        <span className="sr-only">{SR_PREFIX[kind]}</span>
        <b className="font-semibold text-foreground">{check.title}</b>
        <span className="block text-sm text-muted-foreground">{check.text}</span>
      </div>
    </li>
  );
}

/** En el móvil, sin caja: una línea de tinta la separa del cuadro. */
const checksCard = cn(flatOnMobile, "min-w-0 p-4 sm:p-5 max-sm:mt-3 max-sm:border-t-2 max-sm:border-foreground max-sm:pt-4");

/** Lo que dice la comprobación: primero lo que hay que arreglar o cablear; lo que está bien, recogido. */
export function ChecksCard({ checks, tally }: { checks: readonly Check[]; tally: Tally }) {
  const open = checks.filter((check) => check.level !== "ok" || check.pending);
  const fine = checks.filter((check) => check.level === "ok" && !check.pending);
  // Sin empezar no hay nada que comprobar: una lista de lo que falta parecería un cuadro mal hecho
  if (tally.verdict === "por-empezar") {
    return (
      <Card className={checksCard}>
        <h2 className="panel-title">Comprobación</h2>
        <p className="mt-1 text-[0.9375rem] leading-relaxed text-muted-foreground">
          Empieza a cablear y aquí sale lo que falta y lo que esté mal puesto: el cableado, el reparto en diferenciales, los calibres de la tabla 1 de la ITC-BT-25 y los colores.
        </p>
      </Card>
    );
  }
  return (
    <Card className={checksCard}>
      <h2 className="panel-title">Comprobación</h2>
      <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[0.9375rem]">
        <span className="text-bad-text">
          <b className="text-lg">{tally.failures}</b> {tally.failures === 1 ? "fallo" : "fallos"}
        </span>
        {tally.pending > 0 ? (
          <span className="text-foreground">
            <b className="text-lg">{tally.pending}</b> por cablear
          </span>
        ) : null}
        <span className="text-warn-text">
          <b className="text-lg">{tally.warnings}</b> {tally.warnings === 1 ? "aviso" : "avisos"}
        </span>
        <span className="text-ok-text">
          <b className="text-lg">{tally.fine}</b> bien
        </span>
      </p>
      {open.length > 0 ? (
        <ul className="mt-2">
          {open.map((check, index) => (
            <CheckItem key={`${check.title}-${index}`} check={check} />
          ))}
        </ul>
      ) : (
        <p className="mt-2 border-t border-border pt-3 text-[0.9375rem] text-foreground">Nada que arreglar: el cableado, las protecciones y los colores están bien.</p>
      )}
      {fine.length > 0 ? (
        <details className="mt-1 border-t border-border pt-1" open={open.length === 0}>
          <summary className="flex min-h-11 cursor-pointer items-center text-[0.9375rem] font-semibold text-foreground">
            {fine.length === 1 ? "1 comprobación bien" : `${fine.length} comprobaciones bien`}
          </summary>
          <ul>
            {fine.map((check, index) => (
              <CheckItem key={`${check.title}-${index}`} check={check} />
            ))}
          </ul>
        </details>
      ) : null}
      <p className="mt-3 text-sm text-muted-foreground">
        Se comprueban el cableado, el reparto en diferenciales, los calibres de la tabla 1 de la ITC-BT-25 y los colores. No sustituye a las verificaciones de la instalación.
      </p>
    </Card>
  );
}
