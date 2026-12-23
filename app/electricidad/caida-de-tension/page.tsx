import type { Metadata } from "next";
import { CalculatorPage } from "@/components/calculadora/calculator-page";
import { VoltageDropContent, voltageDropFaqs } from "@/content/calculadoras/caida-de-tension";
import { calculatorPath, calculators } from "@/lib/calculadoras";
import { VoltageDropTool } from "./calculator";

const entry = calculators.find((calculator) => calculator.code === "E1")!;
const path = calculatorPath(entry);

const description =
  "Calcula la caída de tensión de una línea monofásica o trifásica en voltios y en %, y compárala con el límite del REBT para su tramo.";

export const metadata: Metadata = {
  // Menos de 60 caracteres con el nombre del sitio
  title: "Calculadora de caída de tensión (REBT)",
  description,
  alternates: { canonical: path },
};

export default function VoltageDropPage() {
  const related = calculators.filter((calculator) => ["E2", "E3", "E5"].includes(calculator.code));

  return (
    <CalculatorPage
      title={entry.title}
      description={description}
      norm="REBT · ITC-BT-19 · ITC-BT-15 · ITC-BT-14"
      path={path}
      compactOnMobile
      breadcrumbs={[{ href: "/", label: "Inicio" }, { href: "/calculadoras", label: "Calculadoras" }, { href: "/electricidad", label: "Electricidad" }, { label: entry.name }]}
      content={<VoltageDropContent />}
      faqs={voltageDropFaqs}
      related={related}
    >
      <VoltageDropTool />
    </CalculatorPage>
  );
}
