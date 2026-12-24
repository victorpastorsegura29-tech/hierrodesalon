import Link from "next/link";
import { ArrowRight, Boxes, CalendarClock, ClipboardCheck, ClipboardList, FolderKanban, LayoutGrid, PencilRuler, Tags, WifiOff } from "lucide-react";
import { Reveal } from "@/components/ui/reveal";

/** Herramientas para el día a día de la obra, con el texto de su propia página. */
export const workTools = [
  {
    icon: FolderKanban,
    title: "Obras",
    text: "Cada obra con su presupuesto, memoria, actas, partes y citas, y lo que falta para cerrarla. Sin cuenta.",
    href: "/obras",
  },
  {
    icon: ClipboardCheck,
    title: "Acta de pruebas",
    text: "Aislamiento, continuidad, tierra y diferenciales, comprobados con el REBT y listos para el certificado.",
    href: "/acta-pruebas",
  },
  {
    icon: ClipboardList,
    title: "Partes de trabajo",
    text: "Trabajo hecho, horas y material, con la firma del cliente en el móvil.",
    href: "/partes",
  },
  {
    icon: CalendarClock,
    title: "Agenda",
    text: "Clientes, citas y el aviso de la inspección periódica de cada instalación (ITC-BT-05).",
    href: "/agenda",
  },
  {
    icon: PencilRuler,
    title: "Dibujar un plano",
    text: "La planta con tus medidas o calcada de una foto, con los mínimos de la ITC-BT-25, en PDF a escala y en DXF.",
    href: "/planos/dibujar",
  },
  {
    icon: LayoutGrid,
    title: "Cuadro eléctrico",
    text: "Diferenciales y magnetotérmicos según el REBT, telerruptores y minuteros. Cablea borna a borna y pruébalo.",
    href: "/cuadro",
  },
  {
    icon: Tags,
    title: "Etiquetas del cuadro",
    text: "Etiquetas a tamaño real, leyenda de circuitos y placa del instalador para imprimir.",
    href: "/electricidad/etiquetas-cuadro",
  },
  {
    icon: Boxes,
    title: "Bloques DXF gratis",
    text: "Símbolos de electricidad y teleco para tu CAD que la lectura de planos reconoce siempre.",
    href: "/planos/bloques",
  },
  {
    icon: WifiOff,
    title: "Sin cobertura",
    text: "Instálala en el móvil y úsala en sótanos y obras sin señal.",
    href: "/instalar",
  },
] as const;

/** Rejilla de herramientas de obra: icono, nombre, una línea y flecha. */
export function WorkTools() {
  return (
    <ul className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {workTools.map((tool, index) => (
        <Reveal as="li" key={tool.href} delay={index * 50}>
          <Link
            href={tool.href}
            className="group relative flex h-full gap-3.5 rounded-card border border-border bg-card p-4 pr-12 transition-[transform,border-color] duration-200 ease-out hover:-translate-y-0.5 hover:border-foreground active:translate-y-0 active:scale-[0.99] sm:p-5 sm:pr-12"
          >
            <span className="flex size-10 shrink-0 items-center justify-center rounded-control bg-muted text-foreground">
              <tool.icon aria-hidden className="size-5" />
            </span>
            <span className="min-w-0">
              <span className="block text-[1.0625rem] leading-snug font-bold text-foreground">{tool.title}</span>
              <span className="mt-1 block text-sm leading-relaxed text-muted-foreground">{tool.text}</span>
            </span>
            <ArrowRight
              aria-hidden
              className="absolute top-1/2 right-4 size-5 -translate-y-1/2 text-foreground transition-transform duration-200 ease-out group-hover:translate-x-1"
            />
          </Link>
        </Reveal>
      ))}
    </ul>
  );
}
