import type { Metadata } from "next";
import { BackupApp } from "@/components/dispositivo/copia-app";

export const metadata: Metadata = {
  title: "Copia de lo guardado",
  description: "Descarga una copia de tus presupuestos, partes, actas, agenda, cuadros y planos dibujados en este dispositivo, y cárgala en otro sin perder nada.",
  alternates: { canonical: "/copia" },
  robots: { index: false, follow: false },
};

export default function BackupPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 pt-8 pb-20 sm:px-6 lg:pt-12">
      <header className="max-w-3xl">
        <p className="label-instrument text-primary-text">Copia</p>
        <h1 className="mt-2 text-[2rem] leading-tight font-extrabold tracking-tight text-balance text-foreground sm:text-4xl">
          Que no se pierda tu trabajo
        </h1>
        <p className="mt-3 text-lg leading-relaxed text-pretty text-muted-foreground">
          Presupuestos, partes, actas, agenda, cuadros, planos dibujados y cálculos se guardan en este dispositivo. Descarga una copia de vez en cuando y
          guárdala fuera: si el navegador borra lo guardado o cambias de móvil, la cargas aquí y vuelve todo.
        </p>
      </header>
      <BackupApp />
    </div>
  );
}
