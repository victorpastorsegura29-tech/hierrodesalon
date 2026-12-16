import type { Metadata } from "next";
import { FaqList } from "@/components/inicio/faq-list";
import { PageHeader } from "@/components/inicio/page-header";
import { faqs } from "@/content/preguntas";

export const metadata: Metadata = {
  title: "Preguntas frecuentes",
  description: "Lo que conviene saber antes de usar la web: de dónde salen los cálculos, qué es gratis, cómo se paga y qué pasa con tus datos.",
  alternates: { canonical: "/preguntas-frecuentes" },
};

export default function PreguntasFrecuentesPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 pt-10 pb-20 sm:px-6 lg:pt-14">
      <PageHeader eyebrow="Preguntas frecuentes" title="Lo que conviene saber antes de usarlo" />
      <div className="max-w-3xl">
        <FaqList items={faqs} />
      </div>
    </div>
  );
}
