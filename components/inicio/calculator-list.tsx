import { ViewTransition } from "react";
import { CircuitList } from "@/components/esquemas/circuit-list";
import { calculatorPath, type CalculatorEntry } from "@/lib/calculadoras";

/** Nombre compartido entre la lista y la cabecera de la página, para que el título viaje de una a otra. */
export function calculatorTransitionName(entry: Pick<CalculatorEntry, "slug">): string {
  return `calc-title-${entry.slug}`;
}

/**
 * Calculadoras en lista: nombre, qué calcula y la norma que aplica. Las que
 * aún no están publicadas salen apagadas, con «Próximamente».
 */
export function CalculatorList({ entries, className }: { entries: CalculatorEntry[]; className?: string }) {
  return (
    <CircuitList
      className={className}
      items={entries.map((entry) => ({
        key: entry.slug,
        href: entry.available ? calculatorPath(entry) : undefined,
        title: entry.available ? (
          <ViewTransition name={calculatorTransitionName(entry)} share="calc-morph" default="none">
            <h3 className="w-fit max-w-full font-sans tracking-normal">{entry.name}</h3>
          </ViewTransition>
        ) : (
          <h3 className="font-sans tracking-normal">{entry.name}</h3>
        ),
        text: entry.description,
        meta: entry.available ? entry.norm : `Próximamente (${entry.norm})`,
      }))}
    />
  );
}
