import type { Metadata } from "next";
import { CalculatorPage } from "@/components/calculadora/calculator-page";
import { DocRequirementContent, docRequirementFaqs } from "@/content/calculadoras/mtd-o-proyecto";
import { calculatorPath, calculators } from "@/lib/calculadoras";
import { DocRequirementCalculator } from "./calculator";

const entry = calculators.find((calculator) => calculator.code === "E12")!;
const path = calculatorPath(entry);

const description =
  "Averigua si tu instalación se legaliza con memoria técnica de diseño o necesita proyecto, y si pasa inspección inicial de un OCA.";

export const metadata: Metadata = {
  title: "¿Memoria técnica (MTD) o proyecto? ITC-BT-04",
  description,
  alternates: { canonical: path },
};

export default function DocRequirementPage() {
  const related = calculators.filter((calculator) => ["E4", "E11", "E10"].includes(calculator.code));
  return (
    <CalculatorPage
      title={entry.title}
      description={description}
      norm={entry.norm}
      path={path}
      breadcrumbs={[{ href: "/", label: "Inicio" }, { href: "/calculadoras", label: "Calculadoras" }, { href: "/electricidad", label: "Electricidad" }, { label: entry.name }]}
      content={<DocRequirementContent />}
      faqs={docRequirementFaqs}
      related={related}
    >
      <DocRequirementCalculator />
    </CalculatorPage>
  );
}
