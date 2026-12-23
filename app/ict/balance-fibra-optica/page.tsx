import type { Metadata } from "next";
import { CalculatorPage } from "@/components/calculadora/calculator-page";
import { FiberContent, fiberFaqs } from "@/content/calculadoras/balance-fibra-optica";
import { calculatorPath, calculators } from "@/lib/calculadoras";
import { FiberCalculator } from "./calculator";

const entry = calculators.find((calculator) => calculator.code === "T4")!;
const path = calculatorPath(entry);

const description =
  "Atenuación de la fibra del edificio comparada con la ICT, potencia que llega con divisores y número de fibras del cable de reparto.";

export const metadata: Metadata = {
  // Menos de 60 caracteres con el nombre del sitio
  title: "Atenuación y balance de fibra óptica",
  description,
  alternates: { canonical: path },
};

export default function FiberPage() {
  const related = calculators.filter((calculator) => ["T3", "T5", "T2"].includes(calculator.code));

  return (
    <CalculatorPage
      title={entry.title}
      description={description}
      norm={entry.norm}
      path={path}
      breadcrumbs={[{ href: "/", label: "Inicio" }, { href: "/calculadoras", label: "Calculadoras" }, { href: "/ict", label: "Telecomunicaciones (ICT)" }, { label: entry.name }]}
      content={<FiberContent />}
      faqs={fiberFaqs}
      related={related}
    >
      <FiberCalculator />
    </CalculatorPage>
  );
}
