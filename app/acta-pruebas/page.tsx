import type { Metadata } from "next";
import { NormTag } from "@/components/confianza/norm-tag";
import { ActaApp } from "./acta-app";

export const metadata: Metadata = {
  title: "Acta de pruebas en el móvil",
  description:
    "Apunta en la obra el aislamiento, la continuidad, la tierra y los diferenciales. Comprueba cada medida con el REBT y pásalas al certificado y a la memoria.",
  alternates: { canonical: "/acta-pruebas" },
  // Sin enlazar ni indexar hasta que víctor la dé por buena, como las demás herramientas
  robots: { index: false, follow: false },
};

export default function ActaPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 pt-8 pb-20 sm:px-6 lg:pt-12">
      <header className="max-w-3xl">
        <p className="label-instrument text-primary-text">Acta de pruebas</p>
        <h1 className="mt-2 text-[2rem] leading-tight font-extrabold tracking-tight text-balance text-foreground sm:text-4xl">
          Pruebas de la instalación, en la obra
        </h1>
        <p className="mt-3 text-lg leading-relaxed text-pretty text-muted-foreground">
          Aislamiento, continuidad del conductor de protección, tierra y diferenciales. Cada medida se compara con la norma al
          escribirla y luego pasa sola al certificado y a la memoria.
        </p>
        <NormTag className="mt-4">REBT · ITC-BT-19 · ITC-BT-18 · ITC-BT-24</NormTag>
      </header>
      <ActaApp />
    </div>
  );
}
