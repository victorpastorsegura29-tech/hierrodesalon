import type { Metadata } from "next";
import { NormSources } from "@/components/confianza/norm-sources";
import { NormTag } from "@/components/confianza/norm-tag";
import { ToolStructuredData } from "@/components/confianza/tool-structured-data";
import { NextSteps } from "@/components/inicio/next-steps";
import { guides, guidesForTool } from "@/content/guias/guias";
import { ActaApp } from "./acta-app";

const path = "/acta-pruebas";
const description =
  "Apunta en la obra el aislamiento, la continuidad, la tierra y los diferenciales. Comprueba cada medida con el REBT y pásalas al certificado y a la memoria.";
const norm = "REBT · ITC-BT-19 · ITC-BT-18 · ITC-BT-24";

export const metadata: Metadata = {
  title: "Acta de pruebas en el móvil",
  description,
  alternates: { canonical: path },
};

/** Guías de las pruebas: las que llevan aquí y la de la inspección periódica. */
const actaGuides = [...guidesForTool(path), ...guides.filter((guide) => guide.slug === "inspeccion-periodica-instalacion-electrica")].slice(0, 3);

export default function ActaPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 pt-8 pb-20 sm:px-6 lg:pt-12">
      <ToolStructuredData name="Acta de pruebas de la instalación eléctrica" description={description} path={path} breadcrumbs={[{ href: "/", label: "Inicio" }, { href: "/en-la-obra", label: "En la obra" }, { label: "Acta de pruebas" }]} />
      <header className="max-w-3xl">
        <h1 className="text-[2rem] leading-tight font-extrabold tracking-tight text-balance text-foreground sm:text-4xl">
          Acta de pruebas de la instalación, en la obra
        </h1>
        <p className="mt-3 text-lg leading-relaxed text-pretty text-muted-foreground">
          Aislamiento, continuidad del conductor de protección, tierra y diferenciales. Cada medida se compara con la norma al
          escribirla y luego pasa sola al certificado y a la memoria.
        </p>
        <NormTag className="mt-4">{norm}</NormTag>
        <NormSources norm={norm} className="mt-2" />
      </header>
      <ActaApp />
      <NextSteps
        className="mt-16"
        steps={[
          { href: "/documentos", label: "Haz el certificado y la memoria", description: "Las medidas del acta entran solas en el certificado de instalación." },
          { href: "/partes", label: "Firma el parte de trabajo", description: "Lo hecho, las horas y el material, firmado por el cliente en el móvil." },
          { href: "/cuadro", label: "Repasa el cuadro", description: "Comprueba el reparto de diferenciales y PIA antes de probarlo." },
        ]}
        guides={actaGuides}
      />
    </div>
  );
}
