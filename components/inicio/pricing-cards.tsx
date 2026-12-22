import Link from "next/link";
import { Check, X } from "lucide-react";
import { SecurePayment } from "@/components/confianza/secure-payment";
import { Badge } from "@/components/ui/badge";
import { PlanBuyButtons } from "@/components/inicio/plan-buy-buttons";
import { buttonVariants } from "@/components/ui/button";
import { Reveal } from "@/components/ui/reveal";
import { currentPrice, launchOffer, plans, type Plan } from "@/config/planes";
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
              <PlanPriceBlock plan={plan} />
              <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{plan.summary}</p>

              <ul className="mt-4 mb-6 grid gap-2.5 border-t border-border pt-4">
                {plan.includes.map((item) => (
                  <li key={item} className="flex items-start gap-2 text-sm leading-snug text-foreground">
                    <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-foreground" strokeWidth={2.5} />
                    <span>
                      <span className="sr-only">Incluye: </span>
                      {item}
                    </span>
                  </li>
                ))}
                {plan.excludes.map((item) => (
                  <li key={item} className="flex items-start gap-2 text-sm leading-snug text-muted-foreground">
                    <X aria-hidden className="mt-0.5 size-4 shrink-0" strokeWidth={2.5} />
                    <span className="line-through decoration-1">
                      <span className="sr-only">No incluye: </span>
                      {item}
                    </span>
                  </li>
                ))}
              </ul>

              <div className="mt-auto">
                {!plan.paid ? (
                  <Link href="/calculadoras" className={buttonVariants({ variant: "primary", block: true })}>
                    Empezar gratis
                  </Link>
                ) : features.payments ? (
                  <PlanBuyButtons plan={plan} />
                ) : (
                  // Hasta que se pueda pagar, el botón lleva a la lista de aviso.
                  <Link href="/precios#avisame" className={buttonVariants({ variant: "outline", block: true })}>
                    Avísame cuando salga
                  </Link>
                )}
              </div>
            </div>
          </Reveal>
        ))}
      </ul>

      {launchOffer.active ? (
        <Reveal className="mt-6 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-card border border-border bg-card p-4">
          <Badge variant="accent" className="font-mono text-[0.6875rem] font-bold tracking-[0.08em] uppercase">
            {launchOffer.label}
          </Badge>
          <p className="text-sm leading-snug text-foreground">{launchOffer.description}</p>
        </Reveal>
      ) : null}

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
          <>
            <SecurePayment />
            <p className="max-w-md text-sm leading-snug text-muted-foreground">
              Sin permanencia: cancelas cuando quieras. Para desistir tienes 14 días si eres particular, y 7 sin haberlo usado si compras como profesional:{" "}
              <Link href="/desistir" className="text-foreground underline underline-offset-4">
                se hace aquí
              </Link>
              . Lee las{" "}
              <Link href="/condiciones" className="text-foreground underline underline-offset-4">
                condiciones de compra
              </Link>
              .
            </p>
          </>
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

/** Precio de la tarjeta: con promoción, el de lanzamiento grande y el normal tachado. */
function PlanPriceBlock({ plan }: { plan: Plan }) {
  const price = currentPrice(plan);
  const onOffer = price !== plan.price;
  return (
    <div className="mt-3">
      {onOffer ? (
        <Badge variant="accent" className="mb-2 font-mono text-[0.6875rem] font-bold tracking-[0.08em] uppercase">
          {launchOffer.label}
        </Badge>
      ) : null}
      <p className="flex flex-wrap items-baseline gap-x-1.5 gap-y-1">
        {plan.packOptions ? <span className="text-sm text-muted-foreground">desde</span> : null}
        <span className="font-mono text-[2rem] leading-none font-bold tracking-[-0.03em] text-foreground">
          {formatPrice(price.monthly)}
        </span>
        {onOffer ? (
          <span className="font-mono text-base text-muted-foreground line-through">
            <span className="sr-only">Precio normal: </span>
            {formatPrice(plan.price.monthly)}
          </span>
        ) : null}
        <span className="text-sm text-muted-foreground">{plan.period}</span>
      </p>
      {plan.packOptions ? (
        <ul className="mt-3 grid divide-y divide-border rounded-tag border border-border" aria-label="Opciones de compra">
          {plan.packOptions.map((option) => (
            <li key={option.documents} className="flex items-baseline justify-between gap-3 px-3 py-1.5 text-sm">
              <span className="text-foreground">
                {option.documents} {option.documents === 1 ? "documento" : "documentos"}
              </span>
              <span className="font-mono font-bold text-foreground">{formatPrice(option.price)}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {price.yearly !== undefined ? (
        <p className="mt-1.5 text-sm text-muted-foreground">
          o <span className="font-mono font-semibold text-foreground">{formatPrice(price.yearly)}</span> al año
          {onOffer && plan.price.yearly !== undefined ? (
            <>
              {" "}
              <span className="font-mono line-through">
                <span className="sr-only">en lugar de </span>
                {formatPrice(plan.price.yearly)}
              </span>
            </>
          ) : null}{" "}
          (2 meses gratis)
        </p>
      ) : null}
    </div>
  );
}
