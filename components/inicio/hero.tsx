"use client";

import { useState } from "react";
import Link from "next/link";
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
    <section className="mx-auto grid max-w-6xl gap-x-12 gap-y-6 px-4 pt-7 pb-12 sm:px-6 sm:pt-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:grid-rows-[auto_1fr] lg:pt-14 lg:pb-20">
      <div>
        <h1 className="text-[clamp(3.25rem,15.5vw,5.5rem)] leading-[0.88] font-extrabold text-balance lg:text-[6.75rem]">
          Del plano a la memoria técnica
        </h1>
        <p className="mt-5 max-w-[27rem] text-[1.0625rem] leading-relaxed text-pretty text-muted-foreground sm:mt-7 sm:text-lg">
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
      </div>
      <HeroShowcase selected={selected} onSelect={setSelected} href={exampleHref} takeoff={takeoffs[id]} className="lg:row-span-2" />
      <div className="h-fit max-w-[27rem] border-l-[3px] border-primary pl-3.5 text-sm leading-relaxed text-muted-foreground">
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
