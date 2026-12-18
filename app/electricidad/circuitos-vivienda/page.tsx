import type { Metadata } from "next";
import { CalculatorPage } from "@/components/calculadora/calculator-page";
import { DwellingCircuitsContent, dwellingCircuitsFaqs } from "@/content/calculadoras/circuitos-vivienda";
import { calculatorPath, calculators } from "@/lib/calculadoras";
import { DwellingCircuitsTool } from "./calculator";

const entry = calculators.find((calculator) => calculator.code === "E5")!;
const path = calculatorPath(entry);

const description =
  "Calcula los circuitos mínimos de una vivienda (C1 a C12) con su magnetotérmico, sección y diferenciales, según la ITC-BT-25.";

export const metadata: Metadata = {
  // Menos de 60 caracteres con el nombre del sitio
  title: "Circuitos de una vivienda (ITC-BT-25)",
  description,
  alternates: { canonical: path },
};

export default function DwellingCircuitsPage() {
  const related = calculators.filter((calculator) => ["E4", "E1", "E2"].includes(calculator.code));

  return (
    <CalculatorPage
      title={entry.title}
      description={description}
      norm={entry.norm}
      path={path}
      breadcrumbs={[{ href: "/", label: "Inicio" }, { href: "/calculadoras", label: "Calculadoras" }, { href: "/electricidad", label: "Electricidad" }, { label: entry.name }]}
      content={<DwellingCircuitsContent />}
      faqs={dwellingCircuitsFaqs}
      related={related}
    >
      <DwellingCircuitsTool />
    </CalculatorPage>
  );
}
