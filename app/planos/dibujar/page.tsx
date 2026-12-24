import type { Metadata } from "next";
import { CalculatorPage } from "@/components/calculadora/calculator-page";
import { DrawPlanContent, drawPlanFaqs } from "@/content/calculadoras/dibujar-plano";
import { calculators } from "@/lib/calculadoras";
import { DrawApp } from "./dibujar-app";

const path = "/planos/dibujar";

const description = "Dibuja la planta de la vivienda desde el móvil con las medidas de la obra y pon los mecanismos que pide la ITC-BT-25.";

export const metadata: Metadata = {
  title: "Dibujar el plano eléctrico de una vivienda gratis",
  description,
  alternates: { canonical: path },
};

export default function DrawPlanPage() {
  const related = calculators.filter((calculator) => ["E5", "E2", "E8"].includes(calculator.code));

  return (
    <CalculatorPage
      title="Dibuja tu plano eléctrico"
      description={description}
      norm="REBT · ITC-BT-25"
      path={path}
      breadcrumbs={[{ href: "/", label: "Inicio" }, { href: "/planos", label: "Medición sobre plano" }, { label: "Dibujar un plano" }]}
      content={<DrawPlanContent />}
      faqs={drawPlanFaqs}
      related={related}
      nextSteps={[
        { href: "/planos", label: "Mide el cable en 3D", description: "Tu dibujo se abre en el modelo 3D, con los circuitos y los metros de tubo y de cable." },
        { href: "/documentos", label: "Haz la memoria", description: "Del plano medido salen los circuitos y el croquis del trazado, en el impreso de tu comunidad." },
        { href: "/cuadro", label: "Monta el cuadro", description: "Diferenciales y magnetotérmicos de esos circuitos, para cablearlos borna a borna." },
      ]}
    >
      <DrawApp />
    </CalculatorPage>
  );
}
