import { CircuitList } from "@/components/esquemas/circuit-list";

/** Herramientas para el día a día de la obra, con el texto de su propia página. */
export const workTools = [
  {
    title: "Obras",
    text: "Cada obra con su presupuesto, memoria, actas, partes y citas, y lo que falta para cerrarla. Sin cuenta.",
    href: "/obras",
  },
  {
    title: "Acta de pruebas",
    text: "Aislamiento, continuidad, tierra y diferenciales, comprobados con el REBT y listos para el certificado.",
    href: "/acta-pruebas",
  },
  {
    title: "Partes de trabajo",
    text: "Trabajo hecho, horas y material, con la firma del cliente en el móvil.",
    href: "/partes",
  },
  {
    title: "Agenda",
    text: "Clientes, citas y el aviso de la inspección periódica de cada instalación (ITC-BT-05).",
    href: "/agenda",
  },
  {
    title: "Dibujar un plano",
    text: "La planta con tus medidas o calcada de una foto, con los mínimos de la ITC-BT-25, en PDF a escala y en DXF.",
    href: "/planos/dibujar",
  },
  {
    title: "Cuadro eléctrico",
    text: "Diferenciales y magnetotérmicos según el REBT, telerruptores y minuteros. Cablea borna a borna y pruébalo.",
    href: "/cuadro",
  },
  {
    title: "Etiquetas del cuadro",
    text: "Etiquetas a tamaño real, leyenda de circuitos y placa del instalador para imprimir.",
    href: "/electricidad/etiquetas-cuadro",
  },
  {
    title: "Bloques DXF gratis",
    text: "Símbolos de electricidad y teleco para tu CAD que la lectura de planos reconoce siempre.",
    href: "/planos/bloques",
  },
  {
    title: "Sin cobertura",
    text: "Instálala en el móvil y úsala en sótanos y obras sin señal.",
    href: "/instalar",
  },
] as const;

/** Índice de herramientas de obra, dibujado como el unifilar de la portada. */
export function WorkTools() {
  return <CircuitList className="mt-10" label="Herramientas para la obra" items={workTools.map((tool) => ({ key: tool.href, ...tool }))} />;
}
