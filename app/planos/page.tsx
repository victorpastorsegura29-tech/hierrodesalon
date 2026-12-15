import type { Metadata } from "next";
import { CalculatorPage } from "@/components/calculadora/calculator-page";
import { PlanMeasureContent, planMeasureFaqs } from "@/content/calculadoras/medicion-sobre-plano";
import { calculators } from "@/lib/calculadoras";
import { PlanWorkspace } from "./plan-workspace";

const path = "/planos";

const description =
  "Sube el DXF o el PDF de una vivienda, un local o un edificio entero y obtén el modelo 3D de la electricidad y las telecomunicaciones, con los metros de tubo y de cable.";

export const metadata: Metadata = {
  // Menos de 60 caracteres con el nombre del sitio
  title: "Medir cable y tubo desde un plano DXF o PDF",
  description,
  alternates: { canonical: path },
};

export default function PlanMeasurePage() {
  const related = calculators.filter((calculator) => ["E1", "E2", "E5"].includes(calculator.code));

  return (
    <CalculatorPage
      title="Medición de cable sobre plano"
      description={description}
      norm="REBT · ITC-BT-15, 25 y 28 · ICT"
      path={path}
      breadcrumbs={[{ href: "/", label: "Inicio" }, { label: "Medición sobre plano" }]}
      content={<PlanMeasureContent />}
      faqs={planMeasureFaqs}
      related={related}
    >
      <PlanWorkspace />
    </CalculatorPage>
  );
}
