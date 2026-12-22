import type { Metadata } from "next";
import { IphoneStorageNotice } from "@/components/dispositivo/aviso-iphone";
import { PageHeader } from "@/components/inicio/page-header";
import { WorkTools } from "@/components/inicio/work-tools";
import { ContinueWork } from "@/components/inicio/continue-work";

export const metadata: Metadata = {
  title: "Herramientas para la obra",
  description:
    "Acta de pruebas, partes de trabajo con firma, agenda de inspecciones, etiquetas del cuadro y bloques DXF, para usar desde el móvil y sin cobertura.",
  alternates: { canonical: "/en-la-obra" },
};

/** Herramientas pequeñas para el día a día de la obra. */
export default function EnLaObraPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 pt-10 pb-20 sm:px-6 lg:pt-14">
      <PageHeader
        eyebrow="En la obra"
        title="Para el día a día, desde el móvil"
        intro="Herramientas pequeñas para lo que se apunta y se entrega a pie de obra."
      />
      <IphoneStorageNotice className="mt-6 max-w-3xl" />
      <ContinueWork />
      <WorkTools />
    </div>
  );
}
