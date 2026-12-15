import type { Metadata } from "next";
import { PartesApp } from "./partes-app";

export const metadata: Metadata = {
  title: "Partes de trabajo con firma",
  description:
    "Apunta en la obra el trabajo hecho, las horas y el material, y que el cliente firme en el móvil. Unido a la obra de la agenda y al presupuesto.",
  alternates: { canonical: "/partes" },
  // Sin enlazar ni indexar hasta que víctor la dé por buena, como las demás herramientas
  robots: { index: false, follow: false },
};

export default function PartesPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 pt-8 pb-20 sm:px-6 lg:pt-12">
      <header className="max-w-3xl">
        <p className="label-instrument text-primary-text">Partes de trabajo</p>
        <h1 className="mt-2 text-[2rem] leading-tight font-extrabold tracking-tight text-balance text-foreground sm:text-4xl">
          Parte de trabajo firmado en la obra
        </h1>
        <p className="mt-3 text-lg leading-relaxed text-pretty text-muted-foreground">
          Qué se hizo, cuántas horas y qué material se puso. El cliente firma con el dedo y te llevas el PDF. Los datos salen de la
          agenda y del presupuesto para no escribirlos dos veces.
        </p>
      </header>
      <PartesApp />
    </div>
  );
}
