"use client";

import { useId, useState } from "react";
import { ChevronDown } from "lucide-react";
import type { CalcStep } from "@/lib/calc/tipos";
import { cn } from "@/lib/utils";

/**
 * Desplegable "Ver cálculo paso a paso": fórmula, valores sustituidos y
 * resultado de cada paso, para que el instalador pueda comprobar el cálculo.
 */
export function Steps({ steps }: { steps: CalcStep[] }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  if (steps.length === 0) return null;

  return (
    <div className="border-t border-border">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((value) => !value)}
        className="flex min-h-14 w-full items-center justify-between gap-3 px-4 text-left text-[0.9375rem] font-semibold text-primary-text transition-colors hover:bg-muted lg:px-6"
      >
        {open ? "Ocultar cálculo paso a paso" : "Ver cálculo paso a paso"}
        <ChevronDown
          aria-hidden
          className={cn("size-5 shrink-0 transition-transform duration-300", open && "rotate-180")}
        />
      </button>

      {/* Animación de altura con rejilla 0fr → 1fr */}
      <div
        id={id}
        inert={!open}
        className={cn(
          "grid transition-[grid-template-rows] duration-300 ease-out",
          open ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
        )}
      >
        <div className="overflow-hidden">
          <ol className="grid gap-4 px-4 pt-1 pb-5 lg:px-6">
            {steps.map((step, index) => (
              <li key={index} className="grid grid-cols-[1.75rem_minmax(0,1fr)] gap-x-2">
                <span
                  aria-hidden
                  className="flex size-6 items-center justify-center rounded-full bg-primary-soft font-mono text-xs font-bold text-primary-text"
                >
                  {index + 1}
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-medium text-foreground">{step.title}</p>
                  <div className="mt-1.5 overflow-x-auto rounded-control bg-muted px-3 py-2.5 font-mono text-[0.8125rem] leading-relaxed">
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
