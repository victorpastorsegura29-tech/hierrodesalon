import Link from "next/link";
import { Contact } from "@/components/esquemas/contact";
import { calculators } from "@/lib/calculadoras";
import { cn } from "@/lib/utils";

const calculatorCount = calculators.filter((entry) => entry.available).length;

interface Tool {
  href: string;
  title: string;
  /** Nombre corto, para la etiqueta de un interruptor (breaker-board.tsx). */
  short?: string;
  text: string;
}

export const toolGroups: Array<{ title: string; tools: Tool[] }> = [
  {
    title: "Del plano a los papeles",
    tools: [
      { href: "/planos", title: "Planos en 3D", text: "Metros de cable y tubo desde un DXF o un PDF." },
      { href: "/documentos", title: "Memoria y boletín", text: "Con unifilar y cálculos, listos en PDF." },
      { href: "/presupuesto", title: "Presupuesto", text: "Con tus precios, a mano o desde el plano." },
    ],
  },
  {
    title: "Calcular",
    tools: [
      { href: "/cuadro", title: "Cuadro eléctrico", text: "Móntalo, cabléalo y comprueba que funciona." },
      { href: "/electricidad/caida-de-tension", title: "Caída de tensión", text: "Y los metros o la potencia que admite la línea." },
      { href: "/electricidad/seccion-de-cable", title: "Sección de cable", text: "Por intensidad y por caída, con su protección." },
      { href: "/calculadoras", title: `Las ${calculatorCount} calculadoras`, text: "REBT e ICT, con el paso a paso." },
    ],
  },
  {
    title: "En la obra",
    tools: [
      { href: "/acta-pruebas", title: "Acta de pruebas", text: "Aislamiento, tierra y diferenciales, comparados con la norma." },
      { href: "/partes", title: "Parte de trabajo", text: "Horas y material, firmado por el cliente en el móvil." },
      { href: "/agenda", title: "Agenda", text: "Clientes, citas y próximas inspecciones." },
      { href: "/en-la-obra", title: "Todo lo de la obra", short: "Más de la obra", text: "Etiquetas del cuadro y trabajos recientes." },
    ],
  },
];

/**
 * Índice de herramientas dibujado como el esquema unifilar de un cuadro: un
 * embarrado, una columna por grupo y cada herramienta en su derivación, con el
 * contacto que se cierra al pulsarla. En el móvil, los grupos cuelgan de una
 * sola línea.
 */
export function ToolDiagram() {
  return (
    <nav aria-label="Índice de herramientas" className="mt-8 grid lg:mt-10 lg:grid-cols-3">
      {toolGroups.map((group, groupIndex) => {
        const lastGroup = groupIndex === toolGroups.length - 1;
        return (
          <section
            key={group.title}
            aria-label={group.title}
            className={cn(
              "relative pb-3 lg:pt-9 lg:pr-6 lg:pb-0",
              // Móvil: la línea vertical sigue hasta el grupo siguiente
              !lastGroup && "max-lg:before:absolute max-lg:before:inset-y-0 max-lg:before:left-0 max-lg:before:w-[3px] max-lg:before:bg-primary",
              // Escritorio: el embarrado, de la primera bajada a la última
              !lastGroup && "lg:before:absolute lg:before:top-0 lg:before:left-0 lg:before:h-[5px] lg:before:w-full lg:before:bg-primary",
              lastGroup && "lg:before:absolute lg:before:top-0 lg:before:left-0 lg:before:h-[5px] lg:before:w-[3px] lg:before:bg-primary",
            )}
          >
            <span aria-hidden className="absolute top-0 left-0 h-9 w-[3px] bg-primary max-lg:hidden" />
            <h3 className="relative pt-1 pb-2 pl-5 text-2xl leading-tight font-extrabold">
              <span aria-hidden className="absolute top-0 bottom-0 left-0 w-[3px] bg-primary" />
              {group.title}
            </h3>
            <ul>
              {group.tools.map((tool, index) => {
                const last = index === group.tools.length - 1;
                return (
                  <li key={tool.href} className="relative">
                    <span aria-hidden className={cn("absolute top-0 left-0 w-[3px] bg-primary", last ? "h-[1.6875rem]" : "h-full")} />
                    <Link href={tool.href} className="circuit-link group flex min-h-[4.25rem] gap-3 rounded-r-control py-2 pr-2 transition-colors duration-150 hover:bg-card focus-visible:outline-offset-[-2px] active:bg-card">
                      <Contact className="text-primary" />
                      <span className="min-w-0 pt-0.5">
                        <span className="block text-[1.0625rem] leading-snug font-bold underline decoration-transparent underline-offset-4 transition-colors duration-150 group-hover:decoration-current">{tool.title}</span>
                        <span className="block text-[0.9375rem] leading-snug text-muted-foreground">{tool.text}</span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </nav>
  );
}
