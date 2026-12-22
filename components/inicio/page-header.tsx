import type { ReactNode } from "react";

/**
 * Cabecera de las páginas de apartado (calculadoras, en la obra, preguntas):
 * título y entradilla. El rótulo pequeño de encima solo se pone cuando dice algo
 * que el título no dice ya.
 */
export function PageHeader({ eyebrow, title, intro }: { eyebrow?: string; title: string; intro?: ReactNode }) {
  return (
    <header className="max-w-3xl">
      {eyebrow ? <p className="mb-3 label-instrument text-muted-foreground">{eyebrow}</p> : null}
      <h1 className="text-[clamp(2rem,4vw,3rem)] leading-[1.02] font-extrabold text-balance text-foreground">{title}</h1>
      {intro ? <p className="mt-3 text-lg leading-relaxed text-pretty text-muted-foreground">{intro}</p> : null}
    </header>
  );
}
