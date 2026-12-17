import type { Metadata } from "next";
import { VerificarApp } from "./verificar-app";

export const metadata: Metadata = {
  title: "Comprobar un informe",
  description:
    "Escribe el código de verificación de un informe PDF de InstalaCalc para ver los datos y el resultado que se registraron al descargarlo.",
  alternates: { canonical: "/verificar" },
  // Cada comprobación es de un informe concreto: no tiene sentido en Google.
  robots: { index: false, follow: true },
};

export default function VerificarPage() {
  return (
    <div className="mx-auto max-w-3xl px-4 pt-8 pb-20 sm:px-6 lg:pt-12">
      <header>
        <p className="label-instrument text-primary-text">Verificación</p>
        <h1 className="mt-2 text-[2rem] leading-tight font-extrabold tracking-tight text-balance text-foreground sm:text-4xl">
          Comprobar un informe
        </h1>
        <p className="mt-3 text-lg leading-relaxed text-pretty text-muted-foreground">
          Los informes PDF de las calculadoras llevan un código y un QR. Con el código ves los datos y el resultado que se
          registraron al descargar el informe: si el PDF dice otra cosa, se ha cambiado después.
        </p>
      </header>
      <VerificarApp />
    </div>
  );
}
