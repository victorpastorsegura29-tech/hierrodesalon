import Link from "next/link";
import { Contact } from "@/components/esquemas/contact";
import { toolGroups } from "./tool-diagram";

/**
 * Índice de herramientas del móvil: el cable que baja por la portada y, en cada
 * derivación, el nombre de una herramienta en grande. Cada contacto se
 * cierra al tocarlo. En el escritorio el mismo índice es un unifilar con tres
 * columnas (tool-diagram.tsx).
 */
export function LineIndex() {
  return (
    <nav aria-label="Índice de herramientas">
      {toolGroups.map((group) => (
        <section key={group.title} aria-label={group.title}>
          <div className="relative pt-5 pb-1 pl-7">
            <span aria-hidden className="feeder left-0" />
            <h3 className="font-sans! text-[0.9375rem] tracking-normal! text-muted-foreground [word-spacing:normal]!">{group.title}</h3>
          </div>
          <ul>
            {group.tools.map((tool) => (
              <li key={tool.href} className="relative">
                <span aria-hidden className="feeder left-0" />
                <Link href={tool.href} className="circuit-link flex min-h-14 items-center gap-3 pl-[9px] focus-visible:outline-offset-[-2px] active:bg-card">
                  <Contact className="-translate-y-1" />
                  <span className="font-display text-[clamp(1.25rem,6.2vw,1.625rem)] leading-tight font-extrabold tracking-[-0.03em] [font-stretch:88%] [word-spacing:0.12em]">{tool.title}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </nav>
  );
}
