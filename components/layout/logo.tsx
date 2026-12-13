import { siteConfig } from "@/config/sitio";
import { cn } from "@/lib/utils";

/** Símbolo: rayo ámbar dentro de un cuadrado azul redondeado. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={cn("size-8 shrink-0", className)}>
      <rect width="32" height="32" rx="8" fill="#1D4ED8" />
      <path d="M18.6 4.5 8.5 17.6h6.1l-1.5 9.9 10.4-13.6h-6.3l1.4-9.4Z" fill="#F59E0B" />
    </svg>
  );
}

/** Logo completo: símbolo + nombre. */
export function Logo({ className }: { className?: string }) {
  // El nombre se parte en dos pesos ("Instala" + "Calc") si acaba en "Calc".
  const name = siteConfig.name;
  const split = name.endsWith("Calc") ? [name.slice(0, -4), "Calc"] : [name, ""];
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <LogoMark />
      <span className="text-[1.0625rem] font-semibold tracking-tight text-foreground">
        {split[0]}
        <span className="font-extrabold text-primary-text">{split[1]}</span>
      </span>
    </span>
  );
}
