import Link from "next/link";
import { ArrowRight, Check, FileText, Map as MapIcon, Receipt } from "lucide-react";
import type { ReactNode } from "react";
import { buttonVariants } from "@/components/ui/button";
import { Reveal } from "@/components/ui/reveal";
import { cn } from "@/lib/utils";
import { homeImages } from "./home-images";

interface ToolRowProps {
  eyebrow: string;
  title: string;
  intro: string;
  bullets: string[];
  /** Nota pequeña debajo de la lista (un límite que conviene saber). */
  note?: string;
  href: string;
  action: string;
  media: ReactNode;
  /** La imagen a la izquierda en escritorio (para alternar las filas). */
  mediaFirst?: boolean;
}

/** Una herramienta principal: texto con lo que hace y, al lado, cómo se ve. */
function ToolRow({ eyebrow, title, intro, bullets, note, href, action, media, mediaFirst }: ToolRowProps) {
  return (
    <div className="grid items-center gap-8 lg:grid-cols-2 lg:gap-16">
      <Reveal className={cn(mediaFirst && "lg:order-2")}>
        <p className="label-instrument text-muted-foreground">{eyebrow}</p>
        <h3 className="mt-3 text-[1.75rem] leading-[1.08] font-extrabold tracking-[-0.02em] text-balance text-foreground sm:text-[2rem]">
          {title}
        </h3>
        <p className="mt-3 text-lg leading-relaxed text-pretty text-muted-foreground">{intro}</p>
        <ul className="mt-5 grid gap-3">
          {bullets.map((bullet) => (
            <li key={bullet} className="flex items-start gap-3 text-base leading-snug text-foreground">
              <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-tag border border-input bg-card">
                <Check aria-hidden className="size-3.5 text-foreground" strokeWidth={2.5} />
              </span>
              {bullet}
            </li>
          ))}
        </ul>
        {note ? <p className="mt-4 text-sm leading-relaxed text-muted-foreground">{note}</p> : null}
        <Link href={href} className={cn(buttonVariants({ variant: "primary", size: "lg" }), "mt-7 w-full sm:w-auto")}>
          {action}
          <ArrowRight aria-hidden />
        </Link>
      </Reveal>
      <Reveal delay={120} className={cn(mediaFirst && "lg:order-1")}>
        {media}
      </Reveal>
    </div>
  );
}

/** Imagen de la web en una ventana con su rótulo, como en la portada. */
function Window({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="overflow-hidden rounded-card border border-border bg-card shadow-raised">
      <p className="label-instrument border-b border-border px-4 py-3 text-foreground">{label}</p>
      <div className="bg-[#F4F5F0]">{children}</div>
    </div>
  );
}

const steps = [
  { icon: MapIcon, title: "Plano", text: "Metros, mecanismos y circuitos", href: "/planos" },
  { icon: FileText, title: "Memoria y boletín", text: "Los datos llegan ya rellenos", href: "/documentos" },
  { icon: Receipt, title: "Presupuesto", text: "Con tus precios, en PDF", href: "/presupuesto" },
] as const;

/**
 * Las herramientas que más tiempo ahorran (planos y documentos), cada una con
 * una captura real, y la cadena que las une: lo medido en el plano pasa a la
 * memoria y al presupuesto sin volver a escribirlo.
 */
export function MainTools() {
  return (
    <div className="mt-12 grid gap-20 lg:mt-16 lg:gap-28">
      <ToolRow
        eyebrow="Planos y proyectos"
        title="Sube el plano y saca los metros de tubo y de cable"
        intro="Lee el plano de una vivienda, un local, una oficina o un edificio entero y monta la instalación en 3D para revisarla."
        bullets={[
          "Planos en DXF y en PDF salido del programa de CAD, de una planta o de todas",
          "Encuentra las estancias y los mecanismos y traza cada circuito desde el cuadro",
          "Metros de tubo y de conductor por circuito, en 3D y en planta",
          "Electricidad y telecomunicaciones en dos modelos separados",
          "Corriges a mano lo que haga falta: puntos, estancias y circuitos",
        ]}
        note="Los metros son una estimación para presupuestar y pedir material, con un margen que puedes cambiar. El plano se lee en tu navegador: no se sube a ningún servidor."
        href="/planos"
        action="Probar con un plano de ejemplo"
        media={
          <Window label="Modelo eléctrico del edificio · ejemplo">
            {/* eslint-disable-next-line @next/next/no-img-element -- web estática: las imágenes ya van optimizadas en /public */}
            <img
              src={homeImages.building3d.src}
              width={homeImages.building3d.width}
              height={homeImages.building3d.height}
              alt="Edificio de cuatro plantas en 3D con viviendas, un local comercial y zonas comunes, y el recorrido de los circuitos en colores"
              loading="lazy"
              decoding="async"
              className="block h-auto w-full"
            />
          </Window>
        }
      />

      <ToolRow
        mediaFirst
        eyebrow="Memorias y documentos"
        title="La memoria técnica y el boletín, listos en PDF"
        intro="Rellena los datos de la instalación, o tráelos del plano, y obtén la documentación que pide la ITC-BT-04."
        bullets={[
          "Memoria técnica de diseño (MTD) con el esquema unifilar y los cálculos justificativos",
          "Borrador del certificado de instalación (boletín) con los mismos datos",
          "En la Comunitat Valenciana, el impreso oficial de la MTD relleno casilla a casilla",
          "En el resto de comunidades, un modelo general con lo que pide la ITC-BT-04",
        ]}
        note="El certificado oficial se tramita en la plataforma de tu comunidad (en la valenciana, CERTINS): la web te deja los datos preparados."
        href="/documentos"
        action="Hacer una memoria"
        media={
          <div className="relative pb-10 sm:pb-14">
            <Window label="Memoria técnica de diseño · ejemplo">
              {/* eslint-disable-next-line @next/next/no-img-element -- web estática: las imágenes ya van optimizadas en /public */}
              <img
                src={homeImages.singleLine.src}
                width={homeImages.singleLine.width}
                height={homeImages.singleLine.height}
                alt="Esquema unifilar de una vivienda, con el interruptor general, los diferenciales y cada circuito con su sección"
                loading="lazy"
                decoding="async"
                className="block h-auto w-full bg-white"
              />
            </Window>
            <div className="absolute right-4 bottom-0 w-[34%] max-w-[11rem] rotate-[3deg] overflow-hidden rounded-[4px] border border-black/10 bg-white shadow-raised">
              {/* eslint-disable-next-line @next/next/no-img-element -- web estática: las imágenes ya van optimizadas en /public */}
              <img
                src={homeImages.reportCover.src}
                width={homeImages.reportCover.width}
                height={homeImages.reportCover.height}
                alt="Primera hoja de la memoria técnica de diseño"
                loading="lazy"
                decoding="async"
                className="block h-auto w-full"
              />
            </div>
          </div>
        }
      />

      {/* La cadena: lo de un paso pasa al siguiente */}
      <Reveal>
        <div className="rounded-card border border-border bg-card p-5 sm:p-7">
          <p className="label-instrument text-muted-foreground">Todo enlazado</p>
          <p className="mt-2 max-w-2xl text-lg leading-snug font-semibold text-pretty text-foreground">
            Lo que mides en el plano pasa a la memoria y al presupuesto sin volver a escribirlo.
          </p>
          <ol className="mt-6 grid gap-3 md:grid-cols-3 md:gap-8">
            {steps.map((step, index) => (
              <li key={step.title} className="relative">
                <Link
                  href={step.href}
                  className="group flex h-full items-center gap-3.5 rounded-control border border-border bg-background p-4 transition-[border-color,transform] duration-200 ease-out hover:-translate-y-0.5 hover:border-foreground"
                >
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-control bg-muted text-foreground">
                    <step.icon aria-hidden className="size-5" />
                  </span>
                  <span className="min-w-0">
                    <span className="flex items-baseline gap-2">
                      <span className="font-mono text-xs text-muted-foreground">{index + 1}</span>
                      <span className="text-[0.9375rem] font-semibold text-foreground">{step.title}</span>
                    </span>
                    <span className="block text-sm leading-snug text-muted-foreground">{step.text}</span>
                  </span>
                </Link>
                {/* Flecha entre pasos, solo cuando van en fila */}
                {index < steps.length - 1 ? (
                  <ArrowRight aria-hidden className="absolute top-1/2 -right-[1.625rem] hidden size-5 -translate-y-1/2 text-muted-foreground md:block" />
                ) : null}
              </li>
            ))}
          </ol>
        </div>
      </Reveal>
    </div>
  );
}
