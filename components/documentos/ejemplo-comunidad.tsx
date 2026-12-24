"use client";

// «Así sale en tu comunidad»: la memoria y el certificado de una vivienda
// inventada sobre el impreso de la comunidad que se elija, página a página.
// Solo se mira: no se descarga, no toca el expediente abierto y no gasta nada.

import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { PagePreview } from "@/app/documentos/vista-pagina";
import { buildDocuments, memoryFiles, REGIONS } from "@/lib/documentos/documentos";
import { withExamplePlan } from "@/lib/documentos/ejemplo-plano";
import { regionExample } from "@/lib/documentos/expediente";
import type { RegionCode } from "@/lib/documentos/tipos";
import { cn } from "@/lib/utils";

type Doc = "memoria" | "certificado";

const DOCS: ReadonlyArray<{ id: Doc; label: string }> = [
  { id: "memoria", label: "Memoria" },
  { id: "certificado", label: "Certificado" },
];

const pageButton = "inline-flex size-11 shrink-0 items-center justify-center rounded-control border-[1.5px] border-input bg-card text-foreground hover:bg-muted disabled:opacity-40";

interface RegionExampleProps {
  initialRegion?: RegionCode;
  className?: string;
}

export function RegionExample({ initialRegion = "valencia", className }: RegionExampleProps) {
  const [region, setRegion] = useState<RegionCode>(initialRegion);
  const [doc, setDoc] = useState<Doc>("memoria");
  const [index, setIndex] = useState(0);
  const set = useMemo(() => buildDocuments(withExamplePlan(regionExample(region))), [region]);
  const info = REGIONS.find((candidate) => candidate.code === region) ?? REGIONS[0];
  // La memoria completa, como en el PDF
  const pages = doc === "memoria" ? memoryFiles(set).flatMap((file) => file.pages) : set.certificate.pages;
  const at = Math.min(index, pages.length - 1);

  return (
    <div className={className}>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
        <label className="grid min-w-0 gap-1.5">
          <span className="text-[0.9375rem] font-medium text-foreground">Tu comunidad</span>
          <select
            value={region}
            onChange={(event) => {
              setRegion(event.target.value as RegionCode);
              setIndex(0);
            }}
            className="h-12 w-full min-w-0 rounded-control border-[1.5px] border-input bg-card px-3 text-base text-foreground focus:border-primary focus:ring-3 focus:ring-accent focus:outline-none"
          >
            {REGIONS.map((candidate) => (
              <option key={candidate.code} value={candidate.code}>
                {candidate.name}
              </option>
            ))}
          </select>
        </label>
        <div role="radiogroup" aria-label="Documento del ejemplo" className="grid h-12 grid-cols-2 rounded-control border-[1.5px] border-input bg-card p-[3px]">
          {DOCS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="radio"
              aria-checked={doc === item.id}
              onClick={() => {
                setDoc(item.id);
                setIndex(0);
              }}
              className={cn("rounded-thumb border-2 px-4 text-sm font-medium", doc === item.id ? "border-primary bg-primary-soft font-bold text-foreground" : "border-transparent text-foreground hover:bg-muted")}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
        {doc === "memoria" && !set.officialForm ? <span className="font-semibold text-foreground">Modelo general. </span> : null}
        {doc === "memoria" ? info.mtd : info.certificate}
      </p>

      <div className="relative mt-3 overflow-hidden rounded-[3px] border border-border bg-white shadow-card">
        <PagePreview page={pages[at]} assetBase="" />
        {/* Sello encima del impreso: que nadie confunda una captura con un documento de verdad */}
        <span aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden">
          <span className="-rotate-[32deg] text-[clamp(3rem,17vw,6.5rem)] leading-none font-extrabold tracking-[0.08em] text-black/10 select-none">EJEMPLO</span>
        </span>
      </div>

      <div className="mt-2.5 flex items-center justify-between gap-3">
        <button type="button" aria-label="Página anterior" className={pageButton} disabled={at === 0} onClick={() => setIndex(at - 1)}>
          <ChevronLeft aria-hidden className="size-5" />
        </button>
        <p aria-live="polite" className="text-center text-sm text-muted-foreground">
          Página {at + 1} de {pages.length}
        </p>
        <button type="button" aria-label="Página siguiente" className={pageButton} disabled={at === pages.length - 1} onClick={() => setIndex(at + 1)}>
          <ChevronRight aria-hidden className="size-5" />
        </button>
      </div>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
        Ejemplo con datos inventados: el titular, la empresa y la vivienda no existen. El croquis del trazado sale del plano de la vivienda, con Pro con planos.
      </p>
    </div>
  );
}
