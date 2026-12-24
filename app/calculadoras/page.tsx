import type { Metadata } from "next";
import Link from "next/link";
import { CalculatorList } from "@/components/inicio/calculator-list";
import { CalculatorSearch } from "@/components/inicio/calculator-search";
import { CategoryChooser } from "@/components/inicio/category-chooser";
import { HeroDemo } from "@/components/inicio/hero-demo";
import { PageHeader } from "@/components/inicio/page-header";
import { buttonVariants } from "@/components/ui/button";
import { calculatorsByCategory, categories } from "@/lib/calculadoras";
import { cn } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Calculadoras REBT e ICT gratis",
  description:
    "Calculadoras gratis para instaladores: caída de tensión, sección de cable, previsión de cargas, niveles de señal y más, con la norma y el paso a paso.",
  alternates: { canonical: "/calculadoras" },
};

/**
 * El buscador permite llegar rápido a una herramienta de uso habitual.
 * Después están las categorías, la lista completa y una demostración.
 */
export default function CalculadorasPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 pt-8 pb-20 sm:px-6 lg:pt-12">
      <PageHeader
        title="Calculadoras de electricidad y telecomunicaciones"
        intro="Busca lo que necesitas o elige una categoría. Cada resultado enseña la norma que aplica y las cuentas, paso a paso."
      />

      <div className="mt-6 max-w-2xl">
        <CalculatorSearch />
      </div>
      <div className="mt-4 max-w-2xl">
        <CategoryChooser />
      </div>

      <div id="lista" className="mt-12 grid scroll-mt-24 gap-12 lg:mt-16 lg:gap-16">
        {(["electricidad", "ict"] as const).map((category) => (
          <section key={category} aria-labelledby={`lista-${category}`}>
            <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
              <h2 id={`lista-${category}`} className="section-title">
                {categories[category].name}
              </h2>
              <p className="text-sm font-medium text-muted-foreground">{categories[category].norm}</p>
            </div>
            <CalculatorList entries={calculatorsByCategory(category)} className="mt-5" />
          </section>
        ))}
      </div>

      <section aria-labelledby="ejemplo" className="mt-16 grid items-center gap-8 lg:mt-24 lg:grid-cols-2 lg:gap-14">
        <div>
          <h2 id="ejemplo" className="section-title">Metes los datos y ves si cumple</h2>
          <p className="mt-3 max-w-prose text-lg leading-relaxed text-pretty text-muted-foreground">
            El resultado sale mientras escribes, comparado con el límite del reglamento y con el artículo del que sale. Debajo tienes la fórmula
            con tus valores puestos, por si te la piden.
          </p>
          <p className="mt-3 max-w-prose text-lg leading-relaxed text-pretty text-muted-foreground">
            Son gratis y sin registro. Si instalas la app, funcionan también sin cobertura.
          </p>
          <Link href="/electricidad/caida-de-tension" className={cn(buttonVariants({ variant: "outline" }), "mt-6")}>
            Probar esta calculadora
          </Link>
        </div>
        <HeroDemo className="mx-auto w-full max-w-md lg:max-w-none" />
      </section>
    </div>
  );
}
