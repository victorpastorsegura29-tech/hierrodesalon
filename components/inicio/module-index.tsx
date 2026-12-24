import { NormTag } from "@/components/confianza/norm-tag";
import { calculatorsByCategory, categories, type CalculatorCategory } from "@/lib/calculadoras";
import { CalculatorList } from "./calculator-list";
import { CategorySwitch } from "./category-chooser";

/**
 * Índice de un módulo (electricidad o ICT): selector para pasar al otro tipo
 * de cálculo, cabecera y lista de calculadoras.
 */
export function ModuleIndex({ category, title }: { category: CalculatorCategory; title: string }) {
  const info = categories[category];
  return (
    <div className="mx-auto max-w-6xl px-4 pt-4 pb-16 sm:px-6 sm:pt-8 sm:pb-20 lg:pt-10">
      <CategorySwitch current={category} />
      <header className="mt-4 max-w-3xl sm:mt-6">
        <h1 className="page-title">
          {title}
        </h1>
        <p className="mt-3 text-base leading-relaxed text-pretty text-muted-foreground sm:text-lg">{info.description}</p>
        <NormTag className="mt-4">{info.norm}</NormTag>
      </header>
      <div className="mt-8">
        <h2 className="sr-only">Lista de calculadoras</h2>
        <CalculatorList entries={calculatorsByCategory(category)} />
      </div>
    </div>
  );
}
