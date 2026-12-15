import Link from "next/link";
import { ArrowRight, Check } from "lucide-react";
import { NormTag } from "@/components/confianza/norm-tag";
import { categories } from "@/lib/calculadoras";
import { CalculatorSearch } from "./calculator-search";
import { HeroDemo } from "./hero-demo";

const points = ["Gratis y sin registro", "Cálculo paso a paso", "Sin publicidad"];

/**
 * Portada: titular, buscador y demostración de una calculadora.
 *
 * Una sola línea fina, como un conductor de un esquema, cruza la sección a la
 * altura de las etiquetas de norma (que quedan encima, como rótulos de un
 * cable) y entra en la demostración. Solo se dibuja en escritorio: en el
 * móvil cruzaría el titular.
 */
export function Hero() {
  return (
    <section className="relative isolate overflow-x-clip">
      <div className="mx-auto grid max-w-6xl gap-10 px-4 pt-10 pb-14 sm:px-6 lg:grid-cols-[minmax(0,1.12fr)_minmax(0,0.88fr)] lg:items-start lg:gap-12 lg:pt-16 lg:pb-24">
        {/* El margen de arriba en escritorio alinea las etiquetas con la cabecera de la demostración */}
        <div className="lg:pt-4">
          <div className="flex flex-wrap gap-2">
            <NormTag>{categories.electricidad.norm}</NormTag>
            <NormTag>{categories.ict.norm}</NormTag>
          </div>

          <h1 className="mt-6 text-[clamp(2.5rem,5.6vw,4.4rem)] leading-[0.98] font-extrabold text-balance text-foreground">
            {/* Una sola frase del titular va subrayada en flúor */}
            Calcula, <span className="mark-fluor">cumple la norma</span> y entrega el informe{" "}
            <span className="whitespace-nowrap">en 1 minuto</span>
          </h1>

          <p className="mt-6 max-w-[34rem] text-lg leading-relaxed text-pretty text-muted-foreground">
            Calculadoras para instaladores eléctricos y de telecomunicaciones. Cada resultado enseña el cálculo paso a
            paso y el artículo de la norma en que se basa.
          </p>

          <div className="mt-7 max-w-xl">
            <CalculatorSearch />
          </div>

          <ul className="mt-5 flex flex-wrap gap-x-5 gap-y-2">
            {points.map((point) => (
              <li key={point} className="flex items-center gap-1.5 text-sm font-medium text-foreground">
                <Check aria-hidden className="size-4 text-foreground" strokeWidth={2.5} />
                {point}
              </li>
            ))}
          </ul>
        </div>

        {/* Demostración: formulario claro arriba y pantalla oscura abajo */}
        <div className="relative mx-auto w-full max-w-md lg:max-w-none">
          <span
            aria-hidden
            className="pointer-events-none absolute top-[1.75rem] right-full -z-10 hidden h-px w-[100vw] bg-input/45 lg:block"
          />
          <HeroDemo />
          <Link
            href="/electricidad/caida-de-tension"
            className="group mt-3 inline-flex min-h-12 items-center gap-1.5 text-[0.9375rem] font-semibold text-primary-text"
          >
            Probar esta calculadora
            <ArrowRight aria-hidden className="size-4 transition-transform duration-200 ease-out group-hover:translate-x-1" />
          </Link>
        </div>
      </div>
    </section>
  );
}
