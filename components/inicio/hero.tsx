"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, Zap } from "lucide-react";
import { features } from "@/config/sitio";
import type { Takeoff } from "@/lib/planos/medicion-portada";
import { buttonVariants } from "@/components/ui/button";
import { HeroShowcase, previews } from "./hero-showcase";

/**
 * Entrada de la portada: qué hace la web y, al lado, un plano de ejemplo que se
 * puede girar con lo que se ha medido en él. `takeoffs` llega calculado de la
 * página, para no traer aquí el lector de planos.
 */
export function Hero({ takeoffs }: { takeoffs: Record<"piso" | "edificio", Takeoff> }) {
  const [selected, setSelected] = useState(0);
  const { id } = previews[selected];
  const exampleHref = "/planos#ejemplo-" + id;
  return (
    <section className="mx-auto grid max-w-6xl gap-x-12 gap-y-8 px-4 pt-8 pb-10 sm:gap-y-6 sm:pb-12 sm:px-6 sm:pt-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:grid-rows-[auto_1fr] lg:pt-14 lg:pb-20">
      <div>
        <p className="flex items-center gap-2 text-[clamp(1rem,4.7vw,1.375rem)] leading-tight font-bold tracking-tight sm:hidden">
          <Zap aria-hidden className="size-[1.15em] shrink-0 fill-current text-[#45600a] dark:text-accent" />
          Electricidad y telecomunicaciones
        </p>
        <h1 className="leading-[0.88] font-extrabold text-balance max-sm:mt-4 max-sm:text-[clamp(2.2rem,10.6vw,4rem)] max-sm:leading-[0.99] max-sm:tracking-[-0.045em] sm:text-[5.5rem] lg:text-[6.75rem]">
          Del plano a la <br className="sm:hidden" />
          <span className="max-sm:text-[#45600a] max-sm:dark:text-accent">memoria técnica<span className="sm:hidden">.</span></span>
        </h1>
        <p className="mt-4 max-w-[27rem] leading-relaxed text-pretty text-muted-foreground sm:mt-7 sm:text-lg">
          Sube el plano, mide el cable y el tubo en 3D y saca el presupuesto, la memoria y el boletín sin volver a escribir los datos.
        </p>
        <div className="mt-6 flex flex-wrap gap-2.5 sm:mt-8">
          <Link href={exampleHref} className={buttonVariants({ variant: "accent", size: "lg", className: "max-sm:grow" })}>
            Probar ejemplo
          </Link>
          <Link href="/planos" className={buttonVariants({ variant: "outline", size: "lg", className: "max-sm:grow" })}>
            Subir plano
          </Link>
        </div>
        {/* En el móvil, lo justo antes del modelo; en ancho va en la nota de abajo */}
        <div className="mt-4 text-sm text-muted-foreground sm:hidden">
          <p className="flex items-center gap-1.5">
            <Check aria-hidden className="size-4 text-[#45600a] dark:text-accent" /> Ejemplos y cálculos gratis sin cuenta
          </p>
          {features.payments ? (
            <p className="mt-1 flex items-center gap-1.5">
              <Check aria-hidden className="size-4 shrink-0 text-[#45600a] dark:text-accent" />
              <span>Tu primer plano propio en 3D con cuenta gratuita.</span>
            </p>
          ) : null}
        </div>
      </div>
      <HeroShowcase selected={selected} onSelect={setSelected} href={exampleHref} takeoff={takeoffs[id]} className="lg:row-span-2" />
      <div className="h-fit max-w-[27rem] border-l-[3px] max-sm:hidden border-primary pl-3.5 text-sm leading-relaxed text-muted-foreground">
        <p className="text-base font-semibold text-foreground">Electricidad y telecomunicaciones</p>
        <p>Ejemplos y cálculos gratis sin cuenta, sin publicidad ni venta de datos.</p>
        {features.payments ? (
          <>
            <p>Tu primer plano propio en 3D con cuenta gratuita.</p>
            <p>
              Medir tus planos y pasarlos a la memoria va en Pro con planos.{" "}
              <Link href="/precios" className="font-semibold text-primary-text underline underline-offset-4">Ver precios</Link>
            </p>
          </>
        ) : null}
      </div>
    </section>
  );
}
