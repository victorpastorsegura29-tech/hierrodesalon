import { circuitColor } from "@/app/planos/colores";
import { cn } from "@/lib/utils";
import { homeImages } from "./home-images";

/**
 * Circuitos del piso de ejemplo de /planos, con los metros que da la propia
 * web al abrirlo (comprobado en la página el 16-dic-2026). Si cambia el
 * ejemplo o el trazado, hay que volver a sacar la captura y estas cifras.
 */
const exampleCircuits = [
  { code: "C1", meters: "37,9" },
  { code: "C2", meters: "60,6" },
  { code: "C3", meters: "7,9" },
  { code: "C4", meters: "12,4" },
  { code: "C5", meters: "19,3" },
] as const;

/**
 * Captura de la portada: el modelo 3D del piso de ejemplo en una ventana con
 * sus circuitos debajo y, encima, la primera hoja de la memoria técnica que
 * sale de él. Son imágenes reales de la web, no dibujos: así se ve de un
 * vistazo lo que hace sin tener que leer nada.
 *
 * La hoja va en papel también en modo oscuro (es un documento impreso).
 */
export function HeroShowcase({ className }: { className?: string }) {
  return (
    <figure className={cn("relative pb-20 sm:pb-24", className)}>
      <div className="overflow-hidden rounded-card border border-border bg-card shadow-raised">
        <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
          <p className="label-instrument truncate text-foreground">Modelo de la instalación</p>
          <p className="label-instrument shrink-0 text-muted-foreground">Piso de ejemplo</p>
        </div>
        {/* La captura es clara en los dos temas: el fondo de papel la enmarca igual */}
        <div className="bg-[#F4F5F0]">
          {/* eslint-disable-next-line @next/next/no-img-element -- web estática: las imágenes ya van optimizadas en /public */}
          <img
            src={homeImages.dwelling3d.src}
            width={homeImages.dwelling3d.width}
            height={homeImages.dwelling3d.height}
            alt="Modelo 3D de un piso de tres dormitorios con los puntos de luz, los enchufes y el recorrido de cada circuito en colores"
            fetchPriority="high"
            className="block h-auto w-full"
          />
        </div>
        <ul aria-label="Metros por circuito" className="flex flex-wrap gap-1.5 border-t border-border py-3 pr-[36%] pl-4">
          {exampleCircuits.map((circuit) => (
            <li
              key={circuit.code}
              className="inline-flex items-center gap-1.5 rounded-tag border border-input px-2 py-1 text-xs font-semibold text-foreground"
            >
              <span aria-hidden className="size-2 rounded-full" style={{ backgroundColor: circuitColor(circuit.code) }} />
              {circuit.code}
              <span className="font-mono font-normal text-muted-foreground">{circuit.meters} m</span>
            </li>
          ))}
        </ul>
      </div>

      {/* Primera hoja de la memoria que sale de ese plano, encima y algo girada */}
      <div className="absolute right-3 bottom-0 w-[30%] max-w-[12rem] rotate-[2.5deg] sm:right-5 lg:-right-5">
        <div className="overflow-hidden rounded-[4px] border border-black/10 bg-white shadow-raised">
          {/* eslint-disable-next-line @next/next/no-img-element -- web estática: las imágenes ya van optimizadas en /public */}
          <img
            src={homeImages.reportCover.src}
            width={homeImages.reportCover.width}
            height={homeImages.reportCover.height}
            alt="Primera hoja de una memoria técnica de diseño hecha con la web"
            loading="lazy"
            decoding="async"
            className="block h-auto w-full"
          />
        </div>
        {/* Rótulo en tinta en los dos temas, con un canto claro para que no se pierda sobre el fondo oscuro */}
        <span className="label-instrument absolute -top-3 left-2 rounded-tag bg-[#0E1110] px-1.5 py-1 leading-none whitespace-nowrap text-[#F4F5F0] ring-1 ring-white/25">
          Memoria · PDF
        </span>
      </div>

      <figcaption className="sr-only">
        Capturas de la web con el plano de ejemplo: el modelo 3D de la instalación y la memoria técnica en PDF.
      </figcaption>
    </figure>
  );
}
