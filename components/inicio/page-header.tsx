import type { ReactNode } from "react";

/** Cabecera de las páginas de apartado (calculadoras, en la obra, preguntas): rótulo, título y entradilla. */
export function PageHeader({ eyebrow, title, intro }: { eyebrow: string; title: string; intro?: ReactNode }) {
  return (
    <header className="max-w-3xl">
      <p className="label-instrument text-muted-foreground">{eyebrow}</p>
      <h1 className="mt-3 text-[clamp(2rem,4vw,3rem)] leading-[1.02] font-extrabold text-balance text-foreground">{title}</h1>
      {intro ? <p className="mt-3 text-lg leading-relaxed text-pretty text-muted-foreground">{intro}</p> : null}
    </header>
  );
}
