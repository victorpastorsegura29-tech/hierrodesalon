import type { ComplianceStatus } from "@/lib/calc/tipos";
import { cn } from "@/lib/utils";
import { statusMeta } from "./status";

interface StatusStampProps {
  /** `null` = todavía sin resultado. Los resultados informativos no llevan sello. */
  status: ComplianceStatus | null;
  /** El sello acaba de cambiar: cae sobre la pantalla (y tiembla si es NO CUMPLE). */
  landing?: boolean;
  className?: string;
}

/** Icono de cada estado: visto, exclamación o aspa, en el color del texto. */
function StampIcon({ status }: { status: ComplianceStatus }) {
  const paths: Partial<Record<ComplianceStatus, string>> = {
    cumple: "M5 12.5l4.5 4.5L19 7.5",
    limite: "M12 5v9M12 19h.01",
    "no-cumple": "M6 6l12 12M18 6L6 18",
  };
  const d = paths[status];
  if (!d) return null;
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden
      className="size-3.5 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth={3}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={d} />
    </svg>
  );
}

/**
 * Sello de estado de la pantalla del resultado: rectángulo con borde de 2 px,
 * monoespaciada en mayúsculas y girado −2°, con icono y texto. Se entiende sin
 * distinguir colores, por el icono y por el texto. Va siempre dentro de un
 * panel con data-theme="dark", así que usa los colores de estado del oscuro.
 */
export function StatusStamp({ status, landing = false, className }: StatusStampProps) {
  if (status === "informativo") return null;
  const meta = status ? statusMeta[status] : null;

  return (
    <span
      className={cn(
        "stamp inline-flex items-center gap-[7px] rounded-tag border-2 py-2 pr-2.5 pl-[9px] font-mono text-[0.78125rem] leading-none font-bold tracking-[0.14em] whitespace-nowrap uppercase",
        meta ? cn("border-current", meta.textClass) : "border-dashed border-on-display-muted/60 text-on-display-muted",
        landing && status && "stamp-land",
        landing && status === "no-cumple" && "stamp-shake",
        className,
      )}
    >
      {status ? <StampIcon status={status} /> : null}
      {meta ? meta.label : "Sin datos"}
    </span>
  );
}
