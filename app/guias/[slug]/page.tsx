import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { siteConfig } from "@/config/sitio";
import { GuidePage } from "@/components/guias/guide-page";
import { guideImagePath, guidePath, guides } from "@/content/guias/guias";
import { guideTexts } from "@/content/guias/textos";

// Todas las guías se generan al compilar; cualquier otra dirección da 404.
export const dynamicParams = false;

export function generateStaticParams() {
  return guides.map((guide) => ({ slug: guide.slug }));
}

export async function generateMetadata({ params }: PageProps<"/guias/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const guide = guides.find((candidate) => candidate.slug === slug);
  if (!guide) return {};
  return {
    title: guide.metaTitle,
    description: guide.description,
    alternates: { canonical: guidePath(guide) },
    openGraph: {
      type: "article",
      siteName: siteConfig.name,
      locale: "es_ES",
      title: guide.title,
      description: guide.description,
      url: guidePath(guide),
      modifiedTime: guide.updated,
      // Imagen propia de la guía (scripts/og/generar-og.cjs). Al dar openGraph
      // propio Next.js no pone la general: si faltara, se vería sin imagen.
      images: [{ url: guideImagePath(guide), width: 1200, height: 630, alt: guide.title }],
    },
  };
}

export default async function GuiaPage({ params }: PageProps<"/guias/[slug]">) {
  const { slug } = await params;
  const guide = guides.find((candidate) => candidate.slug === slug);
  const text = guideTexts[slug];
  if (!guide || !text) notFound();
  const { Content, faqs } = text;
  return (
    <GuidePage guide={guide} faqs={faqs}>
      <Content />
    </GuidePage>
  );
}
