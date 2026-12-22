import type { Metadata } from "next";
import { Suspense } from "react";
import { CancelledCheckout } from "./cancelled-checkout";
import { Check } from "lucide-react";
import Link from "next/link";
import { RegionExampleInline } from "@/components/documentos/ejemplo-diferido";
import { buttonVariants } from "@/components/ui/button";
import { AvisamePro } from "@/components/inicio/avisame-pro";
import { FaqList } from "@/components/inicio/faq-list";
import { PricingCards } from "@/components/inicio/pricing-cards";
import { PricingComparison } from "@/components/inicio/pricing-comparison";
import { ReportSheet } from "@/components/inicio/report-sheet";
import { Tilt } from "@/components/inicio/tilt";
import { MotionProvider } from "@/components/motion/motion-provider";
import { Reveal } from "@/components/ui/reveal";
import { features, siteConfig } from "@/config/sitio";
import { faqs } from "@/content/preguntas";

export const metadata: Metadata = {
  title: "Precios",
  description: `Planes de ${siteConfig.name}: calculadoras gratis y sin registro, documentos sueltos, Pro y Pro con planos. Precios con IVA incluido y sin permanencia.`,
  alternates: { canonical: "/precios" },
};

// En la página de precios interesan las preguntas sobre el pago y los datos.
const pricingFaqs = faqs.filter((faq) =>
  ["¿Cuánto cuesta?", "¿Cómo se paga?", "¿Cómo se cancela?", "¿Puedo pasar de Pro a Pro con planos?", "¿Qué pasa con mis datos?"].includes(faq.question),
);

const reportContents = [
  "Cabecera con tu logo y los datos de tu empresa instaladora",
  "Datos de la obra y tabla de datos de entrada con sus unidades",
  "Desarrollo del cálculo: fórmula, valores sustituidos y resultados intermedios",
  "Conclusión «CUMPLE» o «NO CUMPLE» con el límite de la norma",
  "Código de verificación con QR para comprobar que nadie lo ha modificado",
];

export default function PreciosPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 pt-10 pb-20 sm:px-6 lg:pt-14">
      <header className="max-w-3xl">
        <p className="label-instrument text-muted-foreground">Precios</p>
        <h1 className="mt-3 text-[clamp(2rem,4vw,3rem)] leading-[1.02] font-extrabold text-balance text-foreground">
          Las calculadoras son gratis. Pagas por ahorrar tiempo.
        </h1>
        <p className="mt-3 text-lg leading-relaxed text-pretty text-muted-foreground">
          Boletines, memorias y presupuestos con tu logo, y planos en 3D con los metros de cable. Sin permanencia.
        </p>
      </header>

      {features.payments && <Suspense fallback={null}><CancelledCheckout /></Suspense>}
      <div id="planes" className="scroll-mt-24">
        <PricingCards className="mt-10" />
      </div>

      {/* Mientras no se pueda pagar, se apuntan a la lista de aviso */}
      {features.payments ? null : <AvisamePro className="mt-10" />}

      {/* El informe que se paga: antes estaba en la portada */}
      <section aria-labelledby="informe" className="mt-14 rounded-card border border-border bg-card bg-grid p-5 sm:p-8 lg:p-10">
        <h2 id="informe" className="text-2xl font-extrabold tracking-[-0.02em] text-foreground">
          El informe que entregas a tu cliente
        </h2>
        <p className="mt-2 max-w-2xl text-lg leading-relaxed text-pretty text-muted-foreground">
          El cálculo se convierte en un documento con tu marca, listo para adjuntar al presupuesto o a la documentación de la obra.
        </p>
        <div className="mt-8 grid items-center gap-10 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] lg:gap-16">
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
                ? "Pruébalo gratis en cualquier calculadora con el botón «Descargar informe PDF»: en el plan gratuito sale con la marca de InstalaCalc."
                : "La imagen es un ejemplo del diseño. Los informes PDF se activarán próximamente; las calculadoras son gratis desde el primer día."}
            </p>
          </Reveal>
        </div>
      </section>

      {/* Lo que se paga por obra: la memoria y el certificado en el impreso de cada comunidad */}
      <section id="ejemplo" aria-labelledby="ejemplo-titulo" className="mt-14 scroll-mt-24">
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,34rem)] lg:gap-14">
          <div className="lg:sticky lg:top-24 lg:self-start">
            <h2 id="ejemplo-titulo" className="text-2xl font-extrabold tracking-[-0.02em] text-foreground">
              Mira cómo sale la memoria en tu comunidad
            </h2>
            <p className="mt-2 max-w-xl text-lg leading-relaxed text-pretty text-muted-foreground">
              Elige la tuya y pasa las páginas: es lo mismo que descargarías, con una vivienda inventada. En quince comunidades la memoria va sobre su impreso oficial; en las demás, sobre un modelo general.
            </p>
            <Link href="/documentos" className={buttonVariants({ variant: "outline", className: "mt-5" })}>
              Hacer una memoria
            </Link>
          </div>
          <RegionExampleInline />
        </div>
      </section>

      <section aria-labelledby="comparativa" className="mt-14">
        <h2 id="comparativa" className="text-2xl font-extrabold tracking-[-0.02em] text-foreground">
          Qué incluye cada plan
        </h2>
        <PricingComparison className="mt-5" />
      </section>

      <section aria-labelledby="condiciones" className="mt-14 max-w-3xl">
        <h2 id="condiciones" className="text-2xl font-extrabold tracking-[-0.02em] text-foreground">
          Condiciones claras
        </h2>
        <dl className="mt-4 grid gap-4 text-base leading-relaxed">
          <div>
            <dt className="font-semibold text-foreground">Sin permanencia</dt>
            <dd className="text-muted-foreground">
              El plan Pro se cancela cuando quieras desde tu cuenta y sigue activo hasta el final del periodo pagado.
            </dd>
          </div>
          <div>
            <dt className="font-semibold text-foreground">Los documentos comprados son tuyos</dt>
            <dd className="text-muted-foreground">
              Los documentos sueltos que compres no caducan. Los PDF que ya hayas generado se pueden volver a descargar desde su
              proyecto, también si cancelas el plan Pro.
            </dd>
          </div>
          <div>
            <dt className="font-semibold text-foreground">Precios con IVA incluido</dt>
            <dd className="text-muted-foreground">El importe que ves es el que pagas.</dd>
          </div>
        </dl>
      </section>

      <section aria-labelledby="preguntas-precios" className="mt-14">
        <h2 id="preguntas-precios" className="text-2xl font-extrabold tracking-[-0.02em] text-foreground">
          Preguntas frecuentes
        </h2>
        <FaqList items={pricingFaqs} />
      </section>
    </div>
  );
}
