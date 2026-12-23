import type { Metadata } from "next";
import { CalculatorPage } from "@/components/calculadora/calculator-page";
import { EarthContent, earthFaqs } from "@/content/calculadoras/puesta-a-tierra";
import { calculatorPath, calculators } from "@/lib/calculadoras";
import { EarthCalculator } from "./calculator";

const entry = calculators.find((calculator) => calculator.code === "E6")!;
const path = calculatorPath(entry);

const description =
  "Estima la resistencia de tierra de picas, placas o conductor enterrado según el terreno, y te dice cuántas picas faltan para llegar al valor que buscas.";

export const metadata: Metadata = {
  // Menos de 60 caracteres con el nombre del sitio
  title: "Puesta a tierra: picas y resistencia",
  description,
  alternates: { canonical: path },
};

export default function EarthPage() {
  const related = calculators.filter((calculator) => ["E2", "E5", "E11"].includes(calculator.code));

  return (
    <CalculatorPage
      title={entry.title}
      description={description}
      norm={entry.norm}
      path={path}
      breadcrumbs={[{ href: "/", label: "Inicio" }, { href: "/calculadoras", label: "Calculadoras" }, { href: "/electricidad", label: "Electricidad" }, { label: entry.name }]}
      content={<EarthContent />}
      faqs={earthFaqs}
      nextSteps={[
        {
          href: "/acta-pruebas",
          label: "Apunta la tierra que has medido",
          description: "El acta de pruebas compara la resistencia medida con el diferencial y te dice si cumple.",
        },
      ]}
      related={related}
    >
      <EarthCalculator />
    </CalculatorPage>
  );
}
