import { NormTag } from "@/components/confianza/norm-tag";
import { categories, type CalculatorCategory } from "@/lib/calculadoras";
import { CalculatorGrid } from "./calculator-grid";
import { CategorySwitch } from "./category-chooser";

/**
 * Índice de un módulo (electricidad o ICT): selector para pasar al otro tipo
 * de cálculo, cabecera y rejilla de calculadoras.
 */
export function ModuleIndex({ category, title }: { category: CalculatorCategory; title: string }) {
  const info = categories[category];
  return (
    <div className="mx-auto max-w-6xl px-4 pt-4 pb-16 sm:px-6 sm:pt-8 sm:pb-20 lg:pt-10">
      <CategorySwitch current={category} />
      <header className="mt-4 max-w-3xl sm:mt-6">
        <NormTag>{info.norm}</NormTag>
        <h1 className="mt-4 text-[clamp(2rem,4vw,3rem)] leading-[1.02] font-extrabold text-balance text-foreground">
          {title}
        </h1>
        <p className="mt-3 text-base leading-relaxed text-pretty text-muted-foreground sm:text-lg">{info.description}</p>
      </header>
      <div className="mt-8">
        <CalculatorGrid category={category} />
      </div>
    </div>
  );
}
