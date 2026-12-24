import type { ReactNode } from "react";

/** Cabecera de las páginas de apartado (calculadoras, en la obra, preguntas): título y entradilla. */
export function PageHeader({ title, intro }: { title: string; intro?: ReactNode }) {
  return (
    <header className="max-w-3xl">
      <h1 className="page-title">{title}</h1>
      {intro ? <p className="mt-4 text-lg leading-relaxed text-pretty text-muted-foreground">{intro}</p> : null}
    </header>
  );
}
