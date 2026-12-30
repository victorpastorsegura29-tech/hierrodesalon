import type { Metadata } from "next";
import { CalculatorPage } from "@/components/calculadora/calculator-page";
import { CompensationContent, compensationFaqs } from "@/content/calculadoras/factor-de-potencia";
import { calculatorPath, calculators } from "@/lib/calculadoras";
import { CompensationCalculator } from "./calculator";

const entry = calculators.find((calculator) => calculator.code === "E7")!;
const path = calculatorPath(entry);

const description =
  "Calcula los kvar de la batería de condensadores, con tus medidas o con la factura, y lo que dejas de pagar por la energía reactiva.";

export const metadata: Metadata = {
  // Menos de 60 caracteres con el nombre del sitio
  title: "Factor de potencia y condensadores",
  description,
  alternates: { canonical: path },
};

export default function CompensationPage() {
  const related = calculators.filter((calculator) => ["E3", "E2", "E9"].includes(calculator.code));

  return (
    <CalculatorPage
      title={entry.title}
      description={description}
      norm={entry.norm}
      path={path}
      breadcrumbs={[{ href: "/", label: "Inicio" }, { href: "/calculadoras", label: "Calculadoras" }, { href: "/electricidad", label: "Electricidad" }, { label: entry.name }]}
      content={<CompensationContent />}
      faqs={compensationFaqs}
      related={related}
    >
      <CompensationCalculator />
    </CalculatorPage>
  );
}
