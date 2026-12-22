"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";

export function CancelledCheckout() {
  const params = useSearchParams();
  if (params.get("pago") !== "cancelado") return null;
  return (
    <aside className="mt-6 max-w-3xl rounded-card border border-border bg-card p-5">
      <p role="status" className="font-semibold">Has salido del proceso de compra.</p>
      <p className="mt-1 text-sm">Si tienes dudas sobre el cobro, revisa tu cuenta antes de volver a intentarlo.</p>
      <div className="mt-3 flex flex-wrap gap-x-6 text-sm font-medium underline underline-offset-4">
        <Link className="inline-flex min-h-11 items-center" href="/cuenta">Revisar mi cuenta</Link>
        <a className="inline-flex min-h-11 items-center" href="#planes">Volver a elegir plan o documentos</a>
      </div>
    </aside>
  );
}
