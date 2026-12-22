import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { NormTag } from "@/components/confianza/norm-tag";
import { Reveal } from "@/components/ui/reveal";
import { calculatorsByCategory, categories, type CalculatorCategory } from "@/lib/calculadoras";
import { CalculatorCard } from "./calculator-card";

interface CalculatorGridProps {
  category: CalculatorCategory;
  /** Muestra el título del módulo con enlace a su índice (portada). */
  withHeading?: boolean;
}

/** Rejilla de calculadoras de un módulo, con entrada escalonada. */
export function CalculatorGrid({ category, withHeading = false }: CalculatorGridProps) {
  const info = categories[category];
  const entries = calculatorsByCategory(category);

  return (
    <div>
      {withHeading ? (
        <Reveal className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div className="flex flex-wrap items-center gap-3">
            <h3 className="text-xl font-extrabold tracking-[-0.02em] text-foreground">{info.name}</h3>
            <NormTag>{info.norm}</NormTag>
          </div>
          <Link
            href={info.path}
            className="group flex min-h-12 items-center gap-1.5 rounded-control text-[0.9375rem] font-semibold text-primary-text"
          >
            Ver el módulo
            <ArrowRight aria-hidden className="size-4 transition-transform duration-200 ease-out group-hover:translate-x-1" />
          </Link>
        </Reveal>
      ) : null}
      <ul className="mt-3 grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-3">
        {entries.map((entry, index) => (
          <Reveal as="li" key={entry.slug} delay={Math.min(index, 4) * 60} className="grid min-w-0 grid-cols-[minmax(0,1fr)]">
            <CalculatorCard entry={entry} />
          </Reveal>
        ))}
      </ul>
    </div>
  );
}
