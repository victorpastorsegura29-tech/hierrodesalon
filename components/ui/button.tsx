import type { ButtonHTMLAttributes } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

// Botón base (convención de shadcn/ui). Todos miden al menos 48 px de alto
// para poder pulsarse con guantes, y al pulsarlos se encogen un poco. En móvil,
// si el texto no cabe, pasa a dos renglones en vez de cortarse.
const buttonStyles = cva(
  "inline-flex min-h-12 select-none items-center justify-center gap-2 rounded-control border-[1.5px] border-transparent px-5 text-[0.9375rem] font-semibold whitespace-nowrap max-sm:text-center max-sm:leading-tight max-sm:whitespace-normal transition-[background-color,border-color,color,translate,scale,box-shadow] duration-[120ms] active:scale-[0.975] active:duration-[90ms] disabled:pointer-events-none disabled:opacity-55 aria-disabled:pointer-events-none aria-disabled:opacity-55 [&_svg]:size-[1.125rem] [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        /** Tinta: acción principal. */
        primary: "bg-primary text-primary-foreground hover:bg-primary-hover",
        /**
         * Flúor: el pulsador de la acción de valor (descargar el informe,
         * pagar). Tiene canto y baja al apretarlo. Uno por pantalla.
         */
        accent:
          "-translate-y-px border-accent-foreground bg-accent text-accent-foreground shadow-[0_3px_0_var(--accent-base)] hover:bg-accent-hover active:translate-y-0.5 active:scale-100 active:shadow-[0_0_0_var(--accent-base)]",
        outline: "border-foreground bg-card text-foreground hover:bg-muted",
        ghost: "text-foreground hover:bg-muted",
      },
      size: {
        default: "",
        lg: "min-h-14 px-6 text-base",
        compact: "px-4 text-sm",
      },
      block: {
        true: "w-full",
        false: "",
      },
    },
    defaultVariants: { variant: "primary", size: "default", block: false },
  },
);

/**
 * Clases del botón ya resueltas: el borde de la variante (por ejemplo, el de
 * tinta de «outline») sustituye al transparente de la base. Sin pasar por cn,
 * las dos clases de borde quedaban a la vez y ganaba la transparente, así que
 * un enlace con aspecto de botón «outline» salía sin borde.
 */
export function buttonVariants(props?: Parameters<typeof buttonStyles>[0]): string {
  return cn(buttonStyles(props));
}

export interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonStyles> {
  /** Muestra el estado de carga y bloquea el botón. */
  loading?: boolean;
}

export function Button({ className, variant, size, block, loading, disabled, children, ...props }: ButtonProps) {
  return (
    <button
      type="button"
      className={cn(buttonVariants({ variant, size, block }), "relative overflow-hidden", className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {children}
      {loading ? (
        <span aria-hidden className="absolute inset-x-0 bottom-0 h-1 overflow-hidden bg-black/10">
          <span className="progress-slide block h-full w-1/2 bg-current opacity-60" />
        </span>
      ) : null}
    </button>
  );
}
