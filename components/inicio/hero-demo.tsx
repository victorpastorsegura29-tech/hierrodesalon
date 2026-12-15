"use client";

import { useEffect, useRef, useState } from "react";
import { LimitGauge } from "@/components/calculadora/limit-gauge";
import { StatusStamp } from "@/components/calculadora/status-stamp";
import { useCountUp } from "@/components/calculadora/use-count-up";
import { useResultGesture } from "@/components/calculadora/use-result-gesture";
import { formatCompact, formatNumber } from "@/lib/formato";
import { cn } from "@/lib/utils";
import { demo } from "./demo-data";

// Lo que "se escribe solo" en cada campo, tal como lo teclearía un instalador.
const fields = [
  { label: "Potencia", unit: "W", text: "3000" },
  { label: "Longitud", unit: "m", text: "25" },
] as const;

// Secciones del selector; la demostración acaba en la del ejemplo (2,5 mm²).
const sections = [1.5, 2.5, 4, 6];
const DEMO_SECTION_INDEX = Math.max(0, sections.indexOf(demo.sectionMm2));

type Phase = "typing" | "done";

interface DemoState {
  phase: Phase;
  /** Campo que se está escribiendo (-1 = ninguno). */
  active: number;
  /** Caracteres ya escritos en cada campo. */
  typed: number[];
  /** Opción elegida en el selector de sección. */
  section: number;
  /** Vuelta de la demostración: cambia cada vez que sale el resultado. */
  round: number;
}

const finalState: DemoState = {
  phase: "done",
  active: -1,
  typed: fields.map((field) => field.text.length),
  section: DEMO_SECTION_INDEX,
  round: 0,
};

/**
 * Demostración en bucle de la portada, como en la lámina: formulario claro
 * arriba y pantalla oscura abajo. Los campos se rellenan solos, la pastilla
 * del selector se desliza hasta la sección y el resultado sale con el gesto de
 * la casa: la línea flúor recorre la pantalla, la cifra cuenta, la barra se
 * llena y el sello CUMPLE cae.
 *
 * Es decorativa (los lectores de pantalla reciben una descripción breve) y se
 * detiene si no está a la vista o si el usuario tiene reducido el movimiento:
 * en ese caso se queda fija en el resultado final.
 */
export function HeroDemo({ className }: { className?: string }) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const visibleRef = useRef(true);
  const [state, setState] = useState<DemoState>(finalState);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    let cancelled = false;
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const wait = (ms: number) =>
      new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          timers.delete(timer);
          resolve();
        }, ms);
        timers.add(timer);
      });
    // Espera mientras la demostración no se vea (otra pestaña o fuera de pantalla).
    const waitUntilVisible = async () => {
      while (!cancelled && (!visibleRef.current || document.hidden)) await wait(600);
    };

    const observer = new IntersectionObserver(
      (entries) => {
        visibleRef.current = entries.some((entry) => entry.isIntersecting);
      },
      { threshold: 0.3 },
    );
    if (rootRef.current) observer.observe(rootRef.current);

    const run = async () => {
      let round = 0;
      await wait(3400); // primero se enseña el resultado final
      while (!cancelled) {
        await waitUntilVisible();
        if (cancelled) return;

        const typed = fields.map(() => 0);
        setState({ phase: "typing", active: 0, typed: [...typed], section: 0, round });
        await wait(700);

        for (let index = 0; index < fields.length && !cancelled; index += 1) {
          setState({ phase: "typing", active: index, typed: [...typed], section: 0, round });
          await wait(260);
          for (let char = 1; char <= fields[index].text.length && !cancelled; char += 1) {
            typed[index] = char;
            setState({ phase: "typing", active: index, typed: [...typed], section: 0, round });
            await wait(110);
          }
          await wait(280);
        }
        if (cancelled) return;

        // La pastilla se desliza hasta la sección del ejemplo
        setState({ phase: "typing", active: -1, typed: [...typed], section: DEMO_SECTION_INDEX, round });
        await wait(520);
        if (cancelled) return;

        round += 1;
        setState({ phase: "done", active: -1, typed: [...typed], section: DEMO_SECTION_INDEX, round });
        await wait(5600);
      }
    };
    void run();

    return () => {
      cancelled = true;
      observer.disconnect();
      timers.forEach(clearTimeout);
    };
  }, []);

  const done = state.phase === "done";
  const percent = useCountUp(done ? demo.dropPercent : 0);
  const volts = useCountUp(done ? demo.dropV : 0);
  const gesture = useResultGesture(done ? `resultado-${state.round}` : "", done ? "cumple" : null);
  // En la primera vuelta el sello ya está puesto; en las siguientes cae.
  const stampLanding = gesture.stampRun > 0;

  return (
    <div ref={rootRef} className={className}>
      <p className="sr-only">
        Demostración: con una potencia de 3.000 W, 25 m de longitud y 2,5 mm² de sección, la caída de tensión es del{" "}
        {formatNumber(demo.dropPercent, 2)} % y cumple el límite del {demo.limitPercent} %.
      </p>

      <div aria-hidden className="overflow-hidden rounded-card border border-border bg-card">
        {/* Formulario claro */}
        <div className="grid gap-3.5 px-[18px] pt-[18px] pb-5">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1.5">
            <p className="text-display text-[1.0625rem] leading-tight font-bold tracking-[-0.01em] text-foreground [font-stretch:92%]">
              Caída de tensión
            </p>
            <p className="label-instrument text-muted-foreground">Monofásica {demo.voltageV} V · cobre · PVC</p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            {fields.map((field, index) => {
              const isActive = state.active === index;
              return (
                <div key={field.label} className="min-w-0">
                  <p className="mb-[7px] text-[0.8125rem] leading-none font-medium text-foreground">{field.label}</p>
                  <span
                    className={cn(
                      "flex h-12 items-center justify-between rounded-control border-[1.5px] bg-card px-3 font-mono transition-[border-color,box-shadow] duration-[120ms]",
                      isActive ? "border-foreground ring-3 ring-accent" : "border-input",
                    )}
                  >
                    <span className="text-[1.0625rem] font-semibold text-foreground">
                      {field.text.slice(0, state.typed[index])}
                      {isActive ? <span className="demo-caret ml-px inline-block h-5 w-0.5 translate-y-1 bg-foreground" /> : null}
                    </span>
                    <span className="text-[0.8125rem] font-medium text-muted-foreground">{field.unit}</span>
                  </span>
                </div>
              );
            })}
          </div>

          <div>
            <p className="mb-[7px] text-[0.8125rem] leading-none font-medium text-foreground">Sección</p>
            <div className="relative grid grid-cols-4 rounded-control border-[1.5px] border-input bg-card p-[3px]">
              {/* Pastilla de tinta que se desliza hasta la opción elegida */}
              <span
                className="absolute top-[3px] bottom-[3px] left-[3px] w-[calc((100%-6px)/4)] rounded-thumb bg-primary transition-transform duration-200 ease-out"
                style={{ transform: `translateX(${state.section * 100}%)` }}
              />
              {sections.map((section, index) => (
                <span
                  key={section}
                  className={cn(
                    "relative z-10 flex h-10 items-baseline justify-center gap-0.5 pt-[11px] font-mono text-[0.9375rem] font-semibold transition-colors duration-200",
                    state.section === index ? "text-primary-foreground" : "text-foreground",
                  )}
                >
                  {formatCompact(section)}
                  <small className="text-[0.625rem] font-medium opacity-65">mm²</small>
                </span>
              ))}
            </div>
          </div>
        </div>

        {/* Pantalla oscura del resultado */}
        <div
          data-theme="dark"
          className="screen-corners relative overflow-hidden border-t border-display-line bg-display px-5 pt-5 pb-[18px] text-on-display"
        >
          <span key={gesture.traceRun} className={cn("display-trace", gesture.traceRun > 0 && "is-running")} />
          <p className="label-instrument text-on-display-muted">Caída de tensión · {demo.norm}</p>

          <div className="mt-3.5 mb-4 flex min-h-[3.75rem] items-end justify-between gap-3">
            <p
              className={cn(
                "font-mono text-[3.25rem] leading-[0.9] font-bold tracking-[-0.045em] transition-opacity duration-200 sm:text-[3.875rem]",
                done ? "opacity-100" : "opacity-30",
              )}
            >
              {formatNumber(percent, 2)}
              <small className="ml-1.5 text-[1.375rem] font-medium tracking-normal text-on-display-muted">%</small>
            </p>
            <span className="mb-1">
              {done ? <StatusStamp key={gesture.stampRun} status="cumple" landing={stampLanding} /> : null}
            </span>
          </div>

          <LimitGauge
            value={percent}
            limit={demo.limitPercent}
            unit="%"
            decimals={2}
            status={done ? "cumple" : "informativo"}
          />

          {/* Otras cifras, unidas por una línea de puntos */}
          <dl className="mt-4 grid gap-2 font-mono text-[0.8125rem] leading-tight">
            {[
              ["Caída en voltios", done ? `${formatNumber(volts, 1)} V` : "— V"],
              ["Tensión al final de la línea", done ? `${formatNumber(demo.voltageV - volts, 1)} V` : "— V"],
            ].map(([label, value]) => (
              <div key={label} className="flex items-baseline gap-2">
                <dt className="flex min-w-0 flex-1 items-baseline gap-2 text-on-display-muted">
                  <span className="min-w-0">{label}</span>
                  <span className="min-w-4 flex-1 -translate-y-[3px] border-b border-dotted border-on-display/30" />
                </dt>
                <dd className="shrink-0 font-semibold">{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </div>
  );
}
