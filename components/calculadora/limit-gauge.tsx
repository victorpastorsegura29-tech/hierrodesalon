import type { ComplianceStatus } from "@/lib/calc/tipos";
import { formatCompact, formatNumber } from "@/lib/formato";
import { cn } from "@/lib/utils";
import { statusMeta } from "./status";

interface LimitGaugeProps {
  value: number;
  limit: number;
  unit: string;
  decimals: number;
  status: ComplianceStatus;
  className?: string;
}

const TICKS = 31;

/**
 * Escala tipo regla que compara el resultado con el límite normativo.
 * La barra crece con `transform: scaleX`, así el cambio es fluido.
 */
export function LimitGauge({ value, limit, unit, decimals, status, className }: LimitGaugeProps) {
  // La escala llega un 50 % más allá del límite, o hasta el valor si lo
  // supera, con un tope de 3 veces el límite: a partir de ahí la barra se
  // queda llena y la marca del límite sigue siendo legible.
  const max = Math.min(Math.max(limit * 1.5, value * 1.08), limit * 3);
  const ratio = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0;
  const limitRatio = max > 0 ? limit / max : 0;

  return (
    <div
      role="img"
      aria-label={`${formatNumber(value, decimals)} ${unit} frente a un límite de ${formatCompact(limit)} ${unit}`}
      className={cn("select-none", className)}
    >
      <div className="relative h-3 overflow-hidden rounded-full bg-muted">
        <div
          className={cn(
            "absolute inset-0 origin-left rounded-full transition-[transform,background-color] duration-300 ease-out",
            statusMeta[status].barClass,
          )}
          style={{ transform: `scaleX(${ratio})` }}
        />
      </div>

      {/* Marcas de la regla y posición del límite */}
      <div className="relative mt-1 h-7">
        <div className="absolute inset-x-0 top-0 flex justify-between">
          {Array.from({ length: TICKS }, (_, index) => (
            <span
              key={index}
              className={cn("w-px bg-foreground/30", index % 5 === 0 ? "h-2" : "h-1")}
            />
          ))}
        </div>
        <div className="absolute top-[-1.125rem] bottom-0" style={{ left: `${limitRatio * 100}%` }}>
          <span className="absolute top-0 left-0 h-[1.625rem] w-0.5 -translate-x-1/2 rounded-full bg-foreground" />
          <span
            className={cn(
              "label-instrument absolute bottom-0 whitespace-nowrap text-foreground",
              // Cerca del borde derecho la etiqueta se alinea hacia dentro para no cortarse.
              limitRatio > 0.8 ? "right-0" : "left-0 -translate-x-1/2",
            )}
          >
            Límite {formatCompact(limit)} {unit}
          </span>
        </div>
        <span className="label-instrument absolute bottom-0 left-0 text-muted-foreground">0</span>
      </div>
    </div>
  );
}
