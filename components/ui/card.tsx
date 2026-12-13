import type { HTMLAttributes } from "react";
import { cn } from "@/lib/utils";

/** Tarjeta blanca con borde fino y radio de 12 px. */
export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("rounded-card border border-border bg-card text-foreground shadow-card", className)}
      {...props}
    />
  );
}
