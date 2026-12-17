import type { Metadata } from "next";
import { CalculatorPage } from "@/components/calculadora/calculator-page";
import { BudgetWorkspace } from "./workspace";

const path = "/presupuesto";

const description = "Presupuesto de la instalación eléctrica con tus precios y listo en PDF: escribe las partidas a mano o saca los metros, mecanismos y cuadro del plano medido.";

export const metadata: Metadata = {
  title: "Presupuesto de instalación eléctrica, a mano o desde el plano",
  description,
  alternates: { canonical: path },
};

export default function BudgetPage() {
  return (
    <CalculatorPage
      title="Presupuesto"
      description={description}
      norm="A mano o desde el plano · ITC-BT-15 y 25"
      path={path}
      breadcrumbs={[{ href: "/", label: "Inicio" }, { label: "Presupuesto" }]}
    >
      <BudgetWorkspace />
    </CalculatorPage>
  );
}
