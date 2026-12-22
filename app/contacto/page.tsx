import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/inicio/page-header";
import { EmailLink } from "@/components/legal/email-link";
import { owner, siteConfig } from "@/config/sitio";

export const metadata: Metadata = {
  title: "Contacto",
  description: `Escribe al equipo de ${siteConfig.name}: dudas, un cálculo que no te cuadra, tu cuenta o un pago.`,
  alternates: { canonical: "/contacto" },
};

const topics = [
  {
    title: "Un cálculo o un documento que no te cuadra",
    text: "Pulsa «¿Ves algo raro? Avísanos» debajo del resultado, en Memorias o en el cuadro: el correo sale ya con la página y los datos para reproducirlo. Si escribes aparte, di qué herramienta usabas y qué esperabas ver.",
  },
  {
    title: "Tu cuenta, un pago o una factura",
    text: "Escribe desde el correo de tu cuenta, o dinos cuál es, para encontrarla. Las condiciones de los planes y de los documentos sueltos están en Condiciones de compra, y si te echas atrás con una, tienes «Desistir del contrato aquí» al pie de la página.",
    href: "/condiciones",
    linkLabel: "Condiciones de compra",
  },
  {
    title: "Tus datos",
    text: "Para ver, corregir o borrar tus datos, escríbenos. Qué guardamos y para qué está en Privacidad.",
    href: "/privacidad",
    linkLabel: "Privacidad",
  },
  {
    title: "Ideas y peticiones",
    text: "Si echas en falta una calculadora, una comunidad o una herramienta de obra, cuéntanos cómo trabajas. Lo que vamos publicando está en Novedades.",
    href: "/novedades",
    linkLabel: "Novedades",
  },
];

export default function ContactoPage() {
  return (
    <div className="mx-auto max-w-3xl px-4 pt-10 pb-20 sm:px-6 lg:pt-14">
      <PageHeader eyebrow="Contacto" title="Escríbenos" intro="Para dudas, fallos, tu cuenta o ideas, escríbenos un correo." />

      {owner.contactEmail ? (
        <p className="mt-8 rounded-card border border-border bg-card p-5 text-lg shadow-card">
          <span className="block text-sm text-muted-foreground">Correo</span>
          <EmailLink address={owner.contactEmail} className="mt-1 inline-block font-semibold break-all text-foreground underline underline-offset-4" />
        </p>
      ) : null}

      <dl className="mt-10 grid gap-6 sm:grid-cols-2">
        {topics.map((topic) => (
          <div key={topic.title}>
            <dt className="font-semibold text-foreground">{topic.title}</dt>
            <dd className="mt-1 text-[0.9375rem] leading-relaxed text-muted-foreground">
              {topic.text}
              {topic.href ? (
                <>
                  {" "}
                  <Link href={topic.href} className="font-medium text-foreground underline underline-offset-4">
                    {topic.linkLabel}
                  </Link>
                </>
              ) : null}
            </dd>
          </div>
        ))}
      </dl>

      <p className="mt-10 text-sm leading-relaxed text-muted-foreground">
        Antes de escribir, quizá te sirvan las{" "}
        <Link href="/preguntas-frecuentes" className="font-medium text-foreground underline underline-offset-4">
          preguntas frecuentes
        </Link>
        .
      </p>
    </div>
  );
}
