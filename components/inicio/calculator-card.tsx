import { Fragment, ViewTransition, type ReactNode } from "react";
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
 * Es una tarjeta vertical en todas las pantallas; en el móvil van dos por
 * fila, como en escritorio, con letra y márgenes algo más pequeños.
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
            "flex size-9 shrink-0 items-center justify-center rounded-control bg-muted sm:size-11",
            entry.available ? "text-foreground" : "text-muted-foreground",
          )}
        >
          <CalculatorIcon name={entry.icon} />
        </span>,
      )}

      <div className="mt-3 flex min-w-0 flex-1 flex-col sm:mt-4">
        {travel("title", <h3 className="w-fit pr-1 text-[0.9375rem] leading-snug font-bold text-foreground sm:text-lg">{entry.name}</h3>)}
        <p className="mt-1 text-[0.8125rem] leading-snug text-muted-foreground sm:mt-1.5 sm:text-sm sm:leading-relaxed">{entry.description}</p>
        <p className="mt-auto flex flex-wrap items-center gap-x-2.5 gap-y-1.5 pt-3 pr-6 sm:pt-4 sm:pr-8">
          <span className="rounded-tag border border-input px-1.5 py-1 font-mono text-[0.6875rem] leading-none font-semibold tracking-[0.06em] text-foreground">
            <span className="sr-only">Código </span>
            {entry.code}
          </span>
          {/* La norma solo se parte por los puntos: «ITC-BT-19» o «RD 346/2011»
              nunca quedan cortados. Un trozo sin cifras («Fórmulas generales»)
              sí se parte entre palabras, para que en las tarjetas estrechas del
              móvil no se salga de la pantalla */}
          <span className="label-instrument text-muted-foreground">
            {entry.norm.split(" · ").map((part, index) => (
              <Fragment key={part}>
                {index > 0 ? " · " : null}
                {(/\d/.test(part) ? [part] : part.split(" ")).map((word, wordIndex) => (
                  <Fragment key={wordIndex}>
                    {wordIndex > 0 ? " " : null}
                    <span className="whitespace-nowrap">{word}</span>
                  </Fragment>
                ))}
              </Fragment>
            ))}
          </span>
          {entry.available ? null : <Badge className="sm:hidden">Próximamente</Badge>}
        </p>
      </div>

      {/* Flecha abajo a la derecha; «Próximamente» arriba a la derecha (en el móvil, abajo, porque no cabe junto al icono) */}
      {entry.available ? (
        <ArrowRight
          aria-hidden
          className="absolute right-3.5 bottom-3.5 size-4 shrink-0 text-foreground transition-transform duration-200 ease-out group-hover:translate-x-1 sm:right-5 sm:bottom-5 sm:size-5"
        />
      ) : (
        <Badge className="absolute top-5 right-5 hidden sm:inline-flex">Próximamente</Badge>
      )}
    </>
  );

  const base = "relative flex h-full flex-col rounded-card border border-border bg-card p-3.5 sm:p-5";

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
