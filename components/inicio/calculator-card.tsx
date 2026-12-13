import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { calculatorPath, type CalculatorEntry } from "@/lib/calculadoras";
import { cn } from "@/lib/utils";
import { CalculatorIcon } from "./calculator-icon";

/**
 * Tarjeta de calculadora. Si la calculadora ya está publicada es un enlace
 * (se eleva y gana sombra al pasar el ratón, y el icono se anima); si no,
 * se muestra apagada con la etiqueta "Próximamente" y sin enlace.
 *
 * En el móvil es una fila compacta (icono a la izquierda) para que la lista
 * completa se recorra rápido; desde tableta pasa a tarjeta vertical.
 */
export function CalculatorCard({ entry, className }: { entry: CalculatorEntry; className?: string }) {
  const body = (
    <>
      <span
        className={cn(
          "flex size-11 shrink-0 items-center justify-center rounded-control",
          entry.available ? "bg-primary-soft text-primary-text" : "bg-muted text-muted-foreground",
        )}
      >
        <CalculatorIcon name={entry.icon} className="icon-nudge" />
      </span>

      <div className="flex min-w-0 flex-1 flex-col sm:mt-4">
        <h3 className="pr-1 text-[1.0625rem] leading-snug font-semibold text-foreground">{entry.name}</h3>
        <p className="mt-1 text-sm leading-relaxed text-muted-foreground sm:mt-1.5">{entry.description}</p>
        <p className="label-instrument mt-auto flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-3 text-muted-foreground sm:pt-4">
          {entry.norm}
          {entry.available ? null : <Badge className="tracking-normal normal-case sm:hidden">Próximamente</Badge>}
        </p>
      </div>

      {/* Esquina superior derecha (solo en tarjeta vertical) y flecha */}
      {entry.available ? (
        <ArrowRight
          aria-hidden
          className="size-5 shrink-0 self-center text-muted-foreground transition-transform duration-200 group-hover:translate-x-1 group-hover:text-primary-text sm:absolute sm:top-6 sm:right-5 sm:self-auto"
        />
      ) : (
        <Badge className="absolute top-5 right-5 hidden sm:inline-flex">Próximamente</Badge>
      )}
    </>
  );

  const base =
    "relative flex h-full gap-3.5 rounded-card border border-border bg-card p-4 shadow-card sm:flex-col sm:gap-0 sm:p-5";

  if (!entry.available) {
    return <div className={cn(base, className)}>{body}</div>;
  }

  return (
    <Link
      href={calculatorPath(entry)}
      className={cn(
        base,
        "group transition-[transform,box-shadow,border-color] duration-200 ease-out hover:-translate-y-1 hover:border-primary/40 hover:shadow-raised active:translate-y-0 active:scale-[0.99]",
        className,
      )}
    >
      {body}
    </Link>
  );
}
