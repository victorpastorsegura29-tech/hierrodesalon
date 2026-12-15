import type { HTMLAttributes } from "react";
import { cn } from "@/lib/utils";

/** Tarjeta con borde fino, radio de 10 px y sin sombra en reposo. */
export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("rounded-card border border-border bg-card text-foreground", className)}
      {...props}
    />
  );
}
