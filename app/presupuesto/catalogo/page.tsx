import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { CatalogApp } from "./catalogo-app";

export const metadata: Metadata = {
  title: "Tu catálogo de material y tarifas",
  description: "Tus precios de material y mano de obra, las tarifas de tus almacenes en Excel, CSV o BC3 y el material de cada partida del plano, para que cada presupuesto salga con ellos.",
  alternates: { canonical: "/presupuesto/catalogo" },
  // Son los datos de cada instalador: ni se indexa ni va en el mapa del sitio.
  robots: { index: false, follow: false },
};

export default function CatalogPage() {
  return (
    <div className="mx-auto max-w-5xl px-4 pt-8 pb-20 sm:px-6 lg:pt-12">
      <Link href="/presupuesto" className="inline-flex min-h-10 items-center gap-1.5 text-sm font-semibold text-primary-text underline-offset-2 hover:underline">
        <ArrowLeft aria-hidden className="size-4" />
        Volver al presupuesto
      </Link>
      <header className="mt-2 max-w-3xl">
        <p className="label-instrument text-primary-text">Presupuestos</p>
        <h1 className="mt-2 text-[2rem] leading-tight font-extrabold tracking-tight text-balance text-foreground sm:text-4xl">Tu catálogo de material</h1>
        <p className="mt-3 text-lg leading-relaxed text-pretty text-muted-foreground">
          Pon una vez tus precios, o lo que te cuesta cada cosa y tu margen, e importa las tarifas de tus almacenes. Cada presupuesto sale con ellos: los que haces a mano y
          los que salen de un plano.
        </p>
      </header>
      <CatalogApp />
    </div>
  );
}
