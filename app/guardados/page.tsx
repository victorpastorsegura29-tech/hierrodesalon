import type { Metadata } from "next";
import { IphoneStorageNotice } from "@/components/dispositivo/aviso-iphone";
import { SavedCalcsPage } from "@/components/historial/saved-list";

export const metadata: Metadata = {
  title: "Cálculos guardados",
  description: "Tus últimos cálculos, guardados en este móvil u ordenador sin necesidad de cuenta.",
  alternates: { canonical: "/guardados" },
  robots: { index: false, follow: false },
};

export default function SavedPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 pt-8 pb-20 sm:px-6 lg:pt-12">
      <header className="max-w-3xl">
        <p className="label-instrument text-primary-text">Guardados</p>
        <h1 className="mt-2 text-[2rem] leading-tight font-extrabold tracking-tight text-balance text-foreground sm:text-4xl">
          Tus últimos cálculos
        </h1>
        <p className="mt-3 text-lg leading-relaxed text-pretty text-muted-foreground">
          Se guardan solos en este dispositivo, sin cuenta y sin enviarse a ningún sitio. Guarda los{" "}
          30 últimos; los que fijes no se borran.
        </p>
      </header>
      <IphoneStorageNotice className="mt-6 max-w-3xl" />
      <SavedCalcsPage />
    </div>
  );
}
