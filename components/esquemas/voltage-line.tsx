import type { ComplianceStatus } from "@/lib/calc/tipos";
import { formatCompact, formatNumber } from "@/lib/formato";
import { cn } from "@/lib/utils";

export interface VoltageLineData {
  /** Tensión en el origen, en voltios. */
  voltageV: number;
  /** Caída total, en % de la tensión del origen. */
  dropPercent: number;
  limitPercent: number;
  lengthM: number;
  sectionMm2: number;
  status: ComplianceStatus;
}

// Alturas del dibujo en % del alto: dónde empieza el cable y hasta dónde baja.
const TOP = 20;
const BOTTOM = 92;

/** Grosor del cable en píxeles: crece con el diámetro (raíz de la sección). */
function cableWidth(sectionMm2: number): number {
  return Math.min(13, Math.max(3, 1.9 * Math.sqrt(sectionMm2)));
}

const endColor: Record<ComplianceStatus, string> = {
  cumple: "text-ok-text",
  limite: "text-warn-text",
  "no-cumple": "text-bad-text",
  informativo: "text-foreground",
};

/**
 * La línea dibujada con sus datos: el cable sale del cuadro a la tensión
 * nominal y baja, a escala, hasta la tensión que llega al receptor. La raya
 * discontinua es el límite de la norma. Si el cable termina por debajo, no
 * cumple. La escala vertical solo abarca la caída, para que se vea.
 */
export function VoltageLine({ data, className }: { data: VoltageLineData | null; className?: string }) {
  if (!data) {
    return (
      <div className={cn("flex h-32 items-center justify-center rounded-control bg-muted px-6 text-center text-sm text-muted-foreground", className)}>
        Completa los datos para ver la línea dibujada.
      </div>
    );
  }
  const { voltageV, dropPercent, limitPercent, lengthM, sectionMm2, status } = data;
  const scale = Math.max(limitPercent * 1.35, Math.min(dropPercent, limitPercent * 3));
  const y = (percent: number) => TOP + (BOTTOM - TOP) * Math.min(1, percent / scale);
  const endY = y(dropPercent);
  const limitY = y(limitPercent);
  // Con un decimal, 3,01 % y 3 % pueden dar los mismos voltios: si no son
  // iguales, se escriben con los decimales que hagan falta para distinguirlos.
  const voltsAt = (percent: number, decimals: number) => formatNumber(Math.max(0, voltageV * (1 - percent / 100)), decimals);
  const decimals =
    dropPercent === limitPercent ? 1 : ([1, 2, 3].find((count) => voltsAt(dropPercent, count) !== voltsAt(limitPercent, count)) ?? 3);
  const volts = (percent: number) => `${voltsAt(percent, decimals)} V`;
  // Si cumple, «Receptor» va debajo de la tensión; si no, encima, porque el cable acaba abajo.
  const compliant = dropPercent <= limitPercent;

  return (
    <figure
      role="img"
      aria-label={`Línea de ${formatCompact(lengthM)} metros con cable de ${formatCompact(sectionMm2)} milímetros cuadrados: sale a ${formatCompact(voltageV)} voltios y llega a ${volts(dropPercent).replace(" V", " voltios")}. El límite es ${volts(limitPercent).replace(" V", " voltios")}.`}
      className={cn("grid grid-cols-[auto_minmax(0,1fr)_auto] text-foreground", className)}
    >
      {/* Cuadro de origen */}
      <div aria-hidden className="relative w-[4.25rem]">
        <span className="absolute left-0 text-lg leading-none font-bold" style={{ top: `${TOP}%`, translate: "0 -50%" }}>{formatCompact(voltageV)} V</span>
        <span className="absolute left-0 text-xs text-muted-foreground" style={{ top: `calc(${TOP}% + 0.75rem)` }}>Cuadro</span>
      </div>

      <div aria-hidden className="relative h-32">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible" fill="none">
          <path d={`M0 ${limitY}H100`} stroke="var(--muted-foreground)" strokeWidth={1.5} strokeDasharray="5 5" vectorEffect="non-scaling-stroke" />
          <path
            d={`M0 ${TOP}L100 ${endY}`}
            stroke="var(--primary)"
            strokeWidth={cableWidth(sectionMm2)}
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
            className="transition-[d,stroke-width] duration-300 ease-out"
          />
        </svg>
        <span className="absolute inset-x-0 top-0 text-center text-sm leading-none font-semibold whitespace-nowrap">
          {formatCompact(lengthM)} m, {formatCompact(sectionMm2)} mm²
        </span>
      </div>

      {/* Receptor */}
      <div aria-hidden className={cn("relative", decimals > 1 ? "w-24" : "w-[5.25rem]")}>
        <span className="absolute left-0 size-3.5 rounded-full border-[3px] border-primary bg-card" style={{ top: `${endY}%`, translate: "-50% -50%" }} />
        <span
          className={cn("absolute left-3 text-lg leading-none font-bold whitespace-nowrap", endColor[status])}
          style={{ top: `${endY}%`, translate: compliant ? "0 -85%" : "0 -50%" }}
        >
          {volts(dropPercent)}
        </span>
        <span className="absolute left-3 text-xs text-muted-foreground" style={{ top: compliant ? `calc(${endY}% + 0.35rem)` : `calc(${endY}% - 1.7rem)` }}>Receptor</span>
      </div>

      {/* Leyenda aparte: junto a la raya, el cable la taparía cuando no cumple */}
      <p aria-hidden className="col-span-2 col-start-2 mt-1.5 flex items-center gap-2 text-sm text-muted-foreground">
        <span className="w-6 border-t-[1.5px] border-dashed border-muted-foreground" />
        Límite {formatCompact(limitPercent)} %, {volts(limitPercent)}
      </p>
    </figure>
  );
}
