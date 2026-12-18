import type { Metadata } from "next";
import { CalculatorPage } from "@/components/calculadora/calculator-page";
import { ConduitContent, conduitFaqs } from "@/content/calculadoras/diametro-de-tubo";
import { calculatorPath, calculators } from "@/lib/calculadoras";
import { ConduitCalculator } from "./calculator";

const entry = calculators.find((calculator) => calculator.code === "E11")!;
const path = calculatorPath(entry);

const description =
  "Diámetro mínimo del tubo para tus conductores en superficie, empotrado o enterrado, con las tablas de la ITC-BT-21.";

export const metadata: Metadata = {
  title: "Calculadora del diámetro de tubo (ITC-BT-21)",
  description,
  alternates: { canonical: path },
};

export default function ConduitPage() {
  const related = calculators.filter((calculator) => ["E2", "E5", "E12"].includes(calculator.code));
  return (
    <CalculatorPage
      title={entry.title}
      description={description}
      norm={entry.norm}
      path={path}
      breadcrumbs={[{ href: "/", label: "Inicio" }, { href: "/calculadoras", label: "Calculadoras" }, { href: "/electricidad", label: "Electricidad" }, { label: entry.name }]}
      content={<ConduitContent />}
      faqs={conduitFaqs}
      related={related}
    >
      <ConduitCalculator />
    </CalculatorPage>
  );
}
