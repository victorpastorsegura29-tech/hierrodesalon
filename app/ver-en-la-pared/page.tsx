import type { Metadata } from "next";
import { ToolStructuredData } from "@/components/confianza/tool-structured-data";
import { PageHeader } from "@/components/inicio/page-header";
import { WallApp } from "./pagina";

const path = "/ver-en-la-pared";
const title = "Mira cómo queda en la pared";
const description = "Elige un enchufe, un cuadro, un aire acondicionado, un radiador o un cargador de coche, haz una foto de la pared y colócalo encima, a su tamaño real.";

export const metadata: Metadata = {
  title: "Ver en la pared: enchufes, cuadro y aire a tamaño real",
  description,
  alternates: { canonical: path },
};

export default function WallPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 pt-4 pb-20 sm:px-6 sm:pt-8 lg:pt-12">
      <ToolStructuredData name={title} description={description} path={path} breadcrumbs={[{ href: "/", label: "Inicio" }, { label: "Ver en la pared" }]} />
      <PageHeader title={title} intro="Haz una foto de la pared y pon encima lo que vas a instalar, a su tamaño. Para decidir el sitio y enseñárselo al cliente antes de hacer la roza." />
      <WallApp />
    </div>
  );
}
