import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Check } from "lucide-react";
import { CalculatorGrid } from "@/components/inicio/calculator-grid";
import { CalculatorSearch } from "@/components/inicio/calculator-search";
import { HeroDemo } from "@/components/inicio/hero-demo";
import { PageHeader } from "@/components/inicio/page-header";
import { Reveal } from "@/components/ui/reveal";

export const metadata: Metadata = {
  title: "Calculadoras REBT e ICT gratis",
  description:
    "Calculadoras gratis para instaladores: caída de tensión, sección de cable, previsión de cargas, niveles de señal y más, con la norma y el paso a paso.",
  alternates: { canonical: "/calculadoras" },
};

const promises = [
  "Gratis y sin registro, también sin cobertura si instalas la app",
  "La norma y el artículo a la vista en cada resultado",
  "Paso a paso con la fórmula y los valores sustituidos",
];

/** Todas las calculadoras: buscador, demostración y las dos rejillas (electricidad e ICT). */
export default function CalculadorasPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 pt-10 pb-20 sm:px-6 lg:pt-14">
      <PageHeader
        eyebrow="Calculadoras gratis"
        title="Calculadoras de electricidad y telecomunicaciones"
        intro="Cada una da el resultado, dice si cumple con la norma y enseña el cálculo paso a paso."
      />

      <div className="mt-10 grid items-start gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-12">
        <Reveal className="lg:pt-2">
          <CalculatorSearch />
          <ul className="mt-6 grid gap-3">
            {promises.map((item) => (
              <li key={item} className="flex items-start gap-3 text-base leading-snug text-foreground">
                <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-tag border border-input bg-card">
                  <Check aria-hidden className="size-3.5 text-foreground" strokeWidth={2.5} />
                </span>
                {item}
              </li>
            ))}
          </ul>
        </Reveal>
        <Reveal delay={120} className="mx-auto w-full max-w-md lg:max-w-none">
          <HeroDemo />
          <Link
            href="/electricidad/caida-de-tension"
            className="group mt-3 inline-flex min-h-12 items-center gap-1.5 text-[0.9375rem] font-semibold text-primary-text"
          >
            Probar esta calculadora
            <ArrowRight aria-hidden className="size-4 transition-transform duration-200 ease-out group-hover:translate-x-1" />
          </Link>
        </Reveal>
      </div>

      <div id="lista" className="mt-14 grid scroll-mt-24 gap-12">
        <CalculatorGrid category="electricidad" withHeading />
        <CalculatorGrid category="ict" withHeading />
      </div>
    </div>
  );
}
