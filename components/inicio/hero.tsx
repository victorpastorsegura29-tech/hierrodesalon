import Link from "next/link";
import { ArrowRight, Calculator, Check } from "lucide-react";
import { NormTag } from "@/components/confianza/norm-tag";
import { buttonVariants } from "@/components/ui/button";
import { categories } from "@/lib/calculadoras";
import { HeroShowcase } from "./hero-showcase";

const calculatorLinks = [
  { href: "/electricidad", label: "Electricidad · REBT" },
  { href: "/ict", label: "Telecomunicaciones · ICT" },
];

const points = [
  "Empiezas gratis y sin registro",
  "La norma citada en cada paso",
  "Sin publicidad",
];

/**
 * Portada: qué es la web y para quién, antes que ninguna herramienta.
 *
 * A la izquierda, el titular, una entradilla que explica en dos frases qué
 * hace la web y los dos caminos principales (plano y memoria). Las
 * calculadoras quedan como tercer camino, más discreto, para que quien llega
 * por primera vez no crea que la web es solo una calculadora.
 *
 * A la derecha, capturas reales de la web con los ejemplos que trae: el modelo
 * 3D de un piso y la primera hoja de su memoria técnica.
 *
 * La línea fina, como un conductor de un esquema, cruza la sección a la altura
 * de las etiquetas de norma y entra en la captura. Solo en escritorio: en el
 * móvil cruzaría el titular.
 */
export function Hero() {
  return (
    <section className="relative isolate overflow-x-clip">
      <div className="mx-auto grid max-w-6xl gap-12 px-4 pt-10 pb-16 sm:px-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-start lg:gap-12 lg:pt-16 lg:pb-24">
        <div className="lg:pt-4">
          <div className="flex flex-wrap gap-2">
            <NormTag>{categories.electricidad.norm}</NormTag>
            <NormTag>{categories.ict.norm}</NormTag>
          </div>

          <p className="label-instrument mt-6 text-muted-foreground">
            Para instaladores eléctricos y de telecomunicaciones
          </p>

          <h1 className="mt-3 text-[clamp(2.25rem,4.4vw,3.5rem)] leading-[0.98] font-extrabold text-balance text-foreground">
            {/* Una sola frase del titular va subrayada en flúor */}
            Del plano a la memoria técnica,{" "}
            <span className="mark-fluor">sin pelearte con el papeleo</span>
          </h1>

          <p className="mt-6 max-w-[34rem] text-lg leading-relaxed text-pretty text-muted-foreground">
            InstalaCalc es una web para autónomos y pequeñas empresas
            instaladoras. Sube el plano y saca los metros de tubo y de cable,
            prepara la memoria técnica y el boletín, haz el presupuesto y
            comprueba cada cálculo con el artículo del REBT o de la ICT a la
            vista.
          </p>

          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <Link
              href="/planos"
              className={buttonVariants({ variant: "primary", size: "lg" })}
            >
              Empezar con un plano
              <ArrowRight aria-hidden />
            </Link>
            <Link
              href="/documentos"
              className={buttonVariants({ variant: "outline", size: "lg" })}
            >
              Hacer una memoria
            </Link>
          </div>

          {/* Las calculadoras, a la vista pero por detrás de planos y memorias */}
          <div className="mt-6">
            <p className="flex items-center gap-1.5 text-[0.9375rem] font-medium text-muted-foreground">
              <Calculator aria-hidden className="size-4" />
              Calculadoras gratis
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {calculatorLinks.map((link) => (
                <Link
                  key={link.href}
                  href={link.href}
                  className="group inline-flex min-h-11 items-center gap-1.5 rounded-control border border-input bg-card px-3.5 text-[0.9375rem] font-semibold text-foreground transition-colors hover:border-foreground"
                >
                  {link.label}
                  <ArrowRight
                    aria-hidden
                    className="size-4 transition-transform duration-200 ease-out group-hover:translate-x-0.5"
                  />
                </Link>
              ))}
            </div>
          </div>

          <ul className="mt-6 flex flex-wrap gap-x-5 gap-y-2 border-t border-border pt-5">
            {points.map((point) => (
              <li
                key={point}
                className="flex items-center gap-1.5 text-sm font-medium text-foreground"
              >
                <Check
                  aria-hidden
                  className="size-4 text-foreground"
                  strokeWidth={2.5}
                />
                {point}
              </li>
            ))}
          </ul>
        </div>

        <div className="relative mx-auto w-full max-w-xl lg:max-w-none">
          <span
            aria-hidden
            className="pointer-events-none absolute top-[1.75rem] right-full -z-10 hidden h-px w-[100vw] bg-input/45 lg:block"
          />
          <HeroShowcase />
        </div>
      </div>
    </section>
  );
}
