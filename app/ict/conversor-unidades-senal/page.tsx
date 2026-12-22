import type { Metadata } from "next";
import { CalculatorPage } from "@/components/calculadora/calculator-page";
import { SignalUnitsContent, signalUnitsFaqs } from "@/content/calculadoras/conversor-unidades-senal";
import { calculatorPath, calculators } from "@/lib/calculadoras";
import { SignalUnitsCalculator } from "./calculator";

const entry = calculators.find((calculator) => calculator.code === "T5")!;
const path = calculatorPath(entry);

const description =
  "Convierte niveles de señal entre dBµV, dBmV, dBm y mW sobre 75 Ω, con la fórmula y el paso a paso.";

export const metadata: Metadata = {
  // Menos de 60 caracteres con el nombre del sitio
  title: "Conversor dBµV, dBmV, dBm y mW (75 Ω)",
  description,
  alternates: { canonical: path },
};

export default function SignalUnitsPage() {
  const related = calculators.filter((calculator) => ["T1", "T2", "T6"].includes(calculator.code));

  return (
    <CalculatorPage
      title={entry.title}
      description={description}
      norm={entry.norm}
      path={path}
      breadcrumbs={[{ href: "/", label: "Inicio" }, { href: "/calculadoras", label: "Calculadoras" }, { href: "/ict", label: "Telecomunicaciones (ICT)" }, { label: entry.name }]}
      content={<SignalUnitsContent />}
      faqs={signalUnitsFaqs}
      related={related}
    >
      <SignalUnitsCalculator />
    </CalculatorPage>
  );
}
