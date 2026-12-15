import Link from "next/link";
import { Check } from "lucide-react";
import { SecurePayment } from "@/components/confianza/secure-payment";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Reveal } from "@/components/ui/reveal";
import { plans } from "@/config/planes";
import { features } from "@/config/sitio";
import { formatPrice } from "@/lib/formato";
import { cn } from "@/lib/utils";

const conditions = ["Precios con IVA incluido", "Sin permanencia", "Cancela cuando quieras desde tu cuenta"];

/** Comparativa de planes. Los datos salen de /config/planes.ts. */
export function PricingCards({ className }: { className?: string }) {
  return (
    <div className={className}>
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {plans.map((plan, index) => (
          <Reveal as="li" key={plan.id} delay={Math.min(index, 4) * 60} className="grid">
            {/* El plan recomendado va en una tarjeta de tinta con una etiqueta flúor; los demás, con borde fino */}
            <div
              data-theme={plan.highlighted ? "dark" : undefined}
              className={cn(
                "relative flex flex-col rounded-card border p-5",
                plan.highlighted ? "border-display bg-display text-on-display" : "border-border bg-card",
              )}
            >
              <div className="flex items-start justify-between gap-3">
                <h3 className="text-lg leading-tight font-bold text-foreground">{plan.name}</h3>
                {plan.highlighted ? (
                  <Badge variant="accent" className="font-mono text-[0.6875rem] font-bold tracking-[0.08em] uppercase">
                    Recomendado
                  </Badge>
                ) : null}
              </div>
              <p className="mt-3 flex items-baseline gap-1.5">
                <span className="font-mono text-[2rem] leading-none font-bold tracking-[-0.03em] text-foreground">
                  {formatPrice(plan.price)}
                </span>
                <span className="text-sm text-muted-foreground">{plan.period}</span>
              </p>
              <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{plan.summary}</p>

              <ul className="mt-4 mb-6 grid gap-2.5 border-t border-border pt-4">
                {plan.features.map((feature) => (
                  <li key={feature} className="flex items-start gap-2 text-sm leading-snug text-foreground">
                    <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-foreground" strokeWidth={2.5} />
                    {feature}
                  </li>
                ))}
              </ul>

              <div className="mt-auto">
                {!plan.paid ? (
                  <Link href="/#calculadoras" className={buttonVariants({ variant: "primary", block: true })}>
                    Empezar gratis
                  </Link>
                ) : features.payments ? (
                  // El enlace al pago con Stripe se conectará en la fase 6. El flúor ya
                  // lo lleva la etiqueta: el botón del plan recomendado va en papel.
                  <Link href="/precios" className={buttonVariants({ variant: plan.highlighted ? "primary" : "outline", block: true })}>
                    Elegir {plan.name}
                  </Link>
                ) : (
                  <span
                    aria-disabled
                    className={cn(buttonVariants({ variant: "outline", block: true }), "cursor-default text-muted-foreground")}
                  >
                    Próximamente
                  </span>
                )}
              </div>
            </div>
          </Reveal>
        ))}
      </ul>

      <Reveal className="mt-6 grid gap-4 lg:grid-cols-[1fr_auto] lg:items-center">
        <ul className="flex flex-wrap gap-x-5 gap-y-2">
          {conditions.map((condition) => (
            <li key={condition} className="flex items-center gap-1.5 text-sm font-medium text-foreground">
              <Check aria-hidden className="size-4 text-foreground" strokeWidth={2.5} />
              {condition}
            </li>
          ))}
        </ul>
        {features.payments ? (
          <SecurePayment />
        ) : (
          <p className="max-w-md text-sm leading-snug text-muted-foreground">
            Los planes de pago se activarán próximamente. El pago será con Stripe: no guardaremos los datos de tu
            tarjeta.
          </p>
        )}
      </Reveal>
    </div>
  );
}
