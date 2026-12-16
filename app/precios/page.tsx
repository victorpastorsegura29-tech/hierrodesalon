import type { Metadata } from "next";
import { FaqList } from "@/components/inicio/faq-list";
import { PricingCards } from "@/components/inicio/pricing-cards";
import { PricingComparison } from "@/components/inicio/pricing-comparison";
import { siteConfig } from "@/config/sitio";
import { faqs } from "@/content/preguntas";

export const metadata: Metadata = {
  title: "Precios",
  description: `Planes de ${siteConfig.name}: calculadoras gratis y sin registro, documentos sueltos, Pro y Pro con planos. Precios con IVA incluido y sin permanencia.`,
  alternates: { canonical: "/precios" },
};

// En la página de precios interesan las preguntas sobre el pago y los datos.
const pricingFaqs = faqs.filter((faq) =>
  ["¿Cuánto cuesta?", "¿Cómo se paga?", "¿Cómo se cancela?", "¿Qué pasa con mis datos?"].includes(faq.question),
);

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

      <PricingCards className="mt-10" />

      <section aria-labelledby="comparativa" className="mt-14">
        <h2 id="comparativa" className="text-2xl font-extrabold tracking-[-0.02em] text-foreground">
          Qué incluye cada plan
        </h2>
        <PricingComparison className="mt-5" />
      </section>

      {/* BORRADOR: estas condiciones las tiene que confirmar el titular antes de publicar. */}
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
