// Desde el navegador: pide al servidor la página de pago (o el portal) de
// Stripe y lleva allí al usuario. Sin sesión, primero a /cuenta.

import type { PurchaseRequest } from "./catalogo";
import { getSupabase } from "../cuentas/supabase";

export type PaymentResult = { ok: true } | { ok: false; message: string };

const MESSAGES: Record<string, string> = {
  "ya-suscrito": "Ya tienes un plan activo. Para pasarte al otro sin pagar dos, escríbenos a dudas@instalacalc.es.",
  "sin-pagos": "Todavía no tienes pagos hechos con esta cuenta.",
  "sin-configurar": "Los pagos aún no están activados. Vuelve a intentarlo más tarde.",
  sesion: "Tu sesión ha caducado. Vuelve a entrar en tu cuenta.",
};

async function go(path: string, body: unknown): Promise<PaymentResult> {
  const supabase = await getSupabase();
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) {
    window.location.assign(new URL("/cuenta?siguiente=precios", window.location.origin).href);
    return { ok: true };
  }
  try {
    const response = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
    const result = (await response.json()) as { ok: boolean; url?: string; error?: string };
    if (result.ok && result.url) {
      window.location.assign(result.url);
      return { ok: true };
    }
    return { ok: false, message: MESSAGES[result.error ?? ""] ?? "No se ha podido abrir el pago. Inténtalo de nuevo." };
  } catch {
    return { ok: false, message: "Sin conexión. Comprueba la cobertura e inténtalo de nuevo." };
  }
}

export function startCheckout(request: PurchaseRequest): Promise<PaymentResult> {
  return go("/api/pagos/crear", request);
}

export function openBillingPortal(): Promise<PaymentResult> {
  return go("/api/pagos/portal", {});
}
