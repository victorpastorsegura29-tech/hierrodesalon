import Link from "next/link";
import { ArrowLeft, ArrowRight, RadioTower, Zap, type LucideIcon } from "lucide-react";
import { NormTag } from "@/components/confianza/norm-tag";
import { Reveal } from "@/components/ui/reveal";
import { calculatorsByCategory, categories, type CalculatorCategory } from "@/lib/calculadoras";
import { cn } from "@/lib/utils";

/** Lo que se enseña de cada tipo de cálculo en el apartado Calculadoras. */
const choices: Record<
  CalculatorCategory,
  { icon: LucideIcon; title: string; shortTitle: string; text: string }
> = {
  electricidad: {
    icon: Zap,
    title: "Cálculos eléctricos",
    shortTitle: "Eléctricos",
    text: "Baja tensión según el REBT: líneas, cuadros, viviendas, recarga y autoconsumo.",
  },
  ict: {
    icon: RadioTower,
    title: "Cálculos de teleco",
    shortTitle: "Teleco",
    text: "Telecomunicaciones según la ICT: señal en tomas, registros, unidades y parabólicas.",
  },
};

const order: readonly CalculatorCategory[] = ["electricidad", "ict"];

function availableIn(category: CalculatorCategory) {
  return calculatorsByCategory(category).filter((entry) => entry.available);
}

/**
 * Las dos puertas del apartado Calculadoras: eléctricos o teleco. Dos
 * tarjetas grandes lado a lado (también en el móvil), con lo que hay dentro
 * de cada una para que se sepa adónde lleva antes de tocar.
 */
export function CategoryChooser() {
  return (
    <ul className="grid grid-cols-2 gap-2.5 sm:gap-4" aria-label="Elige el tipo de cálculo">
      {order.map((category, index) => {
        const info = categories[category];
        const choice = choices[category];
        const entries = availableIn(category);
        return (
          <Reveal as="li" key={category} delay={index * 80} className="grid">
            <Link
              href={info.path}
              className="group relative flex h-full flex-col rounded-card border border-border bg-card p-3.5 transition-[transform,border-color] duration-200 ease-out hover:-translate-y-0.5 hover:border-foreground active:translate-y-0 active:scale-[0.995] sm:p-6"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex size-10 items-center justify-center rounded-control bg-muted text-foreground sm:size-12">
                  <choice.icon aria-hidden className="size-5 sm:size-6" />
                </span>
                <NormTag className="max-sm:hidden">{info.norm}</NormTag>
              </div>
              <h2 className="mt-3 text-[1.0625rem] leading-[1.15] font-extrabold tracking-[-0.02em] text-balance text-foreground sm:mt-5 sm:text-[1.5rem] sm:leading-[1.1]">
                {choice.title}
              </h2>
              <p className="mt-1.5 text-[0.8125rem] leading-snug text-pretty text-muted-foreground sm:mt-2 sm:text-base sm:leading-relaxed">
                {choice.text}
              </p>
              {/* Algunos nombres de lo que hay dentro (en el móvil no caben) */}
              <ul className="mt-4 hidden gap-1.5 sm:grid" aria-label={`Algunas calculadoras de ${choice.shortTitle.toLowerCase()}`}>
                {entries.slice(0, 4).map((entry) => (
                  <li key={entry.slug} className="flex items-baseline gap-2 text-[0.9375rem] text-foreground">
                    <span className="label-instrument w-7 shrink-0 text-muted-foreground">{entry.code}</span>
                    {entry.name}
                  </li>
                ))}
              </ul>
              <span className="mt-auto inline-flex items-center gap-1.5 pt-3.5 text-sm font-semibold whitespace-nowrap text-foreground sm:pt-6 sm:text-[0.9375rem]">
                {/* En el móvil, corto para que quepa en una línea */}
                <span>
                  <span className="max-sm:hidden">Ver los </span>
                  {entries.length} cálculos
                </span>
                <ArrowRight aria-hidden className="size-4 transition-transform duration-200 ease-out group-hover:translate-x-1" />
              </span>
            </Link>
          </Reveal>
        );
      })}
    </ul>
  );
}

/**
 * Selector pequeño arriba de /electricidad y /ict para pasar de un tipo de
 * cálculo al otro sin volver atrás. El tipo abierto va relleno.
 */
export function CategorySwitch({ current }: { current: CalculatorCategory }) {
  return (
    <nav aria-label="Tipo de cálculo" className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <Link
        href="/calculadoras"
        className="-ml-1 flex min-h-12 items-center gap-1 px-1 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
      >
        <ArrowLeft aria-hidden className="size-4 shrink-0" />
        Calculadoras
      </Link>
      <div className="inline-flex rounded-full border border-border bg-card p-1">
        {order.map((category) => {
          const choice = choices[category];
          const active = category === current;
          return (
            <Link
              key={category}
              href={categories[category].path}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex h-10 items-center gap-1.5 rounded-full px-3.5 text-[0.9375rem] font-medium whitespace-nowrap transition-colors active:scale-[0.97] sm:px-4",
                active ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <choice.icon aria-hidden className="size-4 shrink-0" />
              {choice.shortTitle}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
