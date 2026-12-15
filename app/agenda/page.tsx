import type { Metadata } from "next";
import { NormTag } from "@/components/confianza/norm-tag";
import { AgendaApp } from "./agenda-app";

export const metadata: Metadata = {
  title: "Agenda de clientes e inspecciones",
  description:
    "Clientes, instalaciones y citas en el móvil. Calcula cuándo vence la inspección periódica de cada instalación (ITC-BT-05) y te avisa con tiempo.",
  alternates: { canonical: "/agenda" },
  // Sin enlazar ni indexar hasta que víctor la dé por buena.
  robots: { index: false, follow: false },
};

export default function AgendaPage() {
  return (
    <div className="mx-auto max-w-5xl px-4 pt-8 pb-20 sm:px-6 lg:pt-12">
      <header className="max-w-3xl">
        <p className="label-instrument text-primary-text">Agenda</p>
        <h1 className="mt-2 text-[2rem] leading-tight font-extrabold tracking-tight text-balance text-foreground sm:text-4xl">
          Clientes, citas e inspecciones
        </h1>
        <p className="mt-3 text-lg leading-relaxed text-pretty text-muted-foreground">
          Apunta cada obra con su fecha de certificado y la agenda te avisa de cuándo le toca la inspección del organismo de control, para que
          ofrezcas la revisión antes que nadie.
        </p>
        <NormTag className="mt-4">REBT · ITC-BT-05</NormTag>
      </header>
      <AgendaApp />
    </div>
  );
}
