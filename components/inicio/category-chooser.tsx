import Link from "next/link";
import { ArrowLeft, RadioTower, Zap, type LucideIcon } from "lucide-react";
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
    text: "Baja tensión según el REBT: líneas, cuadros, tierra, viviendas, recarga y autoconsumo.",
  },
  ict: {
    icon: RadioTower,
    title: "Cálculos de teleco",
    shortTitle: "Teleco",
    text: "Telecomunicaciones según la ICT: señal en tomas, canalizaciones, fibra y parabólicas.",
  },
};

const order: readonly CalculatorCategory[] = ["electricidad", "ict"];

function availableIn(category: CalculatorCategory) {
  return calculatorsByCategory(category).filter((entry) => entry.available);
}

/**
 * Las dos puertas del apartado Calculadoras: eléctricos o teleco, en un mismo
 * recuadro partido por la mitad, también en el móvil.
 */
export function CategoryChooser() {
  return (
    <ul className="grid grid-cols-2 divide-x divide-border overflow-hidden rounded-card border border-border bg-card" aria-label="Elige el tipo de cálculo">
      {order.map((category) => {
        const choice = choices[category];
        return (
          <li key={category}>
            <Link
              href={categories[category].path}
              className="group block h-full px-4 py-4 transition-colors duration-150 hover:bg-muted focus-visible:outline-offset-[-2px] active:bg-muted sm:px-6 sm:py-5"
            >
              <h2 className="text-[1.625rem] leading-none font-extrabold text-balance text-foreground underline decoration-transparent decoration-2 underline-offset-4 transition-colors duration-150 group-hover:decoration-current sm:text-[2rem]">
                {choice.title}
              </h2>
              <p className="mt-2 text-[0.9375rem] leading-snug text-pretty text-muted-foreground max-sm:hidden">{choice.text}</p>
              <p className="mt-2 text-[0.9375rem] font-semibold text-primary-text">{availableIn(category).length} calculadoras</p>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Selector pequeño arriba de /electricidad y /ict para pasar de un tipo de
 * cálculo al otro sin volver atrás. El tipo abierto va marcado como en los selectores de los formularios.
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
      <div className="inline-flex rounded-control border-[1.5px] border-input bg-card p-[3px]">
        {order.map((category) => {
          const choice = choices[category];
          const active = category === current;
          return (
            <Link
              key={category}
              href={categories[category].path}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex h-11 items-center gap-1.5 rounded-thumb border-2 px-3.5 text-[0.9375rem] font-medium whitespace-nowrap transition-colors sm:px-4",
                active ? "border-primary bg-primary-soft font-bold text-foreground" : "border-transparent text-foreground hover:bg-muted",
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
