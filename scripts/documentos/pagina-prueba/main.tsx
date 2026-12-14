// Página de prueba de /documentos fuera de la web: la misma herramienta, con
// una barra mínima y los impresos servidos junto a la página.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { DocumentWorkspace } from "@/app/documentos/workspace";
import { CalculatorPage } from "@/components/calculadora/calculator-page";
import { Notice } from "@/components/calculadora/notice";
import { Logo } from "@/components/layout/logo";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { DocumentContent, documentFaqs } from "@/content/calculadoras/documentos-cie-mtd";

function App() {
  return (
    <>
      <header className="sticky top-0 z-40 h-16">
        <div aria-hidden className="absolute inset-0 origin-top border-b border-border bg-background/80 backdrop-blur-md" />
        <div className="relative mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <span className="-ml-1 flex min-h-12 items-center rounded-control px-1">
            <Logo />
          </span>
          <ThemeToggle />
        </div>
      </header>
      <main id="contenido" className="flex-1">
        <CalculatorPage
          title="Memoria técnica de diseño y certificado de instalación"
          description="Rellena los datos de la instalación y obtén la memoria técnica de diseño, el esquema unifilar, los cálculos y el borrador del certificado, listos en PDF."
          norm="REBT · ITC-BT-04, 05, 15, 19 y 25"
          breadcrumbs={[{ label: "Página de prueba" }]}
          content={<DocumentContent />}
          faqs={documentFaqs}
        >
          <Notice title="Página de prueba privada" className="mb-6">
            Es la herramienta que irá en la web, para probarla antes de publicarla. Lo que escribas se queda en este navegador y el PDF se hace aquí mismo.
          </Notice>
          <DocumentWorkspace assetBase="." />
        </CalculatorPage>
      </main>
    </>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
