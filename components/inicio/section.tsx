import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface SectionProps {
  id?: string;
  title: string;
  intro?: ReactNode;
  children: ReactNode;
  className?: string;
}

/** Sección de la portada: título en la condensada, entradilla si hace falta y contenido. */
export function Section({ id, title, intro, children, className }: SectionProps) {
  return (
    <section id={id} aria-labelledby={id ? `${id}-titulo` : undefined} className={cn("py-12 sm:py-16 lg:py-24", className)}>
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <h2 id={id ? `${id}-titulo` : undefined} className="max-w-3xl text-[2.5rem] leading-[0.95] font-extrabold text-balance sm:text-5xl">
          {title}
        </h2>
        {intro ? <p className="mt-3 max-w-2xl text-[1.0625rem] leading-relaxed text-pretty text-muted-foreground">{intro}</p> : null}
        {children}
      </div>
    </section>
  );
}
