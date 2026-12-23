"use client";

import { useId, useState } from "react";
import { ChevronDown } from "lucide-react";
import type { CalcStep } from "@/lib/calc/tipos";
import { cn } from "@/lib/utils";

/**
 * Desplegable "Ver cálculo paso a paso": fórmula, valores sustituidos y
 * resultado de cada paso, en bloque monoespaciado, para que el instalador
 * pueda comprobar el cálculo. Se abre en 280 ms (altura con rejilla de 0fr a
 * 1fr), el contenido funde 80 ms después y la flecha gira.
 */
export function Steps({ steps, className }: { steps: CalcStep[]; className?: string }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  if (steps.length === 0) return null;

  return (
    <div className={className}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((value) => !value)}
        className="flex min-h-14 w-full items-center justify-between gap-3 px-4 text-left text-[0.9375rem] font-semibold text-foreground transition-colors duration-[120ms] hover:bg-muted lg:px-6"
      >
        {open ? "Ocultar cálculo paso a paso" : "Ver cálculo paso a paso"}
        <ChevronDown
          aria-hidden
          className={cn("size-5 shrink-0 transition-transform duration-[280ms] ease-io", open && "rotate-180")}
        />
      </button>

      <div
        id={id}
        inert={!open}
        className={cn(
          "grid transition-[grid-template-rows] duration-[280ms] ease-io",
          open ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
        )}
      >
        <div className="overflow-hidden">
          <ol
            className={cn(
              "grid gap-4 px-4 pt-1 pb-5 transition-opacity lg:px-6",
              open ? "opacity-100 delay-[80ms] duration-200" : "opacity-0 duration-100",
            )}
          >
            {steps.map((step, index) => (
              <li key={index} className="grid grid-cols-[2rem_minmax(0,1fr)] gap-x-2.5">
                {/* Número del paso, como una etiqueta de cuadro */}
                <span
                  aria-hidden
                  className="flex h-6 items-center justify-center rounded-tag border border-input font-mono text-[0.6875rem] font-semibold tracking-[0.06em] text-foreground"
                >
                  {String(index + 1).padStart(2, "0")}
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-medium text-foreground">{step.title}</p>
                  <div tabIndex={0} role="group" aria-label={step.title} className="mt-1.5 overflow-x-auto rounded-control border border-border bg-background px-3.5 py-3 font-mono text-[0.8125rem] leading-[1.7]">
                    <p className="whitespace-nowrap text-muted-foreground">{step.formula}</p>
                    <p className="whitespace-nowrap text-foreground">{step.substitution}</p>
                    <p className="whitespace-nowrap font-bold text-foreground">= {step.result}</p>
                  </div>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </div>
  );
}
