import type { Metadata } from "next";
import { CuentaApp } from "./cuenta-app";

export const metadata: Metadata = {
  title: "Tu cuenta",
  description: "Entra o crea tu cuenta gratis de InstalaCalc para guardar tu plan y tus datos.",
  alternates: { canonical: "/cuenta" },
  // Página personal: no tiene sentido que salga en Google.
  robots: { index: false, follow: true },
};

export default function CuentaPage() {
  return (
    <div className="mx-auto max-w-xl px-4 pt-10 pb-20 sm:px-6 lg:pt-14">
      <CuentaApp />
    </div>
  );
}
