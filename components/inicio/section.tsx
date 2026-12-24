import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface SectionProps {
  id?: string;
  title: string;
  children: ReactNode;
  className?: string;
}

/** Sección de la portada: título en la condensada y contenido. */
export function Section({ id, title, children, className }: SectionProps) {
  return (
    <section id={id} aria-labelledby={id ? `${id}-titulo` : undefined} className={cn("py-12 sm:py-16 lg:py-24", className)}>
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <h2 id={id ? `${id}-titulo` : undefined} className="max-w-3xl text-[1.75rem] leading-[1.05] font-extrabold text-balance sm:text-5xl sm:leading-[0.95]">
          {title}
        </h2>
        {children}
      </div>
    </section>
  );
}
