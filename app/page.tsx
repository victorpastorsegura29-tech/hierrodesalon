import type { Metadata } from "next";
import { BookOpenCheck, EyeOff, ListChecks, UserX } from "lucide-react";
import { JsonLd } from "@/components/confianza/json-ld";
import { RecentCalcsStrip } from "@/components/historial/saved-list";
import { Hero } from "@/components/inicio/hero";
import { ContinueWork } from "@/components/inicio/continue-work";
import { Section } from "@/components/inicio/section";
import { StartHere } from "@/components/inicio/start-here";
import { Reveal } from "@/components/ui/reveal";
import { siteConfig } from "@/config/sitio";

export const metadata: Metadata = {
  title: { absolute: `${siteConfig.name} · Planos, memorias y cálculos para instaladores` },
  description: siteConfig.description,
  alternates: { canonical: "/" },
};

const trustPoints = [
  {
    icon: BookOpenCheck,
    title: "Normativa a la vista",
    text: "Cada herramienta indica la norma y el artículo en que se basa.",
  },
  {
    icon: ListChecks,
    title: "Paso a paso completo",
    text: "Fórmula y valores sustituidos, para que compruebes el cálculo.",
  },
  {
    icon: UserX,
    title: "Sin registro",
    text: "Usa las calculadoras y prueba los planos de ejemplo sin cuenta.",
  },
  {
    icon: EyeOff,
    title: "Sin publicidad",
    text: "Ni anuncios ni venta de datos a terceros.",
  },
];

/**
 * Portada corta: qué es la web y para quién, por qué fiarse y por dónde
 * empezar. Cada apartado (calculadoras, en la obra, precios, preguntas) vive
 * en su propia página; aquí solo se enseña y se enlaza.
 */
export default function HomePage() {
  return (
    <>
      {/* Datos para Google: el nombre del sitio y quién lo publica */}
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "WebSite",
          name: siteConfig.name,
          url: siteConfig.url,
          inLanguage: "es",
          description: siteConfig.description,
        }}
      />
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "Organization",
          name: siteConfig.name,
          url: siteConfig.url,
          logo: `${siteConfig.url}/iconos/icon-512.png`,
        }}
      />
      <ContinueWork compact />
      <Hero />

      {/* Solo aparece si ya hay cálculos guardados en este dispositivo */}
      <RecentCalcsStrip />

      {/* Motivos de confianza: solo afirmaciones comprobables */}
      <section aria-label="Por qué fiarte" className="border-y border-border bg-card">
        <ul className="mx-auto grid max-w-6xl grid-cols-2 gap-x-4 gap-y-5 px-4 py-6 sm:gap-x-8 sm:gap-y-6 sm:px-6 sm:py-8 lg:grid-cols-4">
          {trustPoints.map((point, index) => (
            <Reveal as="li" key={point.title} delay={index * 60} className="flex flex-col items-start gap-2 sm:flex-row sm:gap-3">
              <span className="flex size-9 shrink-0 sm:size-10 items-center justify-center rounded-control bg-muted text-foreground">
                <point.icon aria-hidden className="size-5" />
              </span>
              <div>
                <p className="text-sm font-semibold text-foreground sm:text-[0.9375rem]">{point.title}</p>
                <p className="mt-0.5 text-[0.8125rem] leading-snug text-muted-foreground sm:text-sm">{point.text}</p>
              </div>
            </Reveal>
          ))}
        </ul>
      </section>

      <Section
        id="por-donde-empezar"
        eyebrow="Por dónde empezar"
        title="Elige lo que necesitas hoy"
        intro="Cada herramienta tiene su página. Empieza por el plano, por la memoria o por un solo cálculo."
      >
        <StartHere />
      </Section>
    </>
  );
}
