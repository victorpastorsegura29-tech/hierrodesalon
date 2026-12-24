import Link from "next/link";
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
          <h2 id="siguiente-paso" className="section-title">
            Siguiente paso
          </h2>
          <ul className="mt-4 overflow-hidden rounded-card border border-border bg-card lg:grid lg:auto-cols-fr lg:grid-flow-col">
            {steps.map((step) => (
              <li key={step.href} className="border-b border-border last:border-b-0 lg:border-r lg:border-b-0 lg:last:border-r-0">
                <Link href={step.href} className="group block h-full px-4 py-4 transition-colors duration-150 hover:bg-muted focus-visible:outline-offset-[-2px] active:bg-muted sm:px-5">
                  <span className="block text-[1.0625rem] leading-snug font-bold text-primary-text underline decoration-transparent underline-offset-4 transition-colors duration-150 group-hover:decoration-current">
                    {step.label}
                  </span>
                  <span className="mt-1 block text-[0.9375rem] leading-snug text-pretty text-muted-foreground">{step.description}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {guides.length > 0 ? (
        <section aria-labelledby="guias-relacionadas">
          <h2 id="guias-relacionadas" className="section-title">
            Guías relacionadas
          </h2>
          <GuideList items={guides} className="mt-4" />
        </section>
      ) : null}
    </div>
  );
}
