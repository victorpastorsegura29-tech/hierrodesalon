import type { ReactNode } from "react";
import { Reveal } from "@/components/ui/reveal";
import { cn } from "@/lib/utils";

interface SectionProps {
  id?: string;
  /** Rótulo pequeño en monoespaciada, junto a la regla. Solo si dice algo que el título no dice. */
  eyebrow?: string;
  title: string;
  intro?: ReactNode;
  /** Número de la sección ("01"). Solo si las secciones siguen un orden real. */
  number?: string;
  children: ReactNode;
  className?: string;
}

/**
 * Sección de la portada. La cabecera es como la de un plano: una regla con
 * marcas cada 12 px hasta el margen (con el rótulo en monoespaciada delante, si
 * lo hay); debajo, el título en Archivo y la entradilla.
 */
export function Section({ id, eyebrow, title, intro, number, children, className }: SectionProps) {
  return (
    <section id={id} aria-labelledby={id ? `${id}-titulo` : undefined} className={cn("py-10 sm:py-14 lg:py-24", className)}>
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <Reveal>
          <div className="flex items-center gap-3.5">
            {number ? (
              <span className="font-mono text-xs leading-none tracking-[0.1em] text-muted-foreground">{number}</span>
            ) : null}
            {eyebrow ? <p className="label-instrument leading-none text-foreground">{eyebrow}</p> : null}
            <span aria-hidden className="ruler flex-1" />
          </div>
          <h2
            id={id ? `${id}-titulo` : undefined}
            className="mt-4 max-w-3xl text-[1.625rem] sm:mt-5 sm:text-[1.875rem] leading-[1.05] font-extrabold tracking-[-0.025em] text-balance text-foreground"
          >
            {title}
          </h2>
          {intro ? (
            <p className="mt-3 max-w-2xl text-base leading-relaxed sm:text-lg text-pretty text-muted-foreground">{intro}</p>
          ) : null}
        </Reveal>
        {children}
      </div>
    </section>
  );
}
