import type { ButtonHTMLAttributes } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

// Botón base (convención de shadcn/ui). Todos miden al menos 48 px de alto
// para poder pulsarse con guantes, y tienen estado de pulsado.
export const buttonVariants = cva(
  "inline-flex min-h-12 select-none items-center justify-center gap-2 rounded-control px-5 text-[0.9375rem] font-semibold whitespace-nowrap transition-[background-color,border-color,color,transform,box-shadow] duration-150 active:scale-[0.97] disabled:pointer-events-none disabled:opacity-55 aria-disabled:pointer-events-none aria-disabled:opacity-55 [&_svg]:size-[1.125rem] [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        /** Azul técnico: acción principal. */
        primary: "bg-primary text-primary-foreground shadow-card hover:bg-primary-hover",
        /** Ámbar: descarga del informe y botones de pago. */
        accent: "bg-accent text-accent-foreground shadow-card hover:bg-accent-hover",
        outline: "border-[1.5px] border-input bg-card text-foreground hover:bg-muted",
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

export interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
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
