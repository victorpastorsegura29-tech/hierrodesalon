import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, BookOpenCheck, Check, EyeOff, ListChecks, UserX } from "lucide-react";
import { CalculatorGrid } from "@/components/inicio/calculator-grid";
import { FaqList } from "@/components/inicio/faq-list";
import { Hero } from "@/components/inicio/hero";
import { RecentCalcsStrip } from "@/components/historial/saved-list";
import { PricingCards } from "@/components/inicio/pricing-cards";
import { ReportSheet } from "@/components/inicio/report-sheet";
import { Section } from "@/components/inicio/section";
import { Tilt } from "@/components/inicio/tilt";
import { MotionProvider } from "@/components/motion/motion-provider";
import { buttonVariants } from "@/components/ui/button";
import { Reveal } from "@/components/ui/reveal";
import { features, siteConfig } from "@/config/sitio";
import { faqs } from "@/content/preguntas";

export const metadata: Metadata = {
  title: { absolute: `${siteConfig.name} · Calculadoras REBT e ICT para instaladores` },
  description: siteConfig.description,
  alternates: { canonical: "/" },
};

const trustPoints = [
  {
    icon: BookOpenCheck,
    title: "Normativa a la vista",
    text: "Cada calculadora indica la norma y el artículo en que se basa.",
  },
  {
    icon: ListChecks,
    title: "Paso a paso completo",
    text: "Fórmula y valores sustituidos, para que compruebes el cálculo.",
  },
  {
    icon: UserX,
    title: "Sin registro",
    text: "Entras, calculas y listo. Sin cuenta y sin dar tu correo.",
  },
  {
    icon: EyeOff,
    title: "Sin publicidad",
    text: "Ni anuncios ni venta de datos a terceros.",
  },
];

const reportContents = [
  "Cabecera con tu logo, tus colores y los datos de tu empresa instaladora",
  "Datos de la obra y tabla de datos de entrada con sus unidades",
  "Desarrollo del cálculo: fórmula, valores sustituidos y resultados intermedios",
  "Conclusión «CUMPLE» o «NO CUMPLE» con el límite de la norma",
  "Código de verificación con QR para comprobar que nadie lo ha modificado",
];

export default function HomePage() {
  return (
    <>
      <Hero />

      {/* Solo aparece si ya hay cálculos guardados en este dispositivo */}
      <RecentCalcsStrip />

      {/* Motivos de confianza: solo afirmaciones comprobables */}
      <section aria-label="Por qué fiarte" className="border-y border-border bg-card">
        <ul className="mx-auto grid max-w-6xl gap-x-8 gap-y-6 px-4 py-8 sm:grid-cols-2 sm:px-6 lg:grid-cols-4">
          {trustPoints.map((point, index) => (
            <Reveal as="li" key={point.title} delay={index * 60} className="flex items-start gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-control bg-muted text-foreground">
                <point.icon aria-hidden className="size-5" />
              </span>
              <div>
                <p className="text-[0.9375rem] font-semibold text-foreground">{point.title}</p>
                <p className="mt-0.5 text-sm leading-snug text-muted-foreground">{point.text}</p>
              </div>
            </Reveal>
          ))}
        </ul>
      </section>

      <Section
        id="calculadoras"
        eyebrow="Calculadoras"
        title="Elige el cálculo que necesitas"
        intro="Todas siguen el mismo formato: datos, resultado con semáforo de cumplimiento y cálculo paso a paso."
      >
        <div className="mt-10 grid gap-12">
          <CalculatorGrid category="electricidad" withHeading />
          <CalculatorGrid category="ict" withHeading />
        </div>
      </Section>

      <Section
        id="informe"
        eyebrow="Informe PDF"
        title="El informe que entregas a tu cliente"
        intro="El cálculo se convierte en un documento con tu marca, listo para adjuntar al presupuesto o a la documentación de la obra."
        className="border-y border-border bg-card bg-grid"
      >
        <div className="mt-10 grid items-center gap-10 lg:grid-cols-[minmax(0,24rem)_minmax(0,1fr)] lg:gap-16">
          <Reveal>
            <MotionProvider>
              <Tilt className="mx-auto max-w-sm" maxDegrees={7}>
                <ReportSheet />
              </Tilt>
            </MotionProvider>
          </Reveal>
          <Reveal delay={120}>
            <h3 className="text-xl font-bold text-foreground">Qué lleva cada informe</h3>
            <ul className="mt-4 grid gap-3.5">
              {reportContents.map((item) => (
                <li key={item} className="flex items-start gap-3 text-base leading-snug text-foreground">
                  <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-tag border border-input bg-card">
                    <Check aria-hidden className="size-3.5 text-foreground" strokeWidth={2.5} />
                  </span>
                  {item}
                </li>
              ))}
            </ul>
            <p className="mt-6 max-w-xl text-sm leading-relaxed text-muted-foreground">
              {features.reports
                ? "Puedes descargar un informe de muestra antes de pagar, para ver exactamente lo que compras."
                : "La imagen es un ejemplo del diseño. Los informes PDF se activarán próximamente; las calculadoras son gratis desde el primer día."}
            </p>
          </Reveal>
        </div>
      </Section>

      <Section
        id="precios"
        eyebrow="Precios"
        title="Las calculadoras son gratis. Pagas por ahorrar tiempo."
        intro="Boletines, memorias y presupuestos con tu logo, y planos con los metros de cable."
      >
        <PricingCards className="mt-10" />
        <Reveal className="mt-6">
          <Link
            href="/precios"
            className="group inline-flex min-h-12 items-center gap-1.5 text-[0.9375rem] font-semibold text-primary-text"
          >
            Ver la comparativa completa
            <ArrowRight aria-hidden className="size-4 transition-transform duration-200 ease-out group-hover:translate-x-1" />
          </Link>
        </Reveal>
      </Section>

      {/* Las dos últimas secciones se colocan al acercarse a la pantalla (render-later).
          Las de antes no: con alturas supuestas, los enlaces a #precios o #preguntas caerían mal. */}
      <Section
        id="preguntas"
        eyebrow="Preguntas frecuentes"
        title="Lo que conviene saber antes de usarlo"
        className="render-later border-t border-border bg-card"
      >
        <FaqList items={faqs} />
      </Section>

      <section className="render-later border-t border-border [contain-intrinsic-size:auto_16rem]">
        <Reveal className="mx-auto flex max-w-6xl flex-col items-start gap-6 px-4 py-14 sm:px-6 lg:flex-row lg:items-center lg:justify-between lg:py-16">
          <div>
            <h2 className="text-[1.875rem] leading-[1.05] font-extrabold tracking-[-0.025em] text-balance text-foreground">
              Haz tu próximo cálculo en un minuto
            </h2>
            <p className="mt-2 text-lg text-muted-foreground">Sin registro y con la norma a la vista.</p>
          </div>
          <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
            <Link href="/electricidad" className={buttonVariants({ variant: "primary", size: "lg" })}>
              Calculadoras de electricidad
            </Link>
            <Link href="/ict" className={buttonVariants({ variant: "outline", size: "lg" })}>
              Calculadoras de ICT
            </Link>
          </div>
        </Reveal>
      </section>
    </>
  );
}
