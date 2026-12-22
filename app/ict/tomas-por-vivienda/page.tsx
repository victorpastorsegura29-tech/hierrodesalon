import type { Metadata } from "next";
import { CalculatorPage } from "@/components/calculadora/calculator-page";
import { OutletsContent, outletsFaqs } from "@/content/calculadoras/tomas-por-vivienda";
import { calculatorPath, calculators } from "@/lib/calculadoras";
import { OutletsCalculator } from "./calculator";

const entry = calculators.find((calculator) => calculator.code === "T2")!;
const path = calculatorPath(entry);

const description =
  "Calcula los registros de toma mínimos de pares trenzados (RJ45), coaxial de TBA y coaxial de RTV de una vivienda, local u oficina según la ICT.";

export const metadata: Metadata = {
  // Menos de 60 caracteres con el nombre del sitio
  title: "Tomas ICT por vivienda: calculadora",
  description,
  alternates: { canonical: path },
};

export default function OutletsPage() {
  const related = calculators.filter((calculator) => ["T1", "T6", "E5"].includes(calculator.code));

  return (
    <CalculatorPage
      title={entry.title}
      description={description}
      norm={entry.norm}
      path={path}
      breadcrumbs={[{ href: "/", label: "Inicio" }, { href: "/calculadoras", label: "Calculadoras" }, { href: "/ict", label: "Telecomunicaciones (ICT)" }, { label: entry.name }]}
      content={<OutletsContent />}
      faqs={outletsFaqs}
      related={related}
    >
      <OutletsCalculator />
    </CalculatorPage>
  );
}
