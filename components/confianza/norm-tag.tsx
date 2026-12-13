import { BookOpenCheck } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Etiqueta con la norma y el artículo de referencia ("REBT · ITC-BT-19").
 * Va siempre a la vista para que el instalador sepa en qué se basa el cálculo.
 */
export function NormTag({ children, className }: { children: string; className?: string }) {
  return (
    <span
      className={cn(
        "label-instrument inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-1.5 py-1.5 leading-none tracking-[0.05em] text-muted-foreground",
        className,
      )}
    >
      <BookOpenCheck aria-hidden className="size-3.5 text-primary-text" />
      <span className="sr-only">Norma de referencia: </span>
      {children}
    </span>
  );
}
