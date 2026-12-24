import Link from "next/link";
import dynamic from "next/dynamic";
import { useState } from "react";
import { LoaderCircle } from "lucide-react";
import { formatNumber } from "@/lib/formato";
import type { Takeoff } from "@/lib/planos/medicion-portada";
import { cn } from "@/lib/utils";
import { homeImages } from "./home-images";

const Preview3D = dynamic(() => import("./preview-3d"), { ssr: false });

export const previews = [
  { id: "piso", label: "Piso", title: "Piso de 3 dormitorios", image: homeImages.dwelling3d },
  { id: "edificio", label: "Edificio", title: "Edificio de 4 plantas", image: homeImages.building3d },
] as const;

const metres = (value: number) => `${formatNumber(value, 0)} m`;

/**
 * El plano de ejemplo y su medición. El modelo va suelto sobre el fondo de la
 * página, sin marco; debajo, la tabla dice cuánto cable y tubo lleva cada
 * circuito, con el color que tiene en el modelo.
 */
export function HeroShowcase({ selected, onSelect, href, takeoff, className }: {
  selected: number;
  onSelect: (index: number) => void;
  href: string;
  takeoff: Takeoff;
  className?: string;
}) {
  const preview = previews[selected];
  const [separated, setSeparated] = useState(false);
  // En el móvil se ve el total y las filas se abren aparte
  const [open, setOpen] = useState(false);
  const byCircuit = takeoff.rows.some((row) => row.conduitM !== undefined);
  return (
    <figure className={cn("min-w-0", className)}>
      <div className="flex items-end justify-between gap-3 border-b-[3px] border-primary">
        <div role="group" aria-label="Tipo de plano" className="flex">
          {previews.map(({ id, label }, index) => (
            <button type="button" key={id} onClick={() => onSelect(index)} aria-pressed={selected === index}
              className="min-h-11 rounded-t-control px-4 text-[0.9375rem] font-semibold text-muted-foreground transition-colors duration-150 hover:text-foreground focus-visible:outline-offset-[-3px] aria-pressed:bg-primary aria-pressed:text-primary-foreground">
              {label}
            </button>
          ))}
        </div>
        {preview.id === "edificio" ? null : (
          <span className="pb-2.5 text-sm text-muted-foreground">Arrastra para girar</span>
        )}
      </div>
      <div className="group/preview peer/preview relative aspect-[1.42] min-h-64 w-full overflow-hidden bg-[var(--stage)]">
        <Preview3D id={preview.id} title={preview.title} separated={preview.id === "edificio" && separated} />
        <div className="pointer-events-none absolute inset-0 z-10 bg-[#f4f5f0] group-has-[[data-ready=true]]/preview:hidden">
          {/* eslint-disable-next-line @next/next/no-img-element -- Capturas WebP optimizadas para la exportación estática. */}
          <img {...preview.image} alt={"Instalación eléctrica en 3D. " + preview.title} fetchPriority="high"
            className="size-full object-contain" />
          <span role="status" className="absolute bottom-2 left-2 flex items-center gap-2 rounded-control bg-card px-3 py-2 text-xs text-foreground group-has-[[data-unavailable]]/preview:hidden">
            <LoaderCircle aria-hidden className="size-4 motion-safe:animate-spin" /> Preparando 3D…
          </span>
        </div>
      </div>
      {preview.id === "edificio" && (
        <button type="button" onClick={() => setSeparated(value => !value)}
          className="hidden min-h-11 w-full items-center justify-center rounded-control border-[1.5px] border-primary text-sm font-semibold hover:bg-muted focus-visible:outline-offset-[-4px] peer-has-[[data-ready=true]]/preview:flex">
          {separated ? "Juntar plantas" : "Separar plantas"}
        </button>
      )}
      <figcaption aria-live="polite" className="mt-3">
        <table className="w-full text-[0.9375rem] tabular-nums">
          <caption className="sr-only">Medición del {preview.title.charAt(0).toLowerCase() + preview.title.slice(1)}, con el margen de corte</caption>
          <thead className="text-sm text-muted-foreground">
            <tr>
              <th scope="col" className="pb-1.5 text-left font-normal">{byCircuit ? "Con margen de corte" : "Circuitos interiores, sin derivaciones individuales"}</th>
              <th scope="col" className="pb-1.5 text-right align-bottom font-normal">{byCircuit ? "Cable" : "Metros"}</th>
              {byCircuit ? <th scope="col" className="pb-1.5 text-right align-bottom font-normal">Tubo</th> : null}
            </tr>
          </thead>
          <tbody id="medicion-circuitos" className={cn(!open && "max-sm:hidden")}>
            {takeoff.rows.map((row) => (
              <tr key={row.label} className="border-b border-border">
                <th scope="row" className="py-1.5 pr-2 text-left leading-snug font-normal">
                  <span className="flex items-baseline gap-2.5">
                    {row.color ? <span aria-hidden className="h-[5px] w-5 shrink-0 -translate-y-[3px] rounded-full" style={{ background: row.color }} /> : null}
                    {row.label}
                  </span>
                </th>
                <td className="py-1.5 text-right font-semibold whitespace-nowrap">{metres(row.cableM)}</td>
                {byCircuit ? <td className="w-[4.5rem] py-1.5 sm:w-24 text-right whitespace-nowrap text-muted-foreground">{metres(row.conduitM ?? 0)}</td> : null}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="font-bold max-sm:border-t max-sm:border-border max-sm:text-[clamp(1.25rem,6.2vw,1.5rem)] max-sm:leading-none max-sm:font-extrabold">
              <th scope="row" className="py-2 text-left">{byCircuit ? "Total" : "Total de cable"}</th>
              <td className="py-2 text-right whitespace-nowrap">{metres(takeoff.cableM)}</td>
              {byCircuit ? <td className="py-2 pl-3 text-right whitespace-nowrap">{metres(takeoff.conduitM)}</td> : null}
            </tr>
            {byCircuit ? null : (
              <tr className="border-t border-border font-bold">
                <th scope="row" className="py-2 text-left">Tubo</th>
                <td className="py-2 text-right whitespace-nowrap">{metres(takeoff.conduitM)}</td>
              </tr>
            )}
          </tfoot>
        </table>
        <button type="button" aria-expanded={open} aria-controls="medicion-circuitos" onClick={() => setOpen((value) => !value)}
          className="mr-6 inline-flex min-h-11 items-center font-semibold text-primary-text underline underline-offset-4 sm:hidden">
          {open ? "Ver solo el total" : `Ver los ${takeoff.rows.length} ${byCircuit ? "circuitos" : "apartados"}`}
        </button>
        <Link href={href} className="mt-1 inline-flex min-h-11 items-center font-semibold text-primary-text underline underline-offset-4">
          Abrir este plano y cambiarlo
        </Link>
      </figcaption>
    </figure>
  );
}
