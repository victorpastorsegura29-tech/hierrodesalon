import type { Metadata } from "next";
import { CalculatorPage } from "@/components/calculadora/calculator-page";
import {
  PanelLabelsContent,
  panelLabelsFaqs,
} from "@/content/calculadoras/etiquetas-cuadro";
import { calculatorPath, calculators } from "@/lib/calculadoras";
import { PanelLabelsTool } from "./generator";

const entry = calculators.find((calculator) => calculator.code === "E8")!;
const path = calculatorPath(entry);

const description =
  "Imprime las etiquetas del cuadro eléctrico a tamaño real, la leyenda de circuitos y la placa del instalador (ITC-BT-26).";

export const metadata: Metadata = {
  // Menos de 60 caracteres con el nombre del sitio
  title: "Etiquetas del cuadro eléctrico",
  description,
  alternates: { canonical: path },
};

export default function PanelLabelsPage() {
  const related = calculators.filter((calculator) =>
    ["E5", "E4", "E1"].includes(calculator.code),
  );

  return (
    <CalculatorPage
      title={entry.title}
      description={description}
      norm={entry.norm}
      path={path}
      breadcrumbs={[
        { href: "/", label: "Inicio" },
        { href: "/calculadoras", label: "Calculadoras" },
        { href: "/electricidad", label: "Electricidad" },
        { label: entry.name },
      ]}
      content={<PanelLabelsContent />}
      faqs={panelLabelsFaqs}
      related={related}
    >
      <PanelLabelsTool />
    </CalculatorPage>
  );
}
