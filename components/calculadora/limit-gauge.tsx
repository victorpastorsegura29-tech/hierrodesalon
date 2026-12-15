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

/** Redondea hacia arriba a un fondo de escala cómodo de leer: 1, 1,5, 2, 2,5, 3, 4, 5, 6, 8 o 10 por una potencia de 10. */
function niceCeil(value: number): number {
  if (!(value > 0) || !Number.isFinite(value)) return 1;
  const power = Math.pow(10, Math.floor(Math.log10(value)));
  const steps = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];
  const step = steps.find((candidate) => candidate * power >= value * (1 - 1e-9)) ?? 10;
  return step * power;
}

/**
 * Barra del resultado que lo compara con el límite de la norma, para la
 * pantalla oscura: el límite va marcado en flúor y la escala lleva marcas
 * como la de un medidor. La barra crece con `transform: scaleX` en 420 ms,
 * 120 ms después de que cambie la cifra.
 */
export function LimitGauge({ value, limit, unit, decimals, status, className }: LimitGaugeProps) {
  // El fondo de escala llega un 50 % más allá del límite, o hasta el valor si
  // lo supera, con un tope de 3 veces el límite (a partir de ahí la barra se
  // queda llena). Se redondea para que la cifra del final se lea bien.
  const max = niceCeil(Math.min(Math.max(limit * 1.5, value * 1.08), limit * 3));
  const ratio = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0;
  const limitRatio = max > 0 ? Math.min(1, limit / max) : 0;
  const limitNearEnd = limitRatio > 0.8;

  return (
    <div
      role="img"
      aria-label={`${formatNumber(value, decimals)} ${unit} frente a un límite de ${formatCompact(limit)} ${unit}`}
      className={cn("select-none", className)}
    >
      <div className="relative h-2.5 rounded-[2px] bg-on-display/13">
        <div
          className={cn(
            "absolute inset-0 origin-left rounded-[2px] transition-[transform,background-color] delay-[120ms,0ms] duration-[420ms,200ms] ease-out",
            statusMeta[status].barClass,
          )}
          style={{ transform: `scaleX(${ratio})` }}
        />
        <span
          aria-hidden
          className="absolute -top-[5px] -bottom-[5px] w-0.5 -translate-x-1/2 bg-accent"
          style={{ left: `${limitRatio * 100}%` }}
        />
      </div>

      <div aria-hidden className="gauge-ticks mt-1" />

      <div
        aria-hidden
        className="relative mt-[7px] flex justify-between font-mono text-[0.65625rem] leading-none tracking-[0.08em] text-on-display-muted uppercase"
      >
        <span>0</span>
        <span
          className={cn(
            "absolute top-0 font-semibold whitespace-nowrap text-accent",
            limitNearEnd ? "right-0" : "-translate-x-1/2",
          )}
          style={limitNearEnd ? undefined : { left: `${limitRatio * 100}%` }}
        >
          Límite {formatCompact(limit)} {unit}
        </span>
        <span className={cn(limitNearEnd && "invisible")}>
          {formatCompact(max)} {unit}
        </span>
      </div>
    </div>
  );
}
