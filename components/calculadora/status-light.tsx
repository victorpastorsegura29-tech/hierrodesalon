import type { ComplianceStatus } from "@/lib/calc/tipos";
import { cn } from "@/lib/utils";
import { statusMeta } from "./status";

const lampColors = ["bg-ok", "bg-warn", "bg-bad"] as const;
const lampGlow = [
  "shadow-[0_0_0_3px_color-mix(in_srgb,var(--ok)_22%,transparent)]",
  "shadow-[0_0_0_3px_color-mix(in_srgb,var(--warn)_22%,transparent)]",
  "shadow-[0_0_0_3px_color-mix(in_srgb,var(--bad)_22%,transparent)]",
] as const;

interface StatusLightProps {
  /** `null` = todavía sin resultado: las tres luces apagadas. */
  status: ComplianceStatus | null;
  size?: "sm" | "md";
  className?: string;
}

/**
 * Semáforo de cumplimiento: tres luces (verde, ámbar, roja) y el texto del
 * estado. El estado se entiende también sin distinguir colores, por la
 * posición de la luz encendida y por el texto.
 */
export function StatusLight({ status, size = "md", className }: StatusLightProps) {
  const meta = status ? statusMeta[status] : null;
  const activeLamp = meta?.lamp ?? null;
  if (status === "informativo") return null;

  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full transition-colors duration-300",
        size === "md" ? "gap-2.5 py-1.5 pr-3.5 pl-2.5" : "gap-2 py-1 pr-2.5 pl-2",
        meta ? meta.softClass : "bg-muted",
        className,
      )}
    >
      <span aria-hidden className={cn("flex items-center", size === "md" ? "gap-1.5" : "gap-1")}>
        {lampColors.map((color, index) => (
          <span
            key={color}
            className={cn(
              "rounded-full transition-[opacity,transform,box-shadow] duration-300",
              size === "md" ? "size-3" : "size-2.5",
              color,
              activeLamp === index ? cn("scale-110 opacity-100", lampGlow[index]) : "scale-90 opacity-20",
            )}
          />
        ))}
      </span>
      <span
        className={cn(
          "font-mono font-bold tracking-wide uppercase transition-colors duration-300",
          size === "md" ? "text-sm" : "text-xs",
          meta ? meta.textClass : "text-muted-foreground",
        )}
      >
        {meta ? meta.label : "Sin datos"}
      </span>
    </span>
  );
}
