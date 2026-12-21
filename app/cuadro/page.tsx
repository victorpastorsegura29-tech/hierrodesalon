import type { Metadata } from "next";
import { NormTag } from "@/components/confianza/norm-tag";
import { CuadroApp } from "./cuadro-app";

export const metadata: Metadata = {
  // Menos de 60 caracteres con el nombre del sitio
  title: "Cuadro eléctrico: cablea y prueba el tuyo",
  description:
    "Monta el cuadro de una vivienda, un local o tu plano: diferenciales y magnetotérmicos según el REBT, telerruptores, minuteros y relés. Cablea borna a borna y el unifilar se dibuja solo.",
  alternates: { canonical: "/cuadro" },
};

export default function CuadroPage() {
  return (
    <div className="mx-auto max-w-7xl px-4 pt-8 pb-20 sm:px-6 lg:pt-12">
      <header className="max-w-3xl">
        <p className="label-instrument text-primary-text">Cuadro</p>
        <h1 className="mt-2 text-[2rem] leading-tight font-extrabold tracking-tight text-balance text-foreground sm:text-4xl">
          Monta y cablea el cuadro eléctrico
        </h1>
        <p className="mt-3 text-lg leading-relaxed text-pretty text-muted-foreground">
          Elige una vivienda, un local o el plano que hayas medido y salen el IGA, los diferenciales y los magnetotérmicos que pide
          la norma. Añade telerruptores, automáticos de escalera o relés, cablea tocando las bornas y comprueba que funciona: el
          esquema unifilar se dibuja con tus cables.
        </p>
        <NormTag className="mt-4">REBT · ITC-BT-25 · ITC-BT-10 · ITC-BT-19 · ITC-BT-52</NormTag>
      </header>
      <CuadroApp />
    </div>
  );
}
