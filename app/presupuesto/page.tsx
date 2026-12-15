import type { Metadata } from "next";
import { CalculatorPage } from "@/components/calculadora/calculator-page";
import { BudgetWorkspace } from "./workspace";

const path = "/presupuesto";

const description = "Presupuesto de la instalación eléctrica con los metros, mecanismos y cuadro medidos sobre el plano, con tus precios y listo en PDF.";

export const metadata: Metadata = {
  title: "Presupuesto de instalación desde el plano",
  description,
  alternates: { canonical: path },
};

export default function BudgetPage() {
  return (
    <CalculatorPage
      title="Presupuesto desde el plano"
      description={description}
      norm="Medición sobre plano · ITC-BT-15 y 25"
      path={path}
      breadcrumbs={[{ href: "/", label: "Inicio" }, { href: "/planos", label: "Medición sobre plano" }, { label: "Presupuesto" }]}
    >
      <BudgetWorkspace />
    </CalculatorPage>
  );
}
