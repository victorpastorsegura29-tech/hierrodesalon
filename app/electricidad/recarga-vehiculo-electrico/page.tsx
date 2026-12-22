import type { Metadata } from "next";
import { CalculatorPage } from "@/components/calculadora/calculator-page";
import { EvChargingContent, evChargingFaqs } from "@/content/calculadoras/recarga-vehiculo-electrico";
import { calculatorPath, calculators } from "@/lib/calculadoras";
import { EvChargingCalculator } from "./calculator";

const entry = calculators.find((calculator) => calculator.code === "E10")!;
const path = calculatorPath(entry);

const description =
  "Calcula el circuito C13 de recarga de un coche eléctrico en una vivienda o la previsión de cargas del garaje de un edificio, según la ITC-BT-52.";

export const metadata: Metadata = {
  // Menos de 60 caracteres con el nombre del sitio
  title: "Recarga de coche eléctrico ITC-BT-52",
  description,
  alternates: { canonical: path },
};

export default function EvChargingPage() {
  const related = calculators.filter((calculator) => ["E4", "E9", "E5"].includes(calculator.code));

  return (
    <CalculatorPage
      title={entry.title}
      description={description}
      norm={entry.norm}
      path={path}
      breadcrumbs={[{ href: "/", label: "Inicio" }, { href: "/calculadoras", label: "Calculadoras" }, { href: "/electricidad", label: "Electricidad" }, { label: entry.name }]}
      content={<EvChargingContent />}
      faqs={evChargingFaqs}
      related={related}
    >
      <EvChargingCalculator />
    </CalculatorPage>
  );
}
