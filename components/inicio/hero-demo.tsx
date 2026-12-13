"use client";

import { useEffect, useRef, useState } from "react";
import * as m from "motion/react-m";
import { LimitGauge } from "@/components/calculadora/limit-gauge";
import { StatusLight } from "@/components/calculadora/status-light";
import { useCountUp } from "@/components/calculadora/use-count-up";
import { formatNumber } from "@/lib/formato";
import { cn } from "@/lib/utils";
import { demo } from "./demo-data";

// Lo que "se escribe solo" en cada campo, tal como lo teclearía un instalador.
const fields = [
  { label: "Potencia", unit: "W", text: "3000" },
  { label: "Longitud", unit: "m", text: "25" },
  { label: "Sección", unit: "mm²", text: "2,5" },
] as const;

type Phase = "typing" | "counting" | "done";

interface DemoState {
  phase: Phase;
  /** Campo que se está escribiendo (-1 = ninguno). */
  active: number;
  /** Caracteres ya escritos en cada campo. */
  typed: number[];
}

const finalState: DemoState = { phase: "done", active: -1, typed: fields.map((field) => field.text.length) };

/**
 * Demostración en bucle de la portada: los campos se rellenan solos, el
 * resultado sube con un contador y el semáforo pasa a verde.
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
      await wait(3400); // primero se enseña el resultado final
      while (!cancelled) {
        await waitUntilVisible();
        if (cancelled) return;

        const typed = fields.map(() => 0);
        setState({ phase: "typing", active: 0, typed: [...typed] });
        await wait(700);

        for (let index = 0; index < fields.length && !cancelled; index += 1) {
          setState({ phase: "typing", active: index, typed: [...typed] });
          await wait(260);
          for (let char = 1; char <= fields[index].text.length && !cancelled; char += 1) {
            typed[index] = char;
            setState({ phase: "typing", active: index, typed: [...typed] });
            await wait(110);
          }
          await wait(280);
        }
        if (cancelled) return;

        setState({ phase: "counting", active: -1, typed: [...typed] });
        await wait(950);
        if (cancelled) return;

        setState({ phase: "done", active: -1, typed: [...typed] });
        await wait(5200);
      }
    };
    void run();

    return () => {
      cancelled = true;
      observer.disconnect();
      timers.forEach(clearTimeout);
    };
  }, []);

  const hasResult = state.phase !== "typing";
  const percent = useCountUp(hasResult ? demo.dropPercent : 0, hasResult ? 900 : 0);
  const volts = useCountUp(hasResult ? demo.dropV : 0, hasResult ? 900 : 0);
  const done = state.phase === "done";

  return (
    <div ref={rootRef} className={className}>
      <p className="sr-only">
        Demostración: con una potencia de 3.000 W, 25 m de longitud y 2,5 mm² de sección, la caída de tensión es del{" "}
        {formatNumber(demo.dropPercent, 2)} % y cumple el límite del {demo.limitPercent} %.
      </p>

      <div aria-hidden className="overflow-hidden rounded-card border border-border bg-card shadow-raised">
        {/* Cabecera de la tarjeta, como la carátula de un instrumento */}
        <div className="flex items-center justify-between gap-3 border-b border-border bg-muted px-4 py-3">
          <p className="text-[0.9375rem] font-semibold text-foreground">Caída de tensión</p>
          <p className="label-instrument text-muted-foreground">{demo.norm}</p>
        </div>

        <div className="grid gap-2.5 p-4">
          <p className="label-instrument text-muted-foreground">Monofásica 230 V · cobre · PVC</p>
          {fields.map((field, index) => {
            const isActive = state.active === index;
            return (
              <div key={field.label} className="grid grid-cols-[5.25rem_minmax(0,1fr)] items-center gap-2">
                <span className="text-sm font-medium text-muted-foreground">{field.label}</span>
                <span
                  className={cn(
                    "flex h-11 items-center justify-between rounded-control border-[1.5px] bg-card px-3 font-mono transition-[border-color,box-shadow] duration-200",
                    isActive ? "border-primary ring-3 ring-primary/25" : "border-input",
                  )}
                >
                  <span className="text-base font-medium text-foreground">
                    {field.text.slice(0, state.typed[index])}
                    {isActive ? <span className="demo-caret ml-px inline-block h-5 w-0.5 translate-y-1 bg-primary" /> : null}
                  </span>
                  <span className="text-sm text-muted-foreground">{field.unit}</span>
                </span>
              </div>
            );
          })}
        </div>

        {/* Resultado */}
        <div className="border-t border-border p-4">
          <div className="flex items-end justify-between gap-3">
            <div>
              <p className="label-instrument text-muted-foreground">Resultado</p>
              <p
                className={cn(
                  "mt-1 font-mono text-[2.5rem] leading-none font-bold tracking-tight transition-opacity duration-300",
                  hasResult ? "text-foreground opacity-100" : "opacity-25",
                )}
              >
                {formatNumber(percent, 2)}
                <span className="ml-1.5 text-xl text-muted-foreground">%</span>
              </p>
            </div>
            <m.div
              initial={false}
              animate={done ? { scale: [1, 1.09, 1] } : { scale: 1 }}
              transition={{ duration: 0.45, ease: "easeOut" }}
            >
              <StatusLight status={done ? "cumple" : null} />
            </m.div>
          </div>

          <LimitGauge
            className="mt-4"
            value={percent}
            limit={demo.limitPercent}
            unit="%"
            decimals={2}
            status={done ? "cumple" : "informativo"}
          />

          <p className="mt-3 font-mono text-sm text-muted-foreground">
            e = <span className="font-semibold text-foreground">{formatNumber(volts, 1)} V</span> · γ = {demo.conductivity} m/(Ω·mm²)
          </p>
        </div>
      </div>
    </div>
  );
}
