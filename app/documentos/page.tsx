import type { Metadata } from "next";
import { CalculatorPage } from "@/components/calculadora/calculator-page";
import { DocumentContent, documentFaqs } from "@/content/calculadoras/documentos-cie-mtd";
import { calculators } from "@/lib/calculadoras";
import { DocumentWorkspace } from "./workspace";

const path = "/documentos";

const description =
  "Rellena los datos de la instalación y obtén la memoria técnica de diseño, el esquema unifilar, los cálculos y el certificado de instalación, listos en PDF.";

export const metadata: Metadata = {
  // Menos de 60 caracteres con el nombre del sitio
  title: "Memoria técnica (MTD) y boletín eléctrico",
  description,
  alternates: { canonical: path },
};

export default function DocumentsPage() {
  const related = calculators.filter((calculator) => ["E1", "E2", "E5"].includes(calculator.code));

  return (
    <CalculatorPage
      compactOnMobile
      title="Memoria técnica de diseño y certificado de instalación"
      description={description}
      norm="REBT · ITC-BT-04, 05, 15, 19 y 25"
      path={path}
      breadcrumbs={[{ href: "/", label: "Inicio" }, { label: "Memoria y certificado" }]}
      content={<DocumentContent />}
      faqs={documentFaqs}
      related={related}
      nextSteps={[
        { href: "/acta-pruebas", label: "Apunta las pruebas", description: "Lo que midas en la obra pasa solo al certificado y a la memoria." },
        { href: "/cuadro", label: "Monta el cuadro", description: "Cablea el cuadro de la vivienda o del local y comprueba que cumple." },
        { href: "/presupuesto", label: "Haz el presupuesto", description: "Las mismas partidas de la obra con tus precios, en PDF para el cliente." },
      ]}
    >
      <DocumentWorkspace />
    </CalculatorPage>
  );
}
