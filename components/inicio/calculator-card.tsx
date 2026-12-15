import { ViewTransition, type ReactNode } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { calculatorPath, type CalculatorEntry } from "@/lib/calculadoras";
import { cn } from "@/lib/utils";
import { CalculatorIcon } from "./calculator-icon";

/** Nombre compartido entre la tarjeta y la cabecera de la página, para que viajen de una a otra. */
export function calculatorTransitionName(entry: Pick<CalculatorEntry, "slug">, part: "icon" | "title"): string {
  return `calc-${part}-${entry.slug}`;
}

/**
 * Tarjeta de calculadora: borde fino, el código (E1, T2) en monoespaciada,
 * la etiqueta de norma y una flecha. Si la calculadora ya está publicada es un
 * enlace: al pasar el ratón el borde pasa a tinta, la tarjeta sube 2 px y la
 * flecha avanza 4 px. Si no, se muestra apagada con "Próximamente".
 *
 * En el móvil es una fila compacta (icono a la izquierda) para que la lista
 * completa se recorra rápido; desde tableta pasa a tarjeta vertical.
 */
export function CalculatorCard({ entry, className }: { entry: CalculatorEntry; className?: string }) {
  // El icono y el título viajan hasta la cabecera de la página al abrirla (solo si está publicada)
  const travel = (part: "icon" | "title", node: ReactNode) =>
    entry.available ? (
      <ViewTransition name={calculatorTransitionName(entry, part)} share="calc-morph" default="none">
        {node}
      </ViewTransition>
    ) : (
      node
    );

  const body = (
    <>
      {travel(
        "icon",
        <span
          className={cn(
            "flex size-11 shrink-0 items-center justify-center rounded-control bg-muted",
            entry.available ? "text-foreground" : "text-muted-foreground",
          )}
        >
          <CalculatorIcon name={entry.icon} />
        </span>,
      )}

      <div className="flex min-w-0 flex-1 flex-col sm:mt-4">
        {travel("title", <h3 className="w-fit pr-1 text-[1.0625rem] leading-snug font-bold text-foreground sm:text-lg">{entry.name}</h3>)}
        <p className="mt-1 text-sm leading-relaxed text-muted-foreground sm:mt-1.5">{entry.description}</p>
        <p className="mt-auto flex flex-wrap items-center gap-x-2.5 gap-y-1.5 pt-3 sm:pt-4 sm:pr-8">
          <span className="rounded-tag border border-input px-1.5 py-1 font-mono text-[0.6875rem] leading-none font-semibold tracking-[0.06em] text-foreground">
            <span className="sr-only">Código </span>
            {entry.code}
          </span>
          <span className="label-instrument text-muted-foreground">{entry.norm}</span>
          {entry.available ? null : <Badge className="sm:hidden">Próximamente</Badge>}
        </p>
      </div>

      {/* Flecha: a la derecha en el móvil; abajo a la derecha en la tarjeta vertical */}
      {entry.available ? (
        <ArrowRight
          aria-hidden
          className="size-5 shrink-0 self-center text-foreground transition-transform duration-200 ease-out group-hover:translate-x-1 sm:absolute sm:right-5 sm:bottom-5 sm:self-auto"
        />
      ) : (
        <Badge className="absolute top-5 right-5 hidden sm:inline-flex">Próximamente</Badge>
      )}
    </>
  );

  const base = "relative flex h-full gap-3.5 rounded-card border border-border bg-card p-4 sm:flex-col sm:gap-0 sm:p-5";

  if (!entry.available) {
    return <div className={cn(base, className)}>{body}</div>;
  }

  return (
    <Link
      href={calculatorPath(entry)}
      className={cn(
        base,
        "group transition-[transform,border-color] duration-200 ease-out hover:-translate-y-0.5 hover:border-foreground active:translate-y-0 active:scale-[0.99]",
        className,
      )}
    >
      {body}
    </Link>
  );
}
