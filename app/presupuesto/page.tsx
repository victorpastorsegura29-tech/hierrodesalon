import type { Metadata } from "next";
import { CalculatorPage } from "@/components/calculadora/calculator-page";
import { BudgetWorkspace } from "./workspace";

const path = "/presupuesto";

const description = "Presupuesto de la instalación eléctrica con tus precios y listo en PDF: escribe las partidas a mano o saca los metros, mecanismos y cuadro del plano medido.";

export const metadata: Metadata = {
  title: "Presupuesto de instalación eléctrica en PDF",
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
      nextSteps={[
        { href: "/planos", label: "Mide el plano", description: "Sube el DXF o el PDF y los metros de tubo y cable entran como partidas." },
        { href: "/cuadro", label: "Monta el cuadro", description: "Cablea el cuadro y llévalo al presupuesto con su caja, diferenciales y PIA." },
        { href: "/partes", label: "Firma el parte de trabajo", description: "Horas y material de cada día, firmados por el cliente en el móvil." },
      ]}
    >
      <BudgetWorkspace />
    </CalculatorPage>
  );
}
