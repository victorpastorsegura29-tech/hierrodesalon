import type { CSSProperties, ReactNode } from "react";
import Link from "next/link";
import { Contact } from "@/components/esquemas/contact";
import { Live } from "@/components/esquemas/live";
import { cn } from "@/lib/utils";

export interface CircuitItem {
  /** Sin dirección, la derivación sale apagada y no se puede pulsar. */
  href?: string;
  /** Texto, o el nombre envuelto en su encabezado o su transición. */
  title: ReactNode;
  text: ReactNode;
  /** Dato pequeño debajo: la norma, «Próximamente». */
  meta?: ReactNode;
  key: string;
}

/**
 * Lista de herramientas como derivaciones de un cuadro: una bajada y, en cada
 * línea, el contacto que se cierra al pulsarla. Es el índice de la portada
 * (tool-diagram.tsx) para listas largas. En pantallas anchas va en dos bajadas
 * que se leen de arriba abajo; en el móvil, en una sola, que es el
 * cable de la portada (line-index.tsx) y cierra los contactos al ir bajando.
 */
export function CircuitList({ items, className, label }: { items: CircuitItem[]; className?: string; label?: string }) {
  const rows = Math.ceil(items.length / 2);
  return (
    <ul
      aria-label={label}
      className={cn("grid lg:grid-flow-col lg:grid-cols-2 lg:grid-rows-[repeat(var(--rows),auto)] lg:gap-x-10", className)}
      style={{ "--rows": rows } as CSSProperties}
    >
      {items.map((item, index) => {
        const last = index === items.length - 1;
        const endsColumn = index === rows - 1;
        const body = (
          <>
            <Contact className={item.href ? "text-primary" : "text-muted-foreground/60"} />
            <div className="min-w-0 flex-1 pt-0.5">
              <div
                className={cn(
                  "text-[1.0625rem] leading-snug font-bold underline decoration-transparent underline-offset-4 transition-colors duration-150",
                  item.href ? "text-foreground group-hover:decoration-current" : "text-muted-foreground",
                )}
              >
                {item.title}
              </div>
              <p className="mt-0.5 text-[0.9375rem] leading-snug text-pretty text-muted-foreground">{item.text}</p>
              {item.meta ? <p className="mt-1 text-sm leading-snug font-medium text-foreground/80">{item.meta}</p> : null}
            </div>
          </>
        );
        const row = "flex h-full min-h-[4.25rem] gap-3 rounded-r-control py-2.5 pr-2 max-sm:pl-[9px]";
        return (
          <li key={item.key}>
            <Live className="relative h-full">
              <span aria-hidden className="feeder left-0 sm:hidden" />
              {/* La bajada: entera, o solo hasta la derivación si es la última */}
              <span
                aria-hidden
                className={cn("absolute top-0 left-0 w-[3px] bg-primary max-sm:hidden", last ? "h-[1.75rem]" : "h-full", endsColumn && !last && "lg:h-[1.75rem]")}
              />
              {item.href ? (
                <Link href={item.href} className={cn(row, "circuit-link group transition-colors duration-150 hover:bg-card focus-visible:outline-offset-[-2px] active:bg-card")}>
                  {body}
                </Link>
              ) : (
                <div className={row}>{body}</div>
              )}
            </Live>
          </li>
        );
      })}
    </ul>
  );
}
