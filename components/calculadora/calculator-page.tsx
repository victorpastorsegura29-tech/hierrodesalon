import type { ReactNode } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { NormTag } from "@/components/confianza/norm-tag";
import { CalculatorCard } from "@/components/inicio/calculator-card";
import type { CalculatorEntry } from "@/lib/calculadoras";

interface Breadcrumb {
  href?: string;
  label: string;
}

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
  /** Tres calculadoras relacionadas. */
  related?: CalculatorEntry[];
}

/**
 * Plantilla de página de calculadora. Todas las calculadoras usan esta misma
 * estructura para que el usuario la aprenda una sola vez:
 * cabecera → bloque de cálculo → explicación → calculadoras relacionadas.
 */
export function CalculatorPage({ title, description, norm, breadcrumbs, children, content, related = [] }: CalculatorPageProps) {
  return (
    // El margen inferior extra en el móvil deja sitio a la barra de resultado.
    <div className="mx-auto max-w-6xl px-4 pt-6 pb-32 sm:px-6 lg:pt-10 lg:pb-20">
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

      <header className="mt-2 mb-6 max-w-3xl lg:mb-8">
        <h1 className="text-[1.75rem] leading-tight font-bold tracking-tight text-balance text-foreground sm:text-4xl">
          {title}
        </h1>
        <p className="mt-2 text-base leading-relaxed text-pretty text-muted-foreground sm:text-lg">{description}</p>
        <NormTag className="mt-4">{norm}</NormTag>
      </header>

      {children}

      {content ? <article className="prose-calc mt-12 max-w-3xl lg:mt-16">{content}</article> : null}

      {related.length > 0 ? (
        <section aria-labelledby="relacionadas" className="mt-12 lg:mt-16">
          <h2 id="relacionadas" className="text-xl font-bold tracking-tight text-foreground">
            Calculadoras relacionadas
          </h2>
          <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {related.map((entry) => (
              <li key={entry.slug}>
                <CalculatorCard entry={entry} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
