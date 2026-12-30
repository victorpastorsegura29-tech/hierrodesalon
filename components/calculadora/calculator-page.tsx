import { ViewTransition, type ReactNode } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { NormSources } from "@/components/confianza/norm-sources";
import { NormTag } from "@/components/confianza/norm-tag";
import { ToolStructuredData, type Breadcrumb } from "@/components/confianza/tool-structured-data";
import { CalculatorList, calculatorTransitionName } from "@/components/inicio/calculator-list";
import { GuideList } from "@/components/guias/guide-page";
import { FaqList } from "@/components/inicio/faq-list";
import { NextSteps, type NextStep } from "@/components/inicio/next-steps";
import { guidesForTool } from "@/content/guias/guias";
import type { Faq } from "@/content/preguntas";
import { calculatorPath, calculators, type CalculatorEntry } from "@/lib/calculadoras";
import { cn } from "@/lib/utils";

interface CalculatorPageProps {
  /** Título con la palabra clave: "Calculadora de caída de tensión". */
  title: string;
  /** Una línea de descripción. */
  description: string;
  /** Norma de referencia: "REBT · ITC-BT-19". */
  norm: string;
  breadcrumbs: Breadcrumb[];
  /** El bloque de cálculo (componente de cliente con <CalculatorWorkspace />). */
  children: ReactNode;
  /** Texto de 600–1.000 palabras: qué es, fórmula, ejemplo, errores y preguntas. */
  content?: ReactNode;
  /** De 4 a 6 preguntas frecuentes (generan también los datos FAQPage). */
  faqs?: Faq[];
  /** Tres calculadoras relacionadas. */
  related?: CalculatorEntry[];
  /** Dirección de la página ("/electricidad/caida-de-tension"), para los datos estructurados. */
  path?: string;
  /** `false` si algo de lo que cuenta la descripción es de pago (para los datos estructurados). */
  free?: boolean;
  /** Herramientas a las que suele ir el instalador después de esta («Siguiente paso»). */
  nextSteps?: NextStep[];
  /** En el móvil, deja solo el título encima y baja la descripción y la norma debajo de la herramienta. */
  compactOnMobile?: boolean;
}

/**
 * Plantilla de página de calculadora. Todas las calculadoras usan esta misma
 * estructura para que el usuario la aprenda una sola vez:
 * cabecera → bloque de cálculo → explicación → calculadoras relacionadas.
 */
export function CalculatorPage({
  title,
  description,
  norm,
  breadcrumbs,
  children,
  content,
  faqs = [],
  related = [],
  path,
  free,
  nextSteps = [],
  compactOnMobile = true,
}: CalculatorPageProps) {
  // La calculadora de esta página en el catálogo: su título viene
  // viajando desde la lista en la que se pulsó.
  const entry = path ? calculators.find((candidate) => calculatorPath(candidate) === path) : undefined;
  // Guías que llevan a esta calculadora (respuestas a dudas concretas).
  const guides = path ? guidesForTool(path) : [];

  const about = (
    <>
      <p className="mt-2 text-base leading-relaxed text-pretty text-muted-foreground sm:text-lg">{description}</p>
      <NormTag className="mt-4">{norm}</NormTag>
      <NormSources norm={norm} className="mt-2" />
    </>
  );

  return (
    // El margen inferior extra en el móvil deja sitio a la barra de resultado.
    <div className="mx-auto max-w-6xl px-4 pt-6 pb-32 sm:px-6 lg:pt-10 lg:pb-20">
      {/* Datos estructurados: la calculadora como aplicación web gratuita y la ruta de navegación */}
      {path ? <ToolStructuredData name={title} description={description} path={path} breadcrumbs={breadcrumbs} free={free} /> : null}

      <nav aria-label="Ruta de navegación" className="-mx-1 overflow-x-auto">
        <ol className="flex items-center whitespace-nowrap text-sm text-muted-foreground">
          {breadcrumbs.map((crumb, index) => (
            <li key={crumb.label} className="flex items-center">
              {index > 0 ? <ChevronRight aria-hidden className="size-4 shrink-0" /> : null}
              {crumb.href ? (
                <Link href={crumb.href} className="flex min-h-12 items-center px-1 underline-offset-4 hover:text-foreground hover:underline">
                  {crumb.label}
                </Link>
              ) : (
                <span aria-current="page" className="px-1 text-foreground">
                  {crumb.label}
                </span>
              )}
            </li>
          ))}
        </ol>
      </nav>

      <header className={cn("mt-2 mb-6 max-w-3xl lg:mb-8", compactOnMobile && "max-sm:mt-0 max-sm:mb-4")}>
        <ViewTransition name={entry ? calculatorTransitionName(entry) : undefined} share="calc-morph" default="none">
          <h1 className={cn("page-title w-fit", compactOnMobile && "max-sm:text-[2rem]")}>
            {title}
          </h1>
        </ViewTransition>
        {compactOnMobile ? <div className="max-sm:hidden">{about}</div> : about}
      </header>

      {children}

      {compactOnMobile ? <div className="mt-8 sm:hidden">{about}</div> : null}

      {content ? <article className="prose-calc mt-12 max-w-3xl lg:mt-16">{content}</article> : null}

      {faqs.length > 0 ? (
        <section aria-labelledby="preguntas-calculadora" className="mt-12 lg:mt-16">
          <h2 id="preguntas-calculadora" className="section-title">
            Preguntas frecuentes
          </h2>
          <FaqList items={faqs} className="mt-4" />
        </section>
      ) : null}

      {nextSteps.length > 0 ? <NextSteps steps={nextSteps} className="mt-12 lg:mt-16" /> : null}

      {guides.length > 0 ? (
        <section aria-labelledby="guias-calculadora" className="mt-12 lg:mt-16">
          <h2 id="guias-calculadora" className="section-title">
            Guías con casos resueltos
          </h2>
          <GuideList items={guides} className="mt-4" />
        </section>
      ) : null}

      {related.length > 0 ? (
        <section aria-labelledby="relacionadas" className="mt-12 lg:mt-16">
          <h2 id="relacionadas" className="section-title">
            Calculadoras relacionadas
          </h2>
          <CalculatorList entries={related} className="mt-5" />
        </section>
      ) : null}
    </div>
  );
}
