"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Check, Upload, Zap } from "lucide-react";
import { HeroShowcase, previews } from "./hero-showcase";

export function Hero() {
  const [selected, setSelected] = useState(0);
  const exampleHref = "/planos#ejemplo-" + previews[selected].id;
  return (
    <section className="relative isolate overflow-hidden">
      <div aria-hidden className="bg-grid absolute inset-0 -z-10 opacity-60 [mask-image:linear-gradient(110deg,transparent_12%,black_85%)]" />
      <div className="mx-auto grid max-w-6xl items-center gap-8 px-4 py-8 sm:px-6 sm:py-12 lg:grid-cols-[1fr_1.05fr] lg:gap-10 lg:py-16 xl:py-20">
        <div>
          <p className="flex items-center gap-2 text-[clamp(1rem,4.7vw,1.375rem)] leading-tight font-bold tracking-tight text-foreground">
            <Zap aria-hidden className="size-[1.15em] shrink-0 fill-current text-[#45600a] dark:text-accent" />
            Electricidad y telecomunicaciones
          </p>
          <h1 className="mt-4 text-[clamp(2.35rem,10.6vw,4.5rem)] leading-[0.99] font-extrabold tracking-[-0.045em] lg:text-[clamp(3rem,5vw,4rem)]">
            Del plano a la<br />
            <span className="text-[#45600a] dark:text-accent">memoria técnica.</span>
          </h1>
          <p className="mt-4 max-w-[29rem] text-base leading-relaxed text-pretty text-muted-foreground sm:mt-6 sm:text-lg">
            Mide cable y tubo en 3D, prepara el presupuesto y genera la memoria y el boletín sin volver a escribir los datos.
          </p>
          <div className="mt-6 flex flex-wrap gap-2.5 sm:mt-8">
            <Link href={exampleHref} className="group inline-flex min-h-13 items-center justify-center gap-2 rounded-control bg-accent px-4 font-semibold text-accent-foreground transition-colors hover:bg-accent-hover max-sm:grow sm:px-5">
              Probar ejemplo <ArrowRight aria-hidden className="size-5 transition-transform group-hover:translate-x-1" />
            </Link>
            <Link href="/planos" className="inline-flex min-h-13 items-center justify-center gap-2 rounded-control border border-border bg-card px-4 font-semibold hover:border-foreground max-sm:grow sm:px-5">
              <Upload aria-hidden className="size-4 max-[380px]:hidden" /> Subir plano
            </Link>
          </div>
          <p className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
            {["Gratis y sin registro", "REBT e ICT"].map(text => (
              <span key={text} className="flex items-center gap-1.5"><Check aria-hidden className="size-4 text-[#45600a] dark:text-accent" />{text}</span>
            ))}
          </p>
        </div>
        <HeroShowcase selected={selected} onSelect={setSelected} href={exampleHref} />
      </div>
    </section>
  );
}
