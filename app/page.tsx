import type { Metadata } from "next";
import Link from "next/link";
import { JsonLd } from "@/components/confianza/json-ld";
import { Live } from "@/components/esquemas/live";
import { VoltageLine } from "@/components/esquemas/voltage-line";
import { RecentCalcsStrip } from "@/components/historial/saved-list";
import { homeImages } from "@/components/inicio/home-images";
import { LineIndex } from "@/components/inicio/line-index";
import { Hero } from "@/components/inicio/hero";
import { ContinueWork } from "@/components/inicio/continue-work";
import { Section } from "@/components/inicio/section";
import { ToolDiagram } from "@/components/inicio/tool-diagram";
import { FREE_MONTHLY_DOCUMENTS } from "@/config/planes";
import { features, siteConfig } from "@/config/sitio";
import { GUIDES_PATH, guidePath, guides } from "@/content/guias/guias";
import { calculateVoltageDrop } from "@/lib/calc/caida-tension";
import { formatNumber } from "@/lib/formato";
import { exampleTakeoffs } from "@/lib/planos/medicion-portada";

export const metadata: Metadata = {
  title: { absolute: `Memoria técnica, planos y cálculos REBT | ${siteConfig.name}` },
  description: siteConfig.description,
  alternates: { canonical: "/" },
};

/** El ejemplo de la portada: los mismos datos con los que se abre la calculadora. */
const example = { lengthM: 25, sectionMm2: 2.5 };
const drop = calculateVoltageDrop({
  lineType: "singlePhase",
  load: { kind: "power", powerW: 3000 },
  ...example,
  material: "copper",
  insulation: "PVC",
  stretch: "dwelling",
});

/** Guías enlazadas desde la portada. */
const FEATURED_GUIDES = [
  "circuitos-vivienda-electrificacion-basica-elevada",
  "caida-de-tension-cable-2-5-mm2",
  "cuadro-electrico-vivienda-que-lleva",
  "longitud-maxima-cable-segun-seccion",
  "inspeccion-periodica-instalacion-electrica",
  "punto-de-recarga-coche-electrico-garaje",
];
const featuredGuides = FEATURED_GUIDES.flatMap((slug) => guides.filter((guide) => guide.slug === slug));

const textLink = "inline-flex min-h-11 items-center font-semibold text-primary-text underline underline-offset-4";

/**
 * Portada corta: el plano de ejemplo con su medición, el índice de herramientas
 * en forma de unifilar y dos muestras de lo que sale (la memoria y un cálculo).
 * Cada apartado vive en su propia página; aquí solo se enseña y se enlaza.
 */
export default function HomePage() {
  return (
    <div className="titulares-archivo">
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
      <Hero takeoffs={exampleTakeoffs()} />

      {/* Solo aparece si ya hay cálculos guardados en este dispositivo */}
      <RecentCalcsStrip />

      <Section id="por-donde-empezar" title="Elige lo que necesitas hoy" className="pt-2 max-sm:pb-0 sm:pt-4 lg:pt-6">
        <div className="max-sm:hidden"><ToolDiagram /></div>
        <div className="mt-4 sm:hidden"><LineIndex /></div>
      </Section>

      {/* La memoria: dos hojas de verdad, hechas con la web */}
      <section aria-labelledby="memoria-titulo" className="relative overflow-hidden bg-card">
        {/* En el móvil, el cable del índice sigue bajando hasta el cálculo */}
        <Live className="absolute inset-y-0 left-4 sm:hidden"><span aria-hidden className="feeder left-0" /></Live>
        <div className="mx-auto grid max-w-6xl items-center gap-x-14 px-4 max-sm:pl-11 sm:px-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
          <div className="pt-10 pb-6 sm:pt-12 sm:pb-8 lg:py-20">
            <h2 id="memoria-titulo" className="text-[1.75rem] leading-[1.05] font-extrabold text-balance sm:text-5xl sm:leading-[0.95]">La memoria sale rellena</h2>
            <p className="mt-4 max-w-[30rem] text-[1.0625rem] leading-relaxed text-pretty text-muted-foreground">
              Los circuitos medidos en el plano pasan a la memoria técnica de diseño, con el esquema unifilar y los cálculos
              justificativos. En quince comunidades va sobre su impreso oficial y, en las demás, sobre el modelo general de la <span className="whitespace-nowrap">ITC-BT-04</span>.
            </p>
            {features.payments ? (
              <p className="mt-3 max-w-[30rem] text-sm leading-relaxed text-muted-foreground">
                Rellenar y ver la memoria no pide cuenta. Con una cuenta gratuita descargas {FREE_MONTHLY_DOCUMENTS} al mes; traer los
                circuitos del plano va en Pro con planos.
              </p>
            ) : null}
            <Link href="/documentos" className={textLink + " mt-3"}>Hacer una memoria</Link>
          </div>
          <div className="relative h-56 sm:h-96 lg:h-full lg:min-h-[30rem]">
            {/* eslint-disable-next-line @next/next/no-img-element -- web estática: las imágenes ya van optimizadas en /public */}
            <img {...homeImages.reportCover} alt="Primera hoja de una memoria técnica de diseño hecha con la web, con titular, emplazamiento y circuitos" loading="lazy" decoding="async"
              className="absolute top-2 left-0 w-[74%] max-w-md border border-border lg:top-14" />
            {/* eslint-disable-next-line @next/next/no-img-element -- web estática: las imágenes ya van optimizadas en /public */}
            <img {...homeImages.singleLine} alt="Esquema unifilar de esa misma memoria" loading="lazy" decoding="async"
              className="absolute top-24 right-0 w-[62%] max-w-sm border border-border shadow-raised sm:top-44 lg:top-60" />
          </div>
        </div>
      </section>

      {/* Un cálculo entero: el dibujo, la cuenta y la norma */}
      <section aria-labelledby="calculo-titulo" className="relative py-10 sm:py-16 lg:py-24">
        <Live className="absolute inset-y-0 left-4 sm:hidden"><span aria-hidden className="feeder left-0" /></Live>
        <div className="mx-auto grid max-w-6xl gap-x-14 gap-y-8 px-4 max-sm:pl-11 sm:px-6 lg:grid-cols-[minmax(0,6fr)_minmax(0,5fr)]">
          <div className="min-w-0 lg:order-1">
            <h2 id="calculo-titulo" className="text-[1.75rem] leading-[1.05] font-extrabold text-balance sm:text-5xl sm:leading-[0.95]">La cuenta, a la vista</h2>
            <p className="mt-4 max-w-[30rem] text-[1.0625rem] leading-relaxed text-pretty text-muted-foreground">
              Cada calculadora enseña la fórmula con tus valores y la norma en la que se basa, para que puedas repetirla a mano.
              Este es un circuito de vivienda de 3.000 W a 25 m del cuadro.
            </p>
            <Link href="/electricidad/caida-de-tension" className={textLink + " mt-3"}>Calcular una caída de tensión</Link>
          </div>
          <div className="min-w-0">
            <VoltageLine data={{ ...example, voltageV: drop.voltageV, dropPercent: drop.dropPercent, limitPercent: drop.limit!.value, status: drop.status }} />
            <ol className="mt-6 grid gap-3 border-t border-border pt-4 max-sm:hidden">
              {drop.steps.slice(1, 4).map((step) => (
                <li key={step.title}>
                  <p className="text-sm text-muted-foreground">{step.title}</p>
                  <p className="leading-snug font-semibold tabular-nums">{step.substitution}{step.formula.includes("≤") ? "" : ` = ${step.result}`}</p>
                </li>
              ))}
            </ol>
            <p className="mt-3 font-bold text-ok-text">Cumple con {formatNumber(drop.limit!.value - drop.dropPercent, 2)} puntos de margen.</p>
          </div>
        </div>
      </section>

      <section aria-labelledby="guias-titulo" className="border-t border-border pt-10 pb-14 sm:pt-14 lg:pb-20">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <h2 id="guias-titulo" className="text-2xl leading-tight font-extrabold sm:text-4xl sm:leading-none">Dudas de obra, resueltas con un caso</h2>
          <ul className="mt-5 grid gap-x-12 md:grid-cols-2">
            {featuredGuides.map((guide) => (
              <li key={guide.slug} className="border-b border-border max-sm:nth-[n+4]:hidden">
                <Link href={guidePath(guide)} className="flex min-h-14 items-center py-2.5 text-[1.0625rem] leading-snug underline-offset-4 hover:text-primary-text hover:underline">
                  {guide.title}
                </Link>
              </li>
            ))}
          </ul>
          <Link href={GUIDES_PATH} className={textLink + " mt-3"}>Ver las {guides.length} guías</Link>
        </div>
      </section>
    </div>
  );
}
