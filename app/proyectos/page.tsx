import type { Metadata } from "next";
import { ProyectosApp } from "./proyectos-app";

export const metadata: Metadata = {
  title: "Mis proyectos",
  description: "Tus obras guardadas en tu cuenta de InstalaCalc: la memoria y el boletín de cada una, con sus presupuestos, actas y partes, en todos tus dispositivos.",
  alternates: { canonical: "/proyectos" },
  // Página personal: no tiene nada que enseñar en un buscador
  robots: { index: false, follow: true },
};

export default function ProyectosPage() {
  return (
    <div className="mx-auto max-w-4xl px-4 pt-8 pb-20 sm:px-6 lg:pt-12">
      <header className="max-w-3xl">
        <p className="label-instrument text-primary-text">Proyectos</p>
        <h1 className="mt-2 text-[2rem] leading-tight font-extrabold tracking-tight text-balance text-foreground sm:text-4xl">Tus obras, guardadas en tu cuenta</h1>
        <p className="mt-3 text-lg leading-relaxed text-pretty text-muted-foreground">
          Cada proyecto guarda la memoria y el boletín de una obra. Lo empiezas en el móvil y lo terminas en el ordenador: está en todos tus dispositivos.
        </p>
      </header>
      <ProyectosApp />
    </div>
  );
}
