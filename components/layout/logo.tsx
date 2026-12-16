import type { CSSProperties } from "react";
import { siteConfig } from "@/config/sitio";
import { cn } from "@/lib/utils";

// Medidas del símbolo sobre una rejilla de 64: la línea que llega, la
// cuchilla abierta 40° y el punto donde cierra. Es el contacto abierto de
// cualquier esquema eléctrico.
const GRID = 64;
const LINE_Y = 40;
const HINGE_X = 21;
const CONTACT_X = 47;
const STROKE = 9;
const DOT_RADIUS = 7;

/**
 * Símbolo de la marca. Los colores salen de las variables --logo-* de
 * app/globals.css: caja de tinta con punto flúor en claro y caja flúor con
 * trazo de tinta sobre oscuro (también en el pie, que siempre es oscuro).
 *
 * La cuchilla se dibuja tumbada y se abre con CSS (.logo-blade), para poder
 * cerrarla: al pasar el ratón por un enlace con la clase `logo-trigger` o
 * poniendo `data-closed` en el símbolo (o con `closed`).
 */
export function LogoMark({ className, closed }: { className?: string; closed?: boolean }) {
  return (
    <svg
      viewBox={`0 0 ${GRID} ${GRID}`}
      aria-hidden
      data-closed={closed ? "" : undefined}
      className={cn("logo-mark size-9 shrink-0", className)}
      style={{ "--logo-hinge-x": `${HINGE_X}px`, "--logo-hinge-y": `${LINE_Y}px` } as CSSProperties}
    >
      <rect width={GRID} height={GRID} rx={14} fill="var(--logo-box)" />
      <g fill="none" stroke="var(--logo-line)" strokeWidth={STROKE} strokeLinecap="round">
        {/* La línea llega hasta los dos bordes de la caja */}
        <path d={`M-8 ${LINE_Y}H${HINGE_X}`} />
        <path d={`M${CONTACT_X} ${LINE_Y}H${GRID + 8}`} />
        <path className="logo-blade" d={`M${HINGE_X} ${LINE_Y}H${CONTACT_X}`} />
      </g>
      <circle
        className="logo-ring"
        cx={CONTACT_X}
        cy={LINE_Y}
        r={DOT_RADIUS}
        fill="none"
        stroke="var(--logo-dot)"
        strokeWidth={2}
      />
      <circle className="logo-dot" cx={CONTACT_X} cy={LINE_Y} r={DOT_RADIUS} fill="var(--logo-dot)" />
    </svg>
  );
}

/**
 * Logo completo: símbolo + nombre. El nombre sale de la configuración y va en
 * un solo color, así un cambio de nombre no obliga a redibujar nada.
 */
export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-[0.6875rem]", className)}>
      <LogoMark />
      <span className="text-display text-[1.4375rem] leading-none font-extrabold text-foreground">{siteConfig.name}</span>
    </span>
  );
}
