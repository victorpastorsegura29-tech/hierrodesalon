import type { Metadata } from "next";
import { CalculatorPage } from "@/components/calculadora/calculator-page";
import { PlanMeasureContent, planMeasureFaqs } from "@/content/calculadoras/medicion-sobre-plano";
import { calculators } from "@/lib/calculadoras";
import { PlanWorkspace } from "./plan-workspace";

const path = "/planos";

const description =
  "Sube el DXF o el PDF de una vivienda, un local o un edificio y obtén el modelo 3D de la electricidad y la teleco con los metros de tubo y de cable.";

export const metadata: Metadata = {
  // Menos de 60 caracteres con el nombre del sitio
  title: "Medir cable y tubo desde un plano DXF o PDF",
  description,
  alternates: { canonical: path },
};

export default function PlanMeasurePage() {
  const related = calculators.filter((calculator) => ["E1", "E11", "E5"].includes(calculator.code));

  return (
    <CalculatorPage
      title="Medición de cable sobre plano"
      description={description}
      norm="REBT · ITC-BT-15, 25 y 28 · ICT"
      path={path}
      // Los metros de tubo y de cable son de Pro con planos
      free={false}
      breadcrumbs={[{ href: "/", label: "Inicio" }, { label: "Medición sobre plano" }]}
      content={<PlanMeasureContent />}
      faqs={planMeasureFaqs}
      related={related}
      nextSteps={[
        { href: "/cuadro", label: "Monta el cuadro", description: "Con «Montar el cuadro» los circuitos medidos entran en el simulador para cablearlos." },
        { href: "/presupuesto", label: "Haz el presupuesto", description: "Los metros de tubo y cable, los mecanismos y el cuadro, como partidas con tus precios." },
        { href: "/planos/bloques", label: "Descarga los bloques DXF", description: "Enchufes, luces y tomas de teleco que la medición reconoce siempre en tu plano." },
      ]}
    >
      <PlanWorkspace />
    </CalculatorPage>
  );
}
