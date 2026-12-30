import type { Metadata } from "next";
import { CalculatorPage } from "@/components/calculadora/calculator-page";
import { SignalLevelsContent, signalLevelsFaqs } from "@/content/calculadoras/niveles-de-senal";
import { calculatorPath, calculators } from "@/lib/calculadoras";
import { SignalLevelsCalculator } from "./calculator";

const entry = calculators.find((calculator) => calculator.code === "T1")!;
const path = calculatorPath(entry);

const description =
  "Calcula el nivel de señal en cada toma de la red de RTV de una ICT, planta a planta, con la toma más favorable y la más desfavorable.";

export const metadata: Metadata = {
  // Menos de 60 caracteres con el nombre del sitio
  title: "Niveles de señal en tomas RTV (ICT)",
  description,
  alternates: { canonical: path },
};

export default function SignalLevelsPage() {
  const related = calculators.filter((calculator) => ["T5", "T2", "T6"].includes(calculator.code));

  return (
    <CalculatorPage
      title={entry.title}
      description={description}
      norm={entry.norm}
      path={path}
      breadcrumbs={[{ href: "/", label: "Inicio" }, { href: "/calculadoras", label: "Calculadoras" }, { href: "/ict", label: "Telecomunicaciones (ICT)" }, { label: entry.name }]}
      content={<SignalLevelsContent />}
      faqs={signalLevelsFaqs}
      related={related}
    >
      <SignalLevelsCalculator />
    </CalculatorPage>
  );
}
