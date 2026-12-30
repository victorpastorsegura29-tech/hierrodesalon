import type { ComplianceStatus } from "@/lib/calc/tipos";
import { cn } from "@/lib/utils";
import { resultMeta } from "./status";

interface StatusStampProps {
  /** `null` = todavía sin resultado. Los resultados informativos no llevan sello. */
  status: ComplianceStatus | null;
  /** Lo que falta por comprobar (`CalcResult.pending`): el sello lo dice en vez de «Cumple» a secas. */
  pending?: string;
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
 * en la condensada y girado −2°, con icono y texto. Se entiende sin
 * distinguir colores, por el icono y por el texto. Va siempre dentro de un
 * panel con data-theme="dark", así que usa los colores de estado del oscuro.
 */
export function StatusStamp({ status, pending, landing = false, className }: StatusStampProps) {
  if (status === "informativo" && !pending) return null;
  const meta = status ? resultMeta({ status, pending }) : null;

  return (
    <span
      className={cn(
        "stamp inline-flex items-center gap-[7px] rounded-tag border-2 py-1.5 pr-2.5 pl-[9px] font-display text-lg leading-none font-extrabold whitespace-nowrap",
        meta ? cn("border-current", meta.textClass) : "border-dashed border-on-display-muted/60 text-on-display-muted",
        landing && status && "stamp-land",
        landing && status === "no-cumple" && "stamp-shake",
        className,
      )}
    >
      {status ? <StampIcon status={pending ? "limite" : status} /> : null}
      {meta && pending ? (
        // En dos líneas en el móvil: en una, el sello no deja sitio a la cifra en pantallas de 320 px
        <span className="max-lg:text-base max-lg:leading-[1.1]">
          {meta.label.split(", ")[0]}, <span className="max-lg:block">{meta.label.split(", ")[1]}</span>
        </span>
      ) : (
        (meta?.label ?? "Sin datos")
      )}
    </span>
  );
}
