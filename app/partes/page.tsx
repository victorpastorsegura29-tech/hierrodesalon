import type { Metadata } from "next";
import { ToolStructuredData } from "@/components/confianza/tool-structured-data";
import { NextSteps } from "@/components/inicio/next-steps";
import { guidesForTool } from "@/content/guias/guias";
import { PartesApp } from "./partes-app";

const path = "/partes";
const description =
  "Apunta en la obra el trabajo hecho, las horas y el material, y que el cliente firme en el móvil. Unido a la obra de la agenda y al presupuesto.";

export const metadata: Metadata = {
  title: "Partes de trabajo con firma",
  description,
  alternates: { canonical: path },
};

export default function PartesPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 pt-8 pb-20 sm:px-6 lg:pt-12">
      <ToolStructuredData name="Parte de trabajo con firma del cliente" description={description} path={path} breadcrumbs={[{ href: "/", label: "Inicio" }, { href: "/en-la-obra", label: "En la obra" }, { label: "Partes de trabajo" }]} />
      <header className="max-w-3xl">
        <h1 className="text-[2rem] leading-tight font-extrabold tracking-tight text-balance text-foreground sm:text-4xl">
          Parte de trabajo firmado en la obra
        </h1>
        <p className="mt-3 text-lg leading-relaxed text-pretty text-muted-foreground">
          Qué se hizo, cuántas horas y qué material se puso. El cliente firma con el dedo y te llevas el PDF. Los datos salen de la
          agenda y del presupuesto para no escribirlos dos veces.
        </p>
      </header>
      <PartesApp />
      <NextSteps
        className="mt-16"
        steps={[
          { href: "/presupuesto", label: "Haz el presupuesto", description: "Partidas con tus precios y PDF para el cliente antes de empezar la obra." },
          { href: "/acta-pruebas", label: "Apunta las pruebas", description: "Aislamiento, tierra y diferenciales al terminar, comparados con la norma." },
          { href: "/agenda", label: "Lleva la agenda", description: "Clientes, citas y cuándo vence la inspección periódica de cada instalación." },
        ]}
        guides={guidesForTool(path)}
      />
    </div>
  );
}
