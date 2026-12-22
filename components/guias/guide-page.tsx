import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, ChevronRight } from "lucide-react";
import { JsonLd } from "@/components/confianza/json-ld";
import { NormSources } from "@/components/confianza/norm-sources";
import { NormTag } from "@/components/confianza/norm-tag";
import { FaqList } from "@/components/inicio/faq-list";
import { buttonVariants } from "@/components/ui/button";
import { DISCLAIMER, owner, ownerTraining, siteConfig } from "@/config/sitio";
import { GUIDE_CATEGORY_NAMES, GUIDES_PATH, guideDateLines, guideImagePath, guidePath, guides, type GuideEntry } from "@/content/guias/guias";
import type { Faq } from "@/content/preguntas";
import { cn } from "@/lib/utils";

/** Fecha AAAA-MM-DD → "16 de diciembre de 2026" (sin depender de la zona horaria). */
export function formatGuideDate(isoDate: string): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  return new Intl.DateTimeFormat("es-ES", { dateStyle: "long", timeZone: "UTC" }).format(new Date(Date.UTC(year, month - 1, day)));
}

/**
 * Página de una guía: ruta, titular con la pregunta, botón a la herramienta
 * que lo calcula, el texto, preguntas frecuentes y otras guías del mismo tema.
 * Lleva los datos estructurados Article y BreadcrumbList (las preguntas
 * añaden FAQPage desde FaqList).
 */
export function GuidePage({ guide, children, faqs = [] }: { guide: GuideEntry; children: ReactNode; faqs?: Faq[] }) {
  const path = guidePath(guide);
  const url = `${siteConfig.url}${path}`;
  const related = guides.filter((other) => other.slug !== guide.slug && other.category === guide.category).slice(0, 3);

  return (
    <div className="mx-auto max-w-6xl px-4 pt-6 pb-20 sm:px-6 lg:pt-10">
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "Article",
          headline: guide.title,
          description: guide.description,
          url,
          mainEntityOfPage: url,
          inLanguage: "es",
          dateModified: guide.updated,
          image: `${siteConfig.url}${guideImagePath(guide)}`,
          author: { "@type": "Organization", name: siteConfig.name, url: siteConfig.url },
          publisher: { "@type": "Organization", name: siteConfig.name, url: siteConfig.url },
        }}
      />
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "BreadcrumbList",
          itemListElement: [
            { "@type": "ListItem", position: 1, name: "Inicio", item: siteConfig.url },
            { "@type": "ListItem", position: 2, name: "Guías", item: `${siteConfig.url}${GUIDES_PATH}` },
            { "@type": "ListItem", position: 3, name: guide.title, item: url },
          ],
        }}
      />

      <nav aria-label="Ruta de navegación" className="-mx-1 overflow-x-auto">
        <ol className="flex items-center whitespace-nowrap text-sm text-muted-foreground">
          <li className="flex items-center">
            <Link href="/" className="flex min-h-12 items-center px-1 underline-offset-4 hover:text-foreground hover:underline">
              Inicio
            </Link>
          </li>
          <li className="flex items-center">
            <ChevronRight aria-hidden className="size-4 shrink-0" />
            <Link href={GUIDES_PATH} className="flex min-h-12 items-center px-1 underline-offset-4 hover:text-foreground hover:underline">
              Guías
            </Link>
          </li>
          <li className="flex min-w-0 items-center">
            <ChevronRight aria-hidden className="size-4 shrink-0" />
            <span aria-current="page" className="truncate px-1 text-foreground">
              {GUIDE_CATEGORY_NAMES[guide.category]}
            </span>
          </li>
        </ol>
      </nav>

      <header className="mt-2 max-w-3xl">
        <h1 className="text-[clamp(2rem,4vw,3rem)] leading-[1.05] font-extrabold text-balance text-foreground">{guide.title}</h1>
        <p className="mt-3 text-base leading-relaxed text-pretty text-muted-foreground sm:text-lg">{guide.description}</p>
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
          <NormTag>{guide.norm}</NormTag>
          {guideDateLines(guide).map((line) => (
            <p key={line.label} className="text-sm text-muted-foreground">
              {line.label} <time dateTime={line.date}>{formatGuideDate(line.date)}</time>
              {line.by ? ` por ${line.by}` : null}
            </p>
          ))}
        </div>
        <NormSources norm={guide.norm} className="mt-2" />
        {owner.name ? (
          <p className="mt-2 text-sm text-muted-foreground">
            Responsable:{" "}
            <Link href="/quienes-somos" className="font-medium text-foreground underline underline-offset-4">
              {owner.name}
            </Link>
            , técnico en {ownerTraining.title}
          </p>
        ) : null}
        <Link href={guide.tool.href} className={cn(buttonVariants(), "mt-6 max-w-full py-2 text-center whitespace-normal")}>
          {guide.tool.label}
          <ArrowRight aria-hidden className="size-4" />
        </Link>
      </header>

      <article className="prose-calc mt-10 max-w-3xl lg:mt-12">{children}</article>

      <aside className="mt-10 max-w-3xl rounded-card border border-border bg-card p-5 sm:p-6">
        <p className="text-base font-semibold text-foreground">¿Tu caso es distinto?</p>
        <p className="mt-1 text-base leading-relaxed text-muted-foreground">
          Mete tus datos en la herramienta y te sale el resultado con cada paso del cálculo y el artículo de la norma.
        </p>
        <Link href={guide.tool.href} className={cn(buttonVariants({ variant: "outline" }), "mt-4 max-w-full py-2 text-center whitespace-normal")}>
          {guide.tool.label}
          <ArrowRight aria-hidden className="size-4" />
        </Link>
        <p className="mt-4 text-sm text-muted-foreground">{DISCLAIMER}</p>
      </aside>

      {faqs.length > 0 ? (
        <section aria-labelledby="preguntas-guia" className="mt-12 lg:mt-16">
          <h2 id="preguntas-guia" className="text-2xl font-extrabold tracking-[-0.02em] text-foreground">
            Preguntas frecuentes
          </h2>
          <FaqList items={faqs} className="mt-4" />
        </section>
      ) : null}

      {related.length > 0 ? (
        <section aria-labelledby="otras-guias" className="mt-12 lg:mt-16">
          <h2 id="otras-guias" className="text-xl font-extrabold tracking-[-0.02em] text-foreground">
            Más guías de {GUIDE_CATEGORY_NAMES[guide.category]}
          </h2>
          <GuideList items={related} className="mt-4" />
        </section>
      ) : null}
    </div>
  );
}

/** Lista de guías en tarjetas: titular y descripción. */
export function GuideList({ items, className }: { items: GuideEntry[]; className?: string }) {
  return (
    <ul className={cn("grid gap-3 sm:grid-cols-2 lg:grid-cols-3", className)}>
      {items.map((item) => (
        <li key={item.slug}>
          <Link
            href={guidePath(item)}
            className="flex h-full flex-col rounded-card border border-border bg-card p-5 transition-colors duration-[120ms] hover:border-foreground/40 hover:bg-muted"
          >
            <span className="text-[1.0625rem] leading-snug font-semibold text-foreground">{item.title}</span>
            <span className="mt-2 line-clamp-3 text-sm leading-relaxed text-muted-foreground">{item.description}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
