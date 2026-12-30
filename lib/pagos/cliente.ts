// Desde el navegador: pide al servidor la página de pago (o el portal) de
// Stripe y lleva allí al usuario. Sin sesión, primero a /cuenta.

import { UPGRADE_PATH, type PurchaseRequest } from "./catalogo";
import type { UpgradeQuote } from "./cambio";
import { getSupabase } from "../cuentas/supabase";
import { countUse } from "../medida/cliente";

export type PaymentResult = { ok: true } | { ok: false; message: string };

const MESSAGES: Record<string, string> = {
  "ya-suscrito": "Ya tienes un plan activo: lo ves en Tu cuenta. Si necesitas otro cambio, escríbenos a dudas@instalacalc.es.",
  "ya-cambiado": "Ya tienes Pro con planos. Si aún no sale en tu cuenta, espera unos segundos y actualízala.",
  "cobro-pendiente": "Tienes una renovación pendiente de pago. Págala en «Gestionar mi plan y recibos» y después podrás cambiar de plan.",
  "sin-suscripcion": "No encontramos tu suscripción a Pro. Escríbenos a dudas@instalacalc.es y lo miramos.",
  "sin-pagos": "Todavía no tienes pagos hechos con esta cuenta.",
  "sin-configurar": "Los pagos aún no están activados. Vuelve a intentarlo más tarde.",
  sesion: "Tu sesión ha caducado. Vuelve a entrar en tu cuenta.",
};

/** Llama a una función de pagos con la sesión de quien ha entrado. Null si no hay sesión; lanza si no hay conexión. */
async function post<T>(path: string, body: unknown): Promise<(T & { ok: boolean; error?: string }) | null> {
  const supabase = await getSupabase();
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) return null;
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  return (await response.json()) as T & { ok: boolean; error?: string };
}

async function go(path: string, body: unknown): Promise<PaymentResult> {
  try {
    const result = await post<{ url?: string }>(path, body);
    if (!result) {
      window.location.assign(new URL("/cuenta?siguiente=precios", window.location.origin).href);
      return { ok: true };
    }
    if (result.ok && result.url) {
      if (path === "/api/pagos/crear") countUse("pagar");
      window.location.assign(result.url);
      return { ok: true };
    }
    // Con Pro en marcha, Pro con planos no se compra aparte: se cambia pagando la diferencia
    if (result.error === "cambiar-plan") {
      window.location.assign(new URL(UPGRADE_PATH, window.location.origin).href);
      return { ok: true };
    }
    return { ok: false, message: MESSAGES[result.error ?? ""] ?? "No se ha podido abrir el pago. Inténtalo de nuevo." };
  } catch {
    return { ok: false, message: "Sin conexión. Comprueba la cobertura e inténtalo de nuevo." };
  }
}

export type UpgradeResult =
  /** Lo que costaría. `changed`: al ir a pagar ha salido otro importe, y no se ha cobrado. */
  | { status: "importe"; quote: UpgradeQuote; changed?: boolean }
  /** Falta pagar (o confirmar con el banco) en esa página de Stripe; hasta entonces sigue en Pro. */
  | { status: "pago-a-medias"; url: string }
  | { status: "hecho" }
  | { status: "error"; message: string };

/** `unknown`: qué se dice si se corta la conexión o falla algo sin explicación. */
async function upgrade(body: unknown, unknown: string): Promise<UpgradeResult> {
  try {
    const result = await post<UpgradeResult>("/api/pagos/cambiar", body);
    if (!result) return { status: "error", message: MESSAGES.sesion };
    if (result.ok) return result;
    return { status: "error", message: MESSAGES[result.error ?? ""] ?? unknown };
  } catch {
    return { status: "error", message: unknown };
  }
}

/** Cuánto costaría pasar de Pro a Pro con planos ahora. No cambia ni cobra nada. */
export function quoteUpgrade(): Promise<UpgradeResult> {
  return upgrade({ action: "quote" }, "No se ha podido calcular el importe. No se ha cobrado nada. Comprueba la conexión e inténtalo de nuevo.");
}

/** Cambia de plan y cobra ese importe. */
export function confirmUpgrade(quote: UpgradeQuote): Promise<UpgradeResult> {
  countUse("pagar");
  // Si se corta justo al pagar no se sabe si llegó a cobrarse: no se dice ni que sí ni que no
  return upgrade(
    { action: "confirm", at: quote.at, dueCents: quote.dueCents },
    "No sabemos si el cambio ha llegado a hacerse. Actualiza la página y mira tu plan y tus recibos antes de repetirlo.",
  );
}

export function startCheckout(request: PurchaseRequest): Promise<PaymentResult> {
  return go("/api/pagos/crear", request);
}

export function openBillingPortal(): Promise<PaymentResult> {
  return go("/api/pagos/portal", {});
}
