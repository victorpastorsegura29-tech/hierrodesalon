import type { Metadata } from "next";
import { CalculatorPage } from "@/components/calculadora/calculator-page";
import { IctConduitsContent, ictConduitsFaqs } from "@/content/calculadoras/canalizaciones-ict";
import { calculatorPath, calculators } from "@/lib/calculadoras";
import { IctConduitsCalculator } from "./calculator";

const entry = calculators.find((calculator) => calculator.code === "T3")!;
const path = calculatorPath(entry);

const description =
  "Tubos de cada canalización de la ICT y medidas mínimas de arquetas, recintos y registros, según los usuarios del edificio.";

export const metadata: Metadata = {
  // Menos de 60 caracteres con el nombre del sitio
  title: "Canalizaciones de la ICT: tubos y RIT",
  description,
  alternates: { canonical: path },
};

export default function IctConduitsPage() {
  const related = calculators.filter((calculator) => ["T2", "T4", "T1"].includes(calculator.code));

  return (
    <CalculatorPage
      title={entry.title}
      description={description}
      norm={entry.norm}
      path={path}
      breadcrumbs={[{ href: "/", label: "Inicio" }, { href: "/calculadoras", label: "Calculadoras" }, { href: "/ict", label: "Telecomunicaciones (ICT)" }, { label: entry.name }]}
      content={<IctConduitsContent />}
      faqs={ictConduitsFaqs}
      nextSteps={[
        {
          href: "/planos",
          label: "Mide los tubos sobre el plano",
          description: "Con el plano en DXF o PDF, los metros de canalización y las tomas de telecomunicaciones de cada vivienda.",
        },
      ]}
      related={related}
    >
      <IctConduitsCalculator />
    </CalculatorPage>
  );
}
