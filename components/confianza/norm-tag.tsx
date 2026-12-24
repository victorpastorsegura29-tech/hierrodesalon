import { cn } from "@/lib/utils";

/**
 * Etiqueta con la norma y el artículo de referencia ("REBT · ITC-BT-19").
 * Va siempre a la vista para que el instalador sepa en qué se basa el cálculo.
 */
export function NormTag({ children, className }: { children: string; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-tag border border-input bg-card px-2 py-1 text-sm leading-tight font-semibold text-foreground",
        className,
      )}
    >
      <span className="sr-only">Norma de referencia: </span>
      {children}
    </span>
  );
}
