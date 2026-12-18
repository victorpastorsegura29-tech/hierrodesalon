import type { Metadata } from "next";
import { CalculatorPage } from "@/components/calculadora/calculator-page";
import { DishPointingContent, dishPointingFaqs } from "@/content/calculadoras/orientacion-parabolica";
import { calculatorPath, calculators } from "@/lib/calculadoras";
import { DishPointingCalculator } from "./calculator";

const entry = calculators.find((calculator) => calculator.code === "T6")!;
const path = calculatorPath(entry);

const description =
  "Azimut, elevación y giro del LNB para orientar una antena parabólica a Astra, Hispasat o Hot Bird desde cualquier punto de España.";

export const metadata: Metadata = {
  // Menos de 60 caracteres con el nombre del sitio
  title: "Orientar parabólica: azimut, elevación y LNB",
  description,
  alternates: { canonical: path },
};

export default function DishPointingPage() {
  const related = calculators.filter((calculator) => ["T1", "T5", "T2"].includes(calculator.code));

  return (
    <CalculatorPage
      title={entry.title}
      description={description}
      norm={entry.norm}
      path={path}
      breadcrumbs={[{ href: "/", label: "Inicio" }, { href: "/calculadoras", label: "Calculadoras" }, { href: "/ict", label: "Telecomunicaciones (ICT)" }, { label: entry.name }]}
      content={<DishPointingContent />}
      faqs={dishPointingFaqs}
      related={related}
    >
      <DishPointingCalculator />
    </CalculatorPage>
  );
}
