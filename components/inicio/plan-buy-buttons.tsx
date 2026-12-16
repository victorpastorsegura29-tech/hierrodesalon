"use client";

import { useState } from "react";
import Link from "next/link";
import { UserRound } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import type { Plan } from "@/config/planes";
import type { PurchaseRequest } from "@/lib/pagos/catalogo";
import { hasStoredSession } from "@/lib/cuentas/sesion-local";
import { cn } from "@/lib/utils";

/** Botones de compra de una tarjeta de precios: mensual/anual o cada pack. */
export function PlanBuyButtons({ plan }: { plan: Plan }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [needsAccount, setNeedsAccount] = useState(false);

  async function buy(key: string, request: PurchaseRequest) {
    // Como invitado no se puede comprar: el plan va unido a una cuenta.
    if (!hasStoredSession()) {
      setError(null);
      setNeedsAccount(true);
      return;
    }
    setNeedsAccount(false);
    setBusy(key);
    setError(null);
    const { startCheckout } = await import("@/lib/pagos/cliente");
    const result = await startCheckout(request);
    if (!result.ok) {
      setError(result.message);
      setBusy(null);
    }
  }

  const options: { key: string; label: string; request: PurchaseRequest }[] = plan.packOptions
    ? plan.packOptions.map((option) => ({
        key: `pack-${option.documents}`,
        label: `Comprar ${option.documents} ${option.documents === 1 ? "documento" : "documentos"}`,
        request: { kind: "pack", documents: option.documents },
      }))
    : plan.id === "pro" || plan.id === "proPlanos"
      ? [
          { key: "month", label: "Pagar al mes", request: { kind: "subscription", plan: plan.id, interval: "month" } },
          { key: "year", label: "Pagar al año", request: { kind: "subscription", plan: plan.id, interval: "year" } },
        ]
      : [];

  return (
    <div className="grid gap-2">
      {options.map((option, index) => (
        <button
          key={option.key}
          type="button"
          onClick={() => buy(option.key, option.request)}
          disabled={busy !== null}
          aria-busy={busy === option.key || undefined}
          className={cn(buttonVariants({ variant: index === 0 && plan.highlighted ? "primary" : "outline", block: true }))}
        >
          {busy === option.key ? "Abriendo el pago…" : option.label}
        </button>
      ))}
      {needsAccount ? (
        <div role="alert" className="rounded-control border border-border bg-muted p-3 text-sm leading-snug text-foreground">
          <p className="flex gap-2">
            <UserRound aria-hidden className="mt-0.5 size-4 shrink-0" />
            <span>
              Estás como invitado. Para comprar tienes que registrarte: así el plan queda guardado en tu cuenta. Crear la
              cuenta es gratis.
            </span>
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <Link
              href="/cuenta?vista=registro&siguiente=precios"
              className={cn(buttonVariants({ variant: "primary", block: true, size: "compact" }))}
            >
              Crear cuenta
            </Link>
            <Link href="/cuenta?siguiente=precios" className={cn(buttonVariants({ variant: "outline", block: true, size: "compact" }))}>
              Entrar
            </Link>
          </div>
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm leading-snug text-bad-text">
          {error}
        </p>
      ) : null}
    </div>
  );
}
