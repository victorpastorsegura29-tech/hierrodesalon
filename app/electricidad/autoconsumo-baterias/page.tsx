import type { Metadata } from "next";
import { CalculatorPage } from "@/components/calculadora/calculator-page";
import { SelfConsumptionContent, selfConsumptionFaqs } from "@/content/calculadoras/autoconsumo-baterias";
import { calculatorPath, calculators } from "@/lib/calculadoras";
import { SelfConsumptionCalculator } from "./calculator";

const entry = calculators.find((calculator) => calculator.code === "E9")!;
const path = calculatorPath(entry);

const description =
  "Estima el autoconsumo, los excedentes, la batería que conviene y el ahorro de una instalación fotovoltaica, y comprueba la línea del inversor y los trámites.";

export const metadata: Metadata = {
  // Menos de 60 caracteres con el nombre del sitio
  title: "Calculadora de autoconsumo y baterías",
  description,
  alternates: { canonical: path },
};

export default function SelfConsumptionPage() {
  const related = calculators.filter((calculator) => ["E1", "E2", "E3"].includes(calculator.code));

  return (
    <CalculatorPage
      title={entry.title}
      description={description}
      norm="RD 244/2019 · RD 1699/2011 · ITC-BT-40"
      path={path}
      breadcrumbs={[{ href: "/", label: "Inicio" }, { href: "/calculadoras", label: "Calculadoras" }, { href: "/electricidad", label: "Electricidad" }, { label: entry.name }]}
      content={<SelfConsumptionContent />}
      faqs={selfConsumptionFaqs}
      related={related}
    >
      <SelfConsumptionCalculator />
    </CalculatorPage>
  );
}
