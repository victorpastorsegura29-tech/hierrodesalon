import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { GuideList } from "@/components/guias/guide-page";
import type { GuideEntry } from "@/content/guias/guias";
import { cn } from "@/lib/utils";

/** Una herramienta a la que se suele ir después de la actual. */
export interface NextStep {
  href: string;
  /** Qué se hace allí, con el nombre que ve el instalador: "Saca el presupuesto". */
  label: string;
  /** Una frase con lo que se lleva de esta página a la siguiente. */
  description: string;
}

/**
 * «Siguiente paso»: lo que suele venir después en la obra (del cuadro al
 * presupuesto, de las pruebas al certificado) y, si las hay, las guías del tema.
 * Así ninguna herramienta acaba en un callejón sin salida.
 */
export function NextSteps({ steps, guides = [], className }: { steps: NextStep[]; guides?: GuideEntry[]; className?: string }) {
  return (
    <div className={cn("grid gap-12 lg:gap-16", className)}>
      {steps.length > 0 ? (
        <section aria-labelledby="siguiente-paso">
          <h2 id="siguiente-paso" className="text-xl font-extrabold tracking-[-0.02em] text-foreground">
            Siguiente paso
          </h2>
          <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {steps.map((step) => (
              <li key={step.href}>
                <Link
                  href={step.href}
                  className="group flex h-full flex-col rounded-card border border-border bg-card p-5 transition-colors duration-[120ms] hover:border-foreground/40 hover:bg-muted"
                >
                  <span className="flex items-center justify-between gap-3 text-[1.0625rem] leading-snug font-semibold text-foreground">
                    {step.label}
                    <ArrowRight aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform duration-[120ms] group-hover:translate-x-0.5" />
                  </span>
                  <span className="mt-2 text-sm leading-relaxed text-muted-foreground">{step.description}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {guides.length > 0 ? (
        <section aria-labelledby="guias-relacionadas">
          <h2 id="guias-relacionadas" className="text-xl font-extrabold tracking-[-0.02em] text-foreground">
            Guías relacionadas
          </h2>
          <GuideList items={guides} className="mt-4" />
        </section>
      ) : null}
    </div>
  );
}
