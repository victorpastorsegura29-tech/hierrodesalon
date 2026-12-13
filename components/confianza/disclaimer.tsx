import { DISCLAIMER } from "@/config/sitio";
import { cn } from "@/lib/utils";

/** Aviso de responsabilidad corto, al pie de cada resultado. */
export function Disclaimer({ className }: { className?: string }) {
  return <p className={cn("text-xs leading-relaxed text-muted-foreground", className)}>{DISCLAIMER}</p>;
}
