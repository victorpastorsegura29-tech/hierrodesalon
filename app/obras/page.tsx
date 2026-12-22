import type { Metadata } from "next";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { ObrasApp } from "./obras-app";

export const metadata: Metadata = {
  title: "Obras",
  description: "Cada obra con su presupuesto, memoria y boletín, actas de pruebas, partes, citas e inspecciones, y lo que falta para cerrarla.",
  alternates: { canonical: "/obras" },
  // Página personal: lo que enseña está en el dispositivo de cada uno
  robots: { index: false, follow: true },
};

export default function ObrasPage() {
  return (
    <div className="mx-auto max-w-5xl px-4 pt-8 pb-20 sm:px-6 lg:pt-12">
      <Suspense fallback={<Skeleton className="h-96 rounded-card" />}>
        <ObrasApp />
      </Suspense>
    </div>
  );
}
