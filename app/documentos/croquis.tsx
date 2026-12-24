"use client";

// El croquis del trazado en el formulario: si el expediente sale de un plano,
// cómo queda y cómo quitarlo; si no, de dónde puede salir el dibujo.

import Link from "next/link";
import { PencilRuler, Trash2 } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import type { DocFile } from "@/lib/documentos/pagina";
import type { Dossier } from "@/lib/documentos/tipos";
import type { UpdateDossier } from "./tipos";
import { PagePreview } from "./vista-pagina";

interface SketchFieldProps {
  dossier: Dossier;
  update: UpdateDossier;
  /** Las hojas del croquis, si el expediente trae dibujo. */
  sketch: DocFile | null;
}

export function SketchField({ dossier, update, sketch }: SketchFieldProps) {
  if (!sketch || dossier.sketches.length === 0) {
    return (
      <div className="mb-4 rounded-control border border-border bg-muted p-3.5">
        <p className="font-semibold text-foreground">Croquis del trazado</p>
        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
          Sale dibujado si el expediente viene de un plano: la planta a escala con los mecanismos y el recorrido de cada circuito, dentro del impreso o en hoja adjunta. Sin plano, el sitio queda libre
          para hacerlo a mano. Pasar un plano a la memoria va con Pro con planos.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Link href="/planos/dibujar" className={buttonVariants({ variant: "outline", size: "compact" })}>
            <PencilRuler aria-hidden />
            Dibujar el plano
          </Link>
          <Link href="/planos" className={buttonVariants({ variant: "ghost", size: "compact" })}>
            Abrir uno que ya tengo
          </Link>
        </div>
      </div>
    );
  }
  const { plan } = dossier;
  return (
    <div className="mb-4 grid gap-3 rounded-control border border-border bg-card p-3.5 sm:grid-cols-[minmax(0,13rem)_minmax(0,1fr)] sm:gap-4">
      <div className="self-start overflow-hidden rounded-[3px] border border-border">
        <PagePreview page={sketch.pages[0]} assetBase="" />
      </div>
      <div className="min-w-0">
        <p className="font-semibold text-foreground">Croquis del trazado</p>
        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
          Va dibujado en la memoria{sketch.pages.length > 1 ? `, en ${sketch.pages.length} hojas` : ""}: la planta a escala, los mecanismos y el recorrido de cada circuito
          {plan?.files ? `, del plano «${plan.files}»` : ""}. Si cambias una sección o un automático, la leyenda cambia con él.
        </p>
        <Button variant="outline" size="compact" className="mt-3" onClick={() => update((draft) => void (draft.sketches = []))}>
          <Trash2 aria-hidden />
          Quitar el dibujo
        </Button>
      </div>
    </div>
  );
}
