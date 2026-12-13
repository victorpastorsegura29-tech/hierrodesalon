import { NormTag } from "@/components/confianza/norm-tag";
import { categories, type CalculatorCategory } from "@/lib/calculadoras";
import { CalculatorGrid } from "./calculator-grid";

/** Índice de un módulo (electricidad o ICT): cabecera y rejilla de calculadoras. */
export function ModuleIndex({ category, title }: { category: CalculatorCategory; title: string }) {
  const info = categories[category];
  return (
    <div className="mx-auto max-w-6xl px-4 pt-10 pb-20 sm:px-6 lg:pt-14">
      <header className="max-w-3xl">
        <NormTag>{info.norm}</NormTag>
        <h1 className="mt-4 text-[2rem] leading-tight font-extrabold tracking-tight text-balance text-foreground sm:text-5xl">
          {title}
        </h1>
        <p className="mt-3 text-lg leading-relaxed text-pretty text-muted-foreground">{info.description}</p>
      </header>
      <div className="mt-8">
        <CalculatorGrid category={category} />
      </div>
    </div>
  );
}
