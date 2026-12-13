import type { ReactNode } from "react";
import { Reveal } from "@/components/ui/reveal";
import { cn } from "@/lib/utils";

interface SectionProps {
  id?: string;
  /** Rótulo pequeño sobre el título. */
  eyebrow: string;
  title: string;
  intro?: ReactNode;
  children: ReactNode;
  className?: string;
}

/** Sección de la portada con rótulo, título y aparición al hacer scroll. */
export function Section({ id, eyebrow, title, intro, children, className }: SectionProps) {
  return (
    <section id={id} aria-labelledby={id ? `${id}-titulo` : undefined} className={cn("py-14 lg:py-20", className)}>
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <Reveal className="max-w-2xl">
          <p className="label-instrument text-primary-text">{eyebrow}</p>
          <h2
            id={id ? `${id}-titulo` : undefined}
            className="mt-2 text-[1.75rem] leading-tight font-bold tracking-tight text-balance text-foreground sm:text-4xl"
          >
            {title}
          </h2>
          {intro ? <p className="mt-3 text-lg leading-relaxed text-pretty text-muted-foreground">{intro}</p> : null}
        </Reveal>
        {children}
      </div>
    </section>
  );
}
