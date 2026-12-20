import Link from "next/link";
import dynamic from "next/dynamic";
import { useState } from "react";
import { ArrowUpRight, Box, Building2, House, Layers, LoaderCircle } from "lucide-react";
import { homeImages } from "./home-images";

const Preview3D = dynamic(() => import("./preview-3d"), { ssr: false });

export const previews = [
  { id: "piso", label: "Piso", icon: House, title: "Piso de 3 dormitorios", image: homeImages.dwelling3d },
  { id: "edificio", label: "Edificio", icon: Building2, title: "Edificio de 4 plantas", image: homeImages.building3d },
] as const;

export function HeroShowcase({ selected, onSelect, href }: {
  selected: number;
  onSelect: (index: number) => void;
  href: string;
}) {
  const preview = previews[selected];
  const [separated, setSeparated] = useState(false);
  return (
    <figure className="overflow-hidden rounded-2xl border border-border bg-card shadow-raised">
      <div className="flex items-center justify-between gap-1 px-3 py-2 sm:px-4">
        <span className="label-instrument flex items-center gap-2 text-muted-foreground">
          <Box aria-hidden className="size-4 max-[359px]:hidden" /> Vista 3D
        </span>
        <div role="group" aria-label="Tipo de plano" className="flex gap-1">
          {previews.map(({ id, label, icon: Icon }, index) => (
            <button type="button" key={id} onClick={() => onSelect(index)} aria-pressed={selected === index}
              className="flex min-h-10 items-center gap-1.5 rounded-lg px-2 text-sm font-medium text-muted-foreground hover:text-foreground aria-pressed:bg-primary aria-pressed:text-primary-foreground sm:px-3">
              <Icon aria-hidden className="size-4" />{label}
            </button>
          ))}
        </div>
      </div>
      <div className="group/preview peer/preview relative aspect-[1.42] min-h-64 w-full overflow-hidden bg-[var(--stage)]">
        <Preview3D id={preview.id} title={preview.title} separated={preview.id === "edificio" && separated} />
        <div className="pointer-events-none absolute inset-0 z-10 bg-[#f4f5f0] group-has-[[data-ready=true]]/preview:hidden">
          {/* eslint-disable-next-line @next/next/no-img-element -- Capturas WebP optimizadas para la exportación estática. */}
          <img {...preview.image} alt={"Instalación eléctrica en 3D. " + preview.title} fetchPriority="high"
            className="size-full object-contain" />
          <span role="status" className="absolute bottom-2 left-2 flex items-center gap-2 rounded-control bg-card px-3 py-2 text-xs shadow-card group-has-[[data-unavailable]]/preview:hidden">
            <LoaderCircle aria-hidden className="size-4 motion-safe:animate-spin" /> Preparando 3D…
          </span>
        </div>
      </div>
      {preview.id === "edificio" && (
        <button type="button" onClick={() => setSeparated(value => !value)}
          className="hidden min-h-11 w-full items-center justify-center gap-2 bg-primary text-sm font-semibold text-primary-foreground hover:brightness-110 focus-visible:outline-offset-[-4px] peer-has-[[data-ready=true]]/preview:flex">
          <Layers aria-hidden className="size-4" />
          {separated ? "Juntar plantas" : "Separar plantas"}
        </button>
      )}
      <Link href={href} aria-label={"Abrir ejemplo de " + preview.title.toLowerCase()} className="group block border-t border-border focus-visible:outline-offset-[-4px]">
        <div aria-live="polite" className="flex min-h-14 items-center justify-between gap-2 px-4 text-sm sm:px-5">
          <span className="font-semibold">{preview.title}
            <span className="block text-xs font-normal text-muted-foreground">Arrastra para girar</span>
          </span>
          <span className="flex items-center gap-1 text-muted-foreground group-hover:text-foreground">Abrir<span className="max-sm:hidden">ejemplo</span><ArrowUpRight aria-hidden className="size-4" /></span>
        </div>
      </Link>
    </figure>
  );
}
