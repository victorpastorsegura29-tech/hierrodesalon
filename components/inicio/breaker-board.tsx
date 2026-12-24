import type { CSSProperties } from "react";
import Link from "next/link";
import { Contact } from "@/components/esquemas/contact";
import { Live } from "@/components/esquemas/live";
import { cn } from "@/lib/utils";
import { toolGroups } from "./tool-diagram";

/**
 * Índice de herramientas del móvil: un cuadro con tres carriles y un
 * interruptor por herramienta. Al llegar a la vista suben las palancas, una
 * tras otra, y se cierra el contacto dibujado en cada uno. En el escritorio el
 * mismo índice es un unifilar (tool-diagram.tsx).
 */
export function BreakerBoard({ className }: { className?: string }) {
  return (
    <nav aria-label="Índice de herramientas" className={cn("grid gap-5", className)}>
      {toolGroups.map((group) => (
        <section key={group.title} aria-label={group.title}>
          <h3 className="text-lg leading-none font-bold text-foreground">{group.title}</h3>
          <Live className="relative mt-3">
            {/* El carril, por detrás de los interruptores */}
            <span aria-hidden className="absolute inset-x-[-1rem] top-1/2 h-9 -translate-y-1/2 border-y-2 border-[#8d9aa0] bg-[#b9c4c9]" />
            <ul className="relative grid gap-[3px]" style={{ gridTemplateColumns: `repeat(${group.tools.length}, minmax(0, 1fr))` }}>
              {group.tools.map((tool, index) => (
                <li key={tool.href} style={{ "--i": index } as CSSProperties}>
                  <Link
                    href={tool.href}
                    className="breaker flex h-full min-h-[8.75rem] flex-col items-center rounded-tag bg-[#f4f5f0] px-1 pt-2.5 pb-2 text-center text-[#0e1110] focus-visible:outline-offset-[-4px] active:bg-white"
                  >
                    <span className="flex min-h-[2.375rem] items-center text-[clamp(0.875rem,4.4vw,1.0625rem)] leading-[1.1] font-bold text-balance [font-family:var(--font-sofia),'Sofia_reserva',sans-serif]">
                      {tool.short ?? tool.title}
                    </span>
                    <Contact className="mt-1 h-5 w-11" />
                    {/* Ventana de la palanca: arriba, cerrado */}
                    <span aria-hidden className="mt-auto block h-11 w-8 rounded-tag bg-[#0e1110] p-[3px]">
                      <span className="breaker-lever block h-1/2 rounded-[2px] bg-accent" />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </Live>
        </section>
      ))}
    </nav>
  );
}
