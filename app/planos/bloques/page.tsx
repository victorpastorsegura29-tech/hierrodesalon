import type { Metadata } from "next";
import { CalculatorPage } from "@/components/calculadora/calculator-page";
import { BlockLibraryContent, blockLibraryFaqs } from "@/content/calculadoras/bloques-dxf";
import { BlockLibrary } from "./biblioteca";

const path = "/planos/bloques";

const description =
  "Bloques DXF gratis de electricidad y telecomunicaciones (enchufes, luces, mecanismos, tomas RTV, RJ45, PAU, CGP y recintos) que la medición sobre plano reconoce siempre.";

export const metadata: Metadata = {
  // Menos de 60 caracteres con el nombre del sitio
  title: "Bloques DXF gratis de electricidad y teleco",
  description,
  alternates: { canonical: path },
};

export default function BlockLibraryPage() {
  return (
    <CalculatorPage
      title="Bloques DXF de electricidad y teleco"
      description={description}
      norm="Símbolos de planta · REBT · ICT"
      path={path}
      breadcrumbs={[{ href: "/", label: "Inicio" }, { href: "/planos", label: "Medición sobre plano" }, { label: "Bloques DXF" }]}
      content={<BlockLibraryContent />}
      faqs={blockLibraryFaqs}
    >
      <BlockLibrary />
    </CalculatorPage>
  );
}
