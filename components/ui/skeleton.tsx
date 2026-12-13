import type { HTMLAttributes } from "react";
import { cn } from "@/lib/utils";

/** Esqueleto de carga: se usa en lugar de pantallas en blanco (zona privada). */
export function Skeleton({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div aria-hidden className={cn("skeleton", className)} {...props} />;
}
