import type { Metadata } from "next";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { developer, owner, ownerTraining, siteConfig } from "@/config/sitio";

export const metadata: Metadata = {
  title: "Quiénes somos",
  description: `Quién está detrás de ${siteConfig.name} y por qué nace: ayudar a los autónomos de la electricidad y las telecomunicaciones con los cálculos y el papeleo.`,
  alternates: { canonical: "/quienes-somos" },
};

// Compromisos que la web ya cumple hoy. No poner aquí nada que no sea cierto.
const commitments = [
  {
    title: "El cálculo a la vista",
    text: "Cada resultado enseña el paso a paso y el artículo del REBT o del reglamento de ICT en el que se apoya.",
  },
  {
    title: "La norma, comprobada",
    text: "Los valores se cotejan con el texto oficial del BOE. Si alguno está pendiente de revisar, la web lo dice.",
  },
  {
    title: "Sin publicidad ni venta de datos",
    text: "Las calculadoras son gratis y sin registro. Lo que calculas no se vende a nadie.",
  },
];

const textLink = "font-medium text-foreground underline underline-offset-4";

export default function QuienesSomosPage() {
  return (
    <div className="mx-auto max-w-3xl px-4 pt-10 pb-20 sm:px-6 lg:pt-14">
      <header>
        <p className="label-instrument text-primary-text">Quiénes somos</p>
        <h1 className="mt-2 text-[2rem] leading-tight font-extrabold tracking-tight text-balance text-foreground sm:text-5xl">
          Menos papeleo para los autónomos
        </h1>
      </header>

      <div className="mt-6 grid gap-4 text-lg leading-relaxed text-pretty text-muted-foreground">
        <p>
          Soy {owner.name ? <><strong className="font-semibold text-foreground">{owner.name}</strong>, </> : null}
          técnico en <strong className="font-semibold text-foreground">{ownerTraining.title}</strong>, y estudio el grado
          superior de {ownerTraining.studying}.
        </p>
        <p>
          Viendo lo difícil que se está volviendo el papeleo para los autónomos, he decidido crear {siteConfig.name}:
          una página para ayudar a la gente y afrontar nuevos retos.
        </p>
        {developer.name && developer.status ? (
          <p>
            La desarrollo con mi hermano, <strong className="font-semibold text-foreground">{developer.name}</strong>, que{" "}
            {developer.status === "estudia" ? "estudia el grado superior de" : "tiene el grado superior de"} {developer.studies}.
          </p>
        ) : null}
      </div>

      <section aria-labelledby="quien-responde" className="mt-12">
        <h2 id="quien-responde" className="text-2xl font-extrabold tracking-[-0.02em] text-foreground">
          Quién responde de lo que lees
        </h2>
        <div className="mt-4 grid gap-4 leading-relaxed text-pretty text-muted-foreground">
          <p>
            Respondo yo de las calculadoras y de las guías. Mi título es de grado medio, y su formación garantiza el nivel
            de conocimiento que se exige para el carné de instalador en baja tensión, según el{" "}
            <a href={ownerTraining.source.href} target="_blank" rel="noopener noreferrer" className={textLink}>
              {ownerTraining.source.label}
            </a>
            .
          </p>
          <p>
            {siteConfig.name} no es una empresa instaladora: no hace obras ni firma memorias o certificados. Los firma quien
            hace la instalación, que es quien debe comprobar los datos antes de presentarlos.
          </p>
          <p>
            Si ves un error,{" "}
            <Link href="/contacto" className={textLink}>
              dímelo
            </Link>{" "}
            y lo compruebo con la norma delante.
          </p>
        </div>
      </section>

      <section aria-labelledby="compromisos" className="mt-12">
        <h2 id="compromisos" className="text-2xl font-extrabold tracking-[-0.02em] text-foreground">
          Lo que puedes esperar
        </h2>
        <dl className="mt-5 grid gap-6 sm:grid-cols-3">
          {commitments.map((item) => (
            <div key={item.title}>
              <dt className="font-semibold text-foreground">{item.title}</dt>
              <dd className="mt-1 text-[0.9375rem] leading-relaxed text-muted-foreground">{item.text}</dd>
            </div>
          ))}
        </dl>
      </section>

      <div className="mt-12 flex flex-wrap gap-3">
        <Link href="/electricidad" className={buttonVariants({ variant: "primary" })}>
          Ver las calculadoras
        </Link>
        <Link href="/precios" className={buttonVariants({ variant: "outline" })}>
          Ver precios
        </Link>
      </div>
    </div>
  );
}
