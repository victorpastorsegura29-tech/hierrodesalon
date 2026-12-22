import type { Metadata } from "next";
import { CalculatorPage } from "@/components/calculadora/calculator-page";
import { PowerContent, powerFaqs } from "@/content/calculadoras/potencia-intensidad-tension";
import { calculatorPath, calculators } from "@/lib/calculadoras";
import { PowerCalculator } from "./calculator";

const entry = calculators.find((calculator) => calculator.code === "E3")!;
const path = calculatorPath(entry);

const description =
  "Calcula la potencia, la intensidad o la tensión a partir de las otras dos, en monofásica y en trifásica, con el cos φ.";

export const metadata: Metadata = {
  // Menos de 60 caracteres con el nombre del sitio
  title: "Calcular potencia, intensidad y tensión",
  description,
  alternates: { canonical: path },
};

export default function PowerPage() {
  const related = calculators.filter((calculator) => ["E1", "E2", "E9"].includes(calculator.code));

  return (
    <CalculatorPage
      title={entry.title}
      description={description}
      norm={entry.norm}
      path={path}
      breadcrumbs={[{ href: "/", label: "Inicio" }, { href: "/calculadoras", label: "Calculadoras" }, { href: "/electricidad", label: "Electricidad" }, { label: entry.name }]}
      content={<PowerContent />}
      faqs={powerFaqs}
      related={related}
    >
      <PowerCalculator />
    </CalculatorPage>
  );
}
