import { CreditCard, Lock } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Sello de pago seguro. Va junto a los botones de pago.
 * Los iconos de marcas (Visa, Mastercard, Apple Pay, Google Pay) se añadirán
 * con Stripe en la fase 6, cuando esos métodos estén realmente activos.
 */
export function SecurePayment({ className }: { className?: string }) {
  return (
    <p className={cn("flex items-start gap-2 text-sm leading-snug text-muted-foreground", className)}>
      <Lock aria-hidden className="mt-0.5 size-4 shrink-0 text-ok-text" />
      <span>
        <strong className="font-semibold text-foreground">Pago seguro con Stripe.</strong> No guardamos los datos
        de tu tarjeta.
        <CreditCard aria-hidden className="ml-1.5 inline size-4 align-[-3px]" />
      </span>
    </p>
  );
}
