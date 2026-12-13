import Link from "next/link";
import { ArrowRight, Check } from "lucide-react";
import { NormTag } from "@/components/confianza/norm-tag";
import { MotionProvider } from "@/components/motion/motion-provider";
import { categories } from "@/lib/calculadoras";
import { CalculatorSearch } from "./calculator-search";
import { CircuitBackground } from "./circuit-background";
import { HeroDemo } from "./hero-demo";
import { ReportSheet } from "./report-sheet";
import { Tilt } from "./tilt";

const points = ["Gratis y sin registro", "Cálculo paso a paso", "Sin publicidad"];

/** Portada: titular, buscador y demostración animada de una calculadora. */
export function Hero() {
  return (
    <section className="relative isolate">
      <CircuitBackground className="-z-10" />

      <div className="mx-auto grid max-w-6xl gap-10 px-4 pt-10 pb-14 sm:px-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.08fr)] lg:items-center lg:gap-10 lg:pt-20 lg:pb-24">
        <div>
          <div className="flex flex-wrap gap-2">
            <NormTag>{categories.electricidad.norm}</NormTag>
            <NormTag>{categories.ict.norm}</NormTag>
          </div>

          <h1 className="mt-5 text-[2.125rem] leading-[1.08] font-extrabold tracking-tight text-balance text-foreground sm:text-5xl lg:text-[3.25rem] xl:text-[3.5rem]">
            Calcula, cumple la norma y entrega el informe{" "}
            <span className="relative whitespace-nowrap">
              en 1 minuto
              <svg
                aria-hidden
                viewBox="0 0 200 12"
                preserveAspectRatio="none"
                className="absolute inset-x-0 -bottom-1.5 h-2.5 w-full text-accent"
              >
                <path d="M2 8.5C40 3 120 2.5 198 6" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
              </svg>
            </span>
          </h1>

          <p className="mt-5 max-w-xl text-lg leading-relaxed text-pretty text-muted-foreground">
            Calculadoras para instaladores eléctricos y de telecomunicaciones. Cada resultado enseña el cálculo paso a
            paso y el artículo de la norma en que se basa.
          </p>

          <div className="mt-7 max-w-xl">
            <CalculatorSearch />
          </div>

          <ul className="mt-5 flex flex-wrap gap-x-5 gap-y-2">
            {points.map((point) => (
              <li key={point} className="flex items-center gap-1.5 text-sm font-medium text-foreground">
                <Check aria-hidden className="size-4 text-ok-text" strokeWidth={3} />
                {point}
              </li>
            ))}
          </ul>
        </div>

        {/* Demostración + informe de ejemplo */}
        <MotionProvider>
          <div className="relative mx-auto w-full max-w-md lg:max-w-none lg:pb-10">
            <div className="relative z-10 lg:max-w-[20.5rem]">
              <HeroDemo />
              <Link
                href="/electricidad/caida-de-tension"
                className="group mt-3 inline-flex min-h-12 items-center gap-1.5 text-[0.9375rem] font-semibold text-primary-text"
              >
                Probar esta calculadora
                <ArrowRight aria-hidden className="size-4 transition-transform duration-200 group-hover:translate-x-1" />
              </Link>
            </div>
            <Tilt className="absolute right-0 bottom-0 hidden w-[15rem] rotate-3 lg:block xl:w-[16rem]">
              <ReportSheet />
            </Tilt>
          </div>
        </MotionProvider>
      </div>
    </section>
  );
}
