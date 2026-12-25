import type { Metadata } from "next";
import { NormSources } from "@/components/confianza/norm-sources";
import { NormTag } from "@/components/confianza/norm-tag";
import { ToolStructuredData } from "@/components/confianza/tool-structured-data";
import { NextSteps } from "@/components/inicio/next-steps";
import { guidesForTool, guides } from "@/content/guias/guias";
import { CuadroApp } from "./cuadro-app";

const path = "/cuadro";
const title = "Monta y cablea el cuadro eléctrico";
const description =
  "Monta el cuadro de una vivienda, un local o tu plano según el REBT. Cablea borna a borna, en esquema o en 3D, y saca el presupuesto y las etiquetas.";
const norm = "REBT · ITC-BT-25 · ITC-BT-10 · ITC-BT-17 · ITC-BT-19 · ITC-BT-52";

export const metadata: Metadata = {
  // Menos de 60 caracteres con el nombre del sitio
  title: "Cuadro eléctrico: cablea y prueba el tuyo",
  description,
  alternates: { canonical: path },
};

/** Guías del cuadro: las que llevan aquí y la de los circuitos de la vivienda. */
const cuadroGuides = [
  ...guidesForTool(path),
  ...guides.filter((guide) => guide.slug === "circuitos-vivienda-electrificacion-basica-elevada" || guide.slug === "punto-de-recarga-coche-electrico-garaje"),
].slice(0, 3);

export default function CuadroPage() {
  // Se pinta dos veces: bajo el título en ancho y, en el móvil, debajo del cuadro
  const about = (
    <>
      <p className="mt-3 text-base leading-relaxed text-pretty text-muted-foreground sm:text-lg">
        Elige una vivienda, un local o tu plano medido y salen el IGA, los diferenciales y los magnetotérmicos que pide la norma.
        Cablea tocando las bornas, en el esquema o en 3D, comprueba que funciona y llévate el presupuesto, las etiquetas y la hoja del cuadro.
      </p>
      <NormTag className="mt-4">{norm}</NormTag>
      <NormSources norm={norm} className="mt-2" />
    </>
  );

  return (
    <div className="mx-auto max-w-6xl px-4 pt-5 pb-20 sm:px-6 sm:pt-8 lg:pt-12">
      <ToolStructuredData name={title} description={description} path={path} breadcrumbs={[{ href: "/", label: "Inicio" }, { label: "Cuadro eléctrico" }]} />
      <header className="max-w-3xl">
        {/* En el móvil cabe en una línea, desde 320 px: el cuadro tiene que quedar arriba */}
        <h1 className="page-title max-sm:text-[min(2rem,7.35vw)]">{title}</h1>
        <div className="max-sm:hidden">{about}</div>
      </header>
      <CuadroApp />
      <div className="mt-8 sm:hidden">{about}</div>
      <NextSteps
        className="mt-16"
        steps={[
          { href: "/planos", label: "Mide tu plano", description: "Sube el DXF o el PDF de la vivienda y el cuadro sale con sus circuitos y sus metros." },
          { href: "/presupuesto", label: "Haz el presupuesto", description: "Partidas con tus precios y PDF para el cliente. Desde la entrega del cuadro entran solas." },
          { href: "/acta-pruebas", label: "Apunta las pruebas", description: "Aislamiento, tierra y diferenciales al terminar, comparados con la norma al escribirlos." },
        ]}
        guides={cuadroGuides}
      />
    </div>
  );
}
