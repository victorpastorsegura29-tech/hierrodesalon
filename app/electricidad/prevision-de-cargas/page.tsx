import type { Metadata } from "next";
import { CalculatorPage } from "@/components/calculadora/calculator-page";
import { LoadForecastContent, loadForecastFaqs } from "@/content/calculadoras/prevision-de-cargas";
import { calculatorPath, calculators } from "@/lib/calculadoras";
import { LoadForecastCalculator } from "./calculator";

const entry = calculators.find((calculator) => calculator.code === "E4")!;
const path = calculatorPath(entry);

const description =
  "Calcula la potencia a prever en una vivienda, en un edificio con locales, garaje y recarga de coches, o en uno de oficinas o naves, según la ITC-BT-10.";

export const metadata: Metadata = {
  // Menos de 60 caracteres con el nombre del sitio
  title: "Previsión de cargas ITC-BT-10: calculadora",
  description,
  alternates: { canonical: path },
};

export default function LoadForecastPage() {
  const related = calculators.filter((calculator) => ["E5", "E12", "E1"].includes(calculator.code));

  return (
    <CalculatorPage
      title={entry.title}
      description={description}
      norm={entry.norm}
      path={path}
      breadcrumbs={[{ href: "/", label: "Inicio" }, { href: "/calculadoras", label: "Calculadoras" }, { href: "/electricidad", label: "Electricidad" }, { label: entry.name }]}
      content={<LoadForecastContent />}
      faqs={loadForecastFaqs}
      related={related}
    >
      <LoadForecastCalculator />
    </CalculatorPage>
  );
}
