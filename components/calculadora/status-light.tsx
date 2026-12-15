import type { ComplianceStatus } from "@/lib/calc/tipos";
import { cn } from "@/lib/utils";
import { statusMeta } from "./status";

interface StatusLightProps {
  /** `null` = todavía sin resultado: punto hueco y "Sin datos". */
  status: ComplianceStatus | null;
  size?: "sm" | "md";
  className?: string;
}

/**
 * Chip de estado para listas y tablas: un punto y el texto del estado sobre el
 * fondo suave de su color. En la pantalla del resultado se usa el sello
 * (status-stamp.tsx). El estado se entiende también sin distinguir colores,
 * porque siempre lleva el texto.
 */
export function StatusLight({ status, size = "md", className }: StatusLightProps) {
  const meta = status ? statusMeta[status] : null;
  if (status === "informativo") return null;

  return (
    <span
      className={cn(
        "inline-flex items-center rounded-tag font-mono font-bold whitespace-nowrap uppercase transition-colors duration-200",
        size === "md" ? "gap-2 px-2.5 py-1.5 text-[0.8125rem] tracking-[0.08em]" : "gap-1.5 px-2 py-1 text-xs tracking-[0.06em]",
        meta ? cn(meta.softClass, meta.textClass) : "bg-muted text-muted-foreground",
        className,
      )}
    >
      <span
        aria-hidden
        className={cn(
          "shrink-0 rounded-full",
          size === "md" ? "size-2.5" : "size-2",
          meta ? meta.barClass : "border-[1.5px] border-current",
        )}
      />
      {meta ? meta.label : "Sin datos"}
    </span>
  );
}
