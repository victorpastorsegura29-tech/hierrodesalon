import type { Metadata } from "next";
import { CalculatorPage } from "@/components/calculadora/calculator-page";
import { DrawApp } from "./dibujar-app";

const path = "/planos/dibujar";

const description = "Dibuja la planta de la vivienda desde el móvil con las medidas de la obra y pon los mecanismos que pide la ITC-BT-25.";

export const metadata: Metadata = {
  title: "Dibujar el plano eléctrico de una vivienda gratis",
  description,
  alternates: { canonical: path },
};

export default function DrawPlanPage() {
  return (
    <CalculatorPage title="Dibuja tu plano eléctrico" description={description} norm="REBT · ITC-BT-25" path={path} breadcrumbs={[{ href: "/", label: "Inicio" }, { href: "/planos", label: "Medición sobre plano" }, { label: "Dibujar un plano" }]}>
      <DrawApp />
    </CalculatorPage>
  );
}
