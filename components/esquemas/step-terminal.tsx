import { cn } from "@/lib/utils";

/**
 * Borna numerada de un paso: los pasos de una herramienta van unidos por un
 * tramo de cable (`.feeder-across`) y el paso abierto es la borna con tensión.
 * Solo es dibujo: el nombre del paso y su `aria-current` van en el botón.
 */
export function StepTerminal({ number, current, className }: { number: number; current: boolean; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "relative inline-flex size-6 shrink-0 items-center justify-center rounded-full border-2 border-foreground text-xs leading-none font-bold transition-colors duration-150",
        current ? "bg-accent text-accent-foreground" : "bg-background text-foreground",
        className,
      )}
    >
      {number}
    </span>
  );
}
