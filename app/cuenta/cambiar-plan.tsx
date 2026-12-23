"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUpRight, Layers } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { formatPrice } from "@/lib/formato";
import type { UpgradeQuote } from "@/lib/pagos/cambio";
import type { UpgradeResult } from "@/lib/pagos/cliente";
import { cn } from "@/lib/utils";

const euros = (cents: number) => formatPrice(cents / 100);
const day = (seconds: number) => new Intl.DateTimeFormat("es-ES", { dateStyle: "long", timeZone: "Europe/Madrid" }).format(new Date(seconds * 1000));

type State = { status: "inicio" } | { status: "calculando" } | UpgradeResult;

/**
 * Pasar de Pro a Pro con planos: enseña lo que se paga hoy (Pro con planos por
 * los días que quedan, menos lo que no se ha usado de Pro) y, si se acepta,
 * hace el cambio. `autoStart`: se llega desde Precios y el importe sale ya.
 */
export function UpgradeCard({ autoStart, onChanged }: { autoStart: boolean; onChanged: () => void }) {
  const [state, setState] = useState<State>({ status: "inicio" });
  const [paying, setPaying] = useState(false);
  const [checking, setChecking] = useState(false);
  const section = useRef<HTMLElement>(null);

  const calculate = useCallback(async () => {
    setState({ status: "calculando" });
    const { quoteUpgrade } = await import("@/lib/pagos/cliente");
    setState(await quoteUpgrade());
  }, []);

  const started = useRef(false);
  useEffect(() => {
    if (!autoStart || started.current) return;
    started.current = true;
    section.current?.scrollIntoView({ block: "start" });
    void calculate();
  }, [autoStart, calculate]);

  async function pay(quote: UpgradeQuote) {
    setPaying(true);
    const { confirmUpgrade } = await import("@/lib/pagos/cliente");
    const result = await confirmUpgrade(quote);
    setState(result);
    setPaying(false);
    if (result.status === "hecho") onChanged();
  }

  return (
    <section ref={section} id="cambiar-plan" aria-labelledby="cambiar-plan-titulo" className="scroll-mt-24 rounded-card border border-border bg-card p-5 sm:p-7">
      <h2 id="cambiar-plan-titulo" className="text-xl font-extrabold tracking-[-0.02em] text-foreground">
        Pasar a Pro con planos
      </h2>
      <p className="mt-2 text-[0.9375rem] leading-relaxed text-muted-foreground">
        Planos DXF y PDF sin límite, con los metros de cable, edificios por plantas y teleco. Como ya tienes Pro, pagas solo la diferencia de los días que te
        quedan.
      </p>
      <div aria-live="polite" aria-busy={state.status === "calculando" || paying || undefined} className="mt-5 grid gap-4">
        {state.status === "inicio" || state.status === "calculando" ? (
          <button type="button" onClick={calculate} disabled={state.status === "calculando"} className={cn(buttonVariants({ variant: "outline" }), "justify-self-start")}>
            <Layers aria-hidden className="size-4" />
            {state.status === "calculando" ? "Calculando…" : "Ver cuánto pagaría hoy"}
          </button>
        ) : null}
        {state.status === "importe" ? <Quote quote={state.quote} changed={state.changed === true} paying={paying} onPay={() => pay(state.quote)} onCancel={() => setState({ status: "inicio" })} /> : null}
        {state.status === "pago-a-medias" ? (
          <>
            <p className="text-[0.9375rem] leading-relaxed text-foreground">
              Falta terminar el pago: el banco pide que lo confirmes o la tarjeta no ha pasado. Hazlo en la página segura de Stripe. Hasta entonces sigues en Pro;
              si no lo terminas en un día, el cambio se anula solo y no se cobra.
            </p>
            <div className="flex flex-wrap gap-3">
              <a href={state.url} target="_blank" rel="noopener noreferrer" className={buttonVariants({ variant: "primary" })}>
                Terminar el pago
                <ArrowUpRight aria-hidden className="size-4" />
              </a>
              <button
                type="button"
                onClick={() => {
                  setChecking(true);
                  onChanged();
                }}
                className={buttonVariants({ variant: "outline" })}
              >
                Ya lo he pagado
              </button>
            </div>
            {checking ? (
              <p className="text-sm leading-relaxed text-muted-foreground">Lo estamos comprobando: tarda unos segundos. Si en un minuto sigues en Pro, es que el pago no se ha completado.</p>
            ) : null}
          </>
        ) : null}
        {state.status === "hecho" ? <p className="text-[0.9375rem] font-medium text-foreground">Cambio hecho. Tu cuenta se actualiza en unos segundos.</p> : null}
        {state.status === "error" ? (
          <>
            <p role="alert" className="rounded-control border border-bad/40 bg-bad-soft px-3 py-2.5 text-sm leading-snug font-medium text-bad-text">
              {state.message}
            </p>
            <button type="button" onClick={calculate} className={cn(buttonVariants({ variant: "outline" }), "justify-self-start")}>
              Volver a calcular
            </button>
          </>
        ) : null}
      </div>
    </section>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={cn("flex items-baseline justify-between gap-4 px-4 py-2.5", strong && "bg-muted")}>
      <dt className={cn("min-w-0 text-[0.9375rem] leading-snug", strong ? "font-bold text-foreground" : "text-muted-foreground")}>{label}</dt>
      <dd className={cn("shrink-0 font-mono text-foreground", strong ? "text-xl font-bold" : "text-[0.9375rem]")}>{value}</dd>
    </div>
  );
}

function Quote({ quote, changed, paying, onPay, onCancel }: { quote: UpgradeQuote; changed: boolean; paying: boolean; onPay: () => void; onCancel: () => void }) {
  const end = day(quote.periodEnd);
  const difference = quote.chargeCents - quote.creditCents;
  const renewal = `${euros(quote.renewalCents)} al ${quote.interval === "year" ? "año" : "mes"}`;
  return (
    <>
      {changed ? <p className="text-[0.9375rem] font-medium text-foreground">El importe ha cambiado mientras lo mirabas. No se ha cobrado nada: este es el de ahora.</p> : null}
      <dl className="divide-y divide-border overflow-hidden rounded-control border border-border">
        <Row label={`Pro con planos hasta el ${end}`} value={euros(quote.chargeCents)} />
        <Row label="Descuento por los días de Pro que no has usado" value={`−${euros(quote.creditCents)}`} />
        {quote.dueCents > 0 && quote.dueCents < difference ? <Row label="Saldo a tu favor" value={`−${euros(difference - quote.dueCents)}`} /> : null}
        <Row label="Pagas hoy, IVA incluido" value={euros(quote.dueCents)} strong />
      </dl>
      <p className="text-[0.9375rem] leading-relaxed text-foreground">
        {quote.dueCents === 0 && difference > 0
          ? `Hoy no se cobra nada: ${euros(difference)} es menos de lo que se puede cobrar con tarjeta, o ya lo cubre tu saldo. Si queda algo, va en tu próximo recibo. `
          : null}
        {quote.ends
          ? `Tienes el plan cancelado: tendrás Pro con planos hasta el ${end} y no se renovará.`
          : `La fecha de renovación no cambia: desde el ${end} pagarás ${renewal}, hasta que canceles.`}
      </p>
      <div className="flex flex-wrap gap-3">
        <button type="button" onClick={onPay} disabled={paying} className={buttonVariants({ variant: "primary" })}>
          {paying ? "Haciendo el cambio…" : quote.dueCents > 0 ? `Pagar ${euros(quote.dueCents)} y cambiar` : "Cambiar de plan"}
        </button>
        <button type="button" onClick={onCancel} disabled={paying} className={buttonVariants({ variant: "outline" })}>
          Ahora no
        </button>
      </div>
      <p className="text-sm leading-relaxed text-muted-foreground">
        Se cobra en la tarjeta de tu suscripción. Al pulsar aceptas las{" "}
        <Link href="/condiciones#cambio-de-plan" className="text-foreground underline underline-offset-4">
          condiciones de compra
        </Link>{" "}
        y pides que el cambio empiece ya. Desistimiento: 14 días si eres particular (se descuentan los días usados); 7 días y sin haberlo usado si compras como
        profesional.
      </p>
    </>
  );
}
