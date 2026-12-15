import type { HTMLAttributes } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

export const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-tag border px-2 py-1 text-xs font-medium leading-none whitespace-nowrap",
  {
    variants: {
      variant: {
        neutral: "border-border bg-muted text-muted-foreground",
        // Informativa: neutra, con borde. El color se guarda para el estado.
        primary: "border-input bg-card text-foreground",
        // Flúor: siempre con su borde de tinta.
        accent: "border-accent-foreground bg-accent text-accent-foreground",
        ok: "border-transparent bg-ok-soft text-ok-text",
        warn: "border-transparent bg-warn-soft text-warn-text",
        bad: "border-transparent bg-bad-soft text-bad-text",
      },
    },
    defaultVariants: { variant: "neutral" },
  },
);

export function Badge({
  className,
  variant,
  ...props
}: HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
