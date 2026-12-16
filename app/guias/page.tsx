import type { Metadata } from "next";
import { GuideList } from "@/components/guias/guide-page";
import { PageHeader } from "@/components/inicio/page-header";
import { GUIDE_CATEGORY_NAMES, GUIDES_PATH, guides, type GuideCategory } from "@/content/guias/guias";

export const metadata: Metadata = {
  title: "Guías para instaladores: REBT, ICT y papeleo",
  description:
    "Respuestas cortas a dudas de obra: caída de tensión por metros, circuitos de una vivienda, MTD, inspecciones, niveles de TDT, tomas ICT y parabólicas.",
  alternates: { canonical: GUIDES_PATH },
};

const ORDER: GuideCategory[] = ["electricidad", "documentos", "telecomunicaciones"];

export default function GuiasPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 pt-10 pb-20 sm:px-6 lg:pt-14">
      <PageHeader
        eyebrow="Guías"
        title="Dudas de obra, resueltas con la norma delante"
        intro="Cada guía responde a una pregunta concreta, con las cifras sacadas de las mismas fórmulas que usan las calculadoras y el artículo del que salen."
      />
      {ORDER.map((category) => {
        const items = guides.filter((guide) => guide.category === category);
        if (items.length === 0) return null;
        return (
          <section key={category} aria-labelledby={`guias-${category}`} className="mt-12">
            <h2 id={`guias-${category}`} className="text-2xl font-extrabold tracking-[-0.02em] text-foreground">
              {GUIDE_CATEGORY_NAMES[category]}
            </h2>
            <GuideList items={items} className="mt-4" />
          </section>
        );
      })}
    </div>
  );
}
