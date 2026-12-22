import Link from "next/link";
import { ArrowRight, BookOpen, Calculator, HardHat, LayoutGrid, Receipt, Tag } from "lucide-react";
import type { ReactNode } from "react";
import { Reveal } from "@/components/ui/reveal";
import { GUIDES_PATH, guidePath, guides } from "@/content/guias/guias";
import { calculators } from "@/lib/calculadoras";
import { homeImages } from "./home-images";

const calculatorCount = calculators.filter((entry) => entry.available).length;

interface BigCardProps {
  href: string;
  title: string;
  text: string;
  action: string;
  image: { src: string; width: number; height: number };
  alt: string;
  /** Fondo detrás de la captura (las hojas de la memoria van en blanco). */
  imageBackground: string;
}

/** Tarjeta grande con captura: para las dos herramientas principales. */
function BigCard({ href, title, text, action, image, alt, imageBackground }: BigCardProps) {
  return (
    <Link
      href={href}
      className="group flex h-full flex-col overflow-hidden rounded-card border border-border bg-card transition-[transform,border-color] duration-200 ease-out hover:-translate-y-0.5 hover:border-foreground active:translate-y-0 active:scale-[0.995]"
    >
      <div className="flex aspect-[16/9] items-center justify-center overflow-hidden border-b border-border" style={{ background: imageBackground }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- web estática: las imágenes ya van optimizadas en /public */}
        <img
          src={image.src}
          width={image.width}
          height={image.height}
          alt={alt}
          loading="lazy"
          decoding="async"
          className="h-full w-full object-cover object-center"
        />
      </div>
      <div className="flex flex-1 flex-col p-3.5 sm:p-6">
        <h3 className="text-[1.0625rem] leading-[1.15] font-extrabold tracking-[-0.02em] text-balance text-foreground sm:text-[1.5rem] sm:leading-[1.1]">{title}</h3>
        <p className="mt-1.5 text-[0.8125rem] leading-snug text-pretty text-muted-foreground sm:mt-2 sm:text-base sm:leading-relaxed">{text}</p>
        <span className="mt-auto inline-flex items-center gap-1.5 pt-3.5 text-sm font-semibold whitespace-nowrap text-foreground sm:pt-5 sm:text-[0.9375rem]">
          {action}
          <ArrowRight aria-hidden className="size-4 transition-transform duration-200 ease-out group-hover:translate-x-1 max-sm:hidden" />
        </span>
      </div>
    </Link>
  );
}

const smallCards: Array<{ href: string; icon: typeof Calculator; title: string; text: ReactNode }> = [
  {
    href: "/calculadoras",
    icon: Calculator,
    title: "Calculadoras",
    text: `${calculatorCount} cálculos de electricidad y de teleco, gratis y con el paso a paso.`,
  },
  {
    href: "/cuadro",
    icon: LayoutGrid,
    title: "Cuadro eléctrico",
    text: "Monta y cablea el cuadro de una vivienda, un local o tu plano.",
  },
  {
    href: "/presupuesto",
    icon: Receipt,
    title: "Presupuesto",
    text: "A mano o con lo medido en el plano, con tus precios y en PDF.",
  },
  {
    href: "/en-la-obra",
    icon: HardHat,
    title: "En la obra",
    text: "Acta de pruebas, partes de trabajo, agenda y etiquetas del cuadro.",
  },
  {
    href: GUIDES_PATH,
    icon: BookOpen,
    title: "Guías",
    text: "Dudas de obra resueltas con la norma y un caso de ejemplo.",
  },
  {
    href: "/precios",
    icon: Tag,
    title: "Precios",
    text: "Gratis para empezar. Documentos sueltos o plan Pro, sin permanencia.",
  },
];

/** Guías enlazadas desde la portada. */
const FEATURED_GUIDES = ["circuitos-vivienda-electrificacion-basica-elevada", "caida-de-tension-cable-2-5-mm2", "inspeccion-periodica-instalacion-electrica"];
const featuredGuides = FEATURED_GUIDES.flatMap((slug) => guides.filter((guide) => guide.slug === slug));

/**
 * «Por dónde empezar»: la portada no repite cada apartado entero, solo enseña
 * qué hay y lleva a su página. Planos y memorias, con captura y más grandes;
 * el resto, en tarjetas pequeñas.
 */
export function StartHere() {
  return (
    <div className="mt-6 grid gap-2.5 sm:mt-10 sm:gap-4">
      {/* Dos columnas también en el móvil, como en escritorio */}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-4">
        <Reveal className="grid">
          <BigCard
            href="/planos"
            title="Sube el plano y saca los metros de tubo y de cable"
            text="DXF o PDF de una vivienda, un local o un edificio entero, en 3D y en planta. Lo medido pasa a la memoria y al presupuesto."
            action="Abrir planos"
            image={homeImages.building3d}
            alt="Edificio de cuatro plantas en 3D con el recorrido de los circuitos en colores"
            imageBackground="#F4F5F0"
          />
        </Reveal>
        <Reveal delay={80} className="grid">
          <BigCard
            href="/documentos"
            title="La memoria técnica y el boletín, listos en PDF"
            text="Memoria técnica de diseño con esquema unifilar y cálculos, y el certificado. En quince comunidades, la memoria va en su impreso oficial."
            action="Hacer una memoria"
            image={homeImages.singleLine}
            alt="Esquema unifilar de una vivienda hecho con la web"
            imageBackground="#FFFFFF"
          />
        </Reveal>
      </div>

      <ul className="grid grid-cols-2 gap-2.5 sm:gap-4 lg:grid-cols-3">
        {smallCards.map((card, index) => (
          <Reveal as="li" key={card.href} delay={160 + index * 50} className="grid">
            <Link
              href={card.href}
              className="group relative flex h-full flex-col rounded-card border border-border bg-card p-3.5 transition-[transform,border-color] duration-200 ease-out hover:-translate-y-0.5 hover:border-foreground active:translate-y-0 active:scale-[0.99] sm:p-5"
            >
              <span className="flex size-9 items-center justify-center rounded-control bg-muted text-foreground sm:size-10">
                <card.icon aria-hidden className="size-5" />
              </span>
              <span className="mt-3 text-[0.9375rem] leading-snug font-bold text-foreground sm:mt-4 sm:text-[1.0625rem]">{card.title}</span>
              <span className="mt-1 pr-5 text-[0.8125rem] leading-snug text-muted-foreground sm:pr-6 sm:text-sm sm:leading-relaxed">{card.text}</span>
              <ArrowRight
                aria-hidden
                className="absolute right-3.5 bottom-3.5 size-4 sm:right-5 sm:bottom-5 sm:size-5 text-foreground transition-transform duration-200 ease-out group-hover:translate-x-1"
              />
            </Link>
          </Reveal>
        ))}
      </ul>

      {/* Tres guías a mano: las dudas que más se repiten en la obra */}
      <Reveal className="mt-4 rounded-card border border-border bg-card p-4 sm:mt-6 sm:p-6">
        <h3 className="text-[1.0625rem] font-bold text-foreground sm:text-lg">Guías con casos resueltos</h3>
        <ul className="mt-2 grid gap-x-6 sm:grid-cols-3">
          {featuredGuides.map((guide) => (
            <li key={guide.slug}>
              <Link href={guidePath(guide)} className="flex min-h-11 items-center py-1.5 text-[0.9375rem] leading-snug text-foreground underline decoration-foreground/30 underline-offset-4 hover:decoration-foreground">
                {guide.title}
              </Link>
            </li>
          ))}
        </ul>
        <Link href={GUIDES_PATH} className="mt-2 inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-foreground">
          Ver todas las guías
          <ArrowRight aria-hidden className="size-4" />
        </Link>
      </Reveal>
    </div>
  );
}
