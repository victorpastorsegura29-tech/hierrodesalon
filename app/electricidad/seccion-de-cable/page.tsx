import type { Metadata } from "next";
import Link from "next/link";
import { CalculatorPage } from "@/components/calculadora/calculator-page";
import { Notice } from "@/components/calculadora/notice";
import { CableSectionContent, cableSectionFaqs } from "@/content/calculadoras/seccion-de-cable";
import { calculatorPath, calculators } from "@/lib/calculadoras";
import { DEMO_AMPACITY_DATA } from "@/lib/demo/intensidades-de-prueba";
import { NORMATIVE_AMPACITY_DATA } from "@/lib/normativa/intensidades";
import { CableSectionTool } from "./calculator";

const entry = calculators.find((calculator) => calculator.code === "E2")!;
const path = calculatorPath(entry);

const description =
  "Calcula la sección de un cable por intensidad admisible y por caída de tensión, con el magnetotérmico y el conductor de protección.";

export const metadata: Metadata = {
  // Menos de 60 caracteres con el nombre del sitio
  title: "Calculadora de sección de cable (REBT)",
  description,
  alternates: { canonical: path },
};

// Las intensidades admisibles salen de /lib/normativa/intensidades.ts (ITC-BT-19,
// ITC-BT-07 y Guía Técnica del Ministerio). Si algún día ese archivo se quedara sin tablas:
//   · en la web publicada, la calculadora se mostraría como pendiente;
//   · en el ordenador (npm run dev), funcionaría con unas tablas inventadas y
//     un aviso bien visible, para poder probarla.
const hasRealTables = NORMATIVE_AMPACITY_DATA.tables.length > 0;
const useDemoTables = !hasRealTables && process.env.NODE_ENV === "development";

export default function CableSectionPage() {
  const related = calculators.filter((calculator) => ["E1", "E11", "E5"].includes(calculator.code));

  return (
    <CalculatorPage
      title={entry.title}
      description={description}
      norm="REBT · ITC-BT-19 e ITC-BT-07"
      path={path}
      breadcrumbs={[{ href: "/", label: "Inicio" }, { href: "/calculadoras", label: "Calculadoras" }, { href: "/electricidad", label: "Electricidad" }, { label: entry.name }]}
      content={<CableSectionContent />}
      faqs={cableSectionFaqs}
      related={related}
    >
      {hasRealTables || useDemoTables ? (
        // Las tablas de la norma las lleva la propia calculadora: así no se repiten en la página
        <CableSectionTool data={useDemoTables ? DEMO_AMPACITY_DATA : undefined} demo={useDemoTables} />
      ) : (
        <Notice title="Calculadora en preparación" className="max-w-3xl">
          Estamos cargando y revisando las tablas de intensidades admisibles que necesita este cálculo. Mientras tanto,
          puedes comprobar la caída de tensión de una sección concreta con la{" "}
          <Link href="/electricidad/caida-de-tension" className="font-semibold text-primary-text underline underline-offset-4">
            calculadora de caída de tensión
          </Link>
          .
        </Notice>
      )}
    </CalculatorPage>
  );
}
