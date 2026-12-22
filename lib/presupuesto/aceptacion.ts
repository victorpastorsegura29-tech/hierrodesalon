// Estado de un presupuesto (borrador, enviado, aceptado o rechazado) y su
// aceptación firmada por el cliente.
//
// Un presupuesto firmado no se cambia: ni sus partidas, ni sus precios, ni el
// cliente, ni las condiciones. Para corregirlo hay que quitar la firma (y
// volver a pedirla) o hacer una copia. Sí se puede cambiar lo que no vio el
// cliente: a qué proyecto u obra pertenece y los costes del instalador.
//
// Regla para cualquier otra herramienta que escriba presupuestos (historial de
// versiones, importaciones...): si `isSigned(budget)`, no se pisa; se guarda
// como presupuesto nuevo.

import type { Signature } from "@/lib/partes/partes";
import type { BudgetWithdrawal } from "./desistimiento";
import type { BudgetStatus, SavedBudget } from "./guardados";
import { withTotal } from "./guardados";
import { buildBudget, deliverableBudget } from "./presupuesto";

export const STATUS_NAMES: Readonly<Record<BudgetStatus, string>> = {
  borrador: "Borrador",
  enviado: "Enviado",
  aceptado: "Aceptado",
  rechazado: "Rechazado",
};

/** ¿Lo ha firmado el cliente? Entonces su contenido no se cambia. */
export function isSigned(budget: Pick<SavedBudget, "acceptance">): boolean {
  return budget.acceptance !== null;
}

/** Cómo se dice en las listas; vacío en un borrador (los de antes de haber estados también lo son). */
export function statusNote(budget: Pick<SavedBudget, "status" | "acceptance">): string {
  if (budget.acceptance) return "aceptado y firmado";
  return budget.status === "borrador" ? "" : STATUS_NAMES[budget.status].toLowerCase();
}

/** Cambia el estado. Uno firmado sigue aceptado hasta que se le quite la firma. */
export function withStatus(budget: SavedBudget, status: BudgetStatus, now: string): SavedBudget {
  if (budget.acceptance || budget.status === status) return budget;
  return { ...budget, status, statusAt: now };
}

/** Lo que falta para poder pedir la firma del cliente. */
export function missingForAcceptance(budget: SavedBudget): string[] {
  const missing: string[] = [];
  if (!budget.settings.client.trim()) missing.push("el cliente");
  const { lines, total } = deliverableBudget(buildBudget(budget.extract, budget.settings));
  if (lines.length === 0) missing.push("alguna partida");
  else if (total <= 0) missing.push("los precios");
  return missing;
}

/**
 * El presupuesto aceptado y firmado. Las cantidades y los precios que salían
 * del plano o de los precios de partida se dejan escritos: lo firmado no puede
 * cambiar aunque después cambien esos precios. `withdrawal` es lo que leyó y
 * pidió sobre el desistimiento, si le tocaba.
 */
export function signBudget(budget: SavedBudget, signature: Signature, withdrawal: BudgetWithdrawal | null = null): SavedBudget {
  const built = buildBudget(budget.extract, budget.settings);
  const own = new Set(budget.settings.extras.map((extra) => extra.id));
  const settings = { ...budget.settings };
  if (budget.extract) {
    const fromPlan = built.lines.filter((line) => !own.has(line.id));
    settings.prices = { ...settings.prices, ...Object.fromEntries(fromPlan.map((line) => [line.id, line.price])) };
    settings.quantities = Object.fromEntries(fromPlan.map((line) => [line.id, line.quantity]));
    settings.quantitiesFor = budget.extract.createdAt;
  }
  return withTotal({ ...budget, settings, status: "aceptado", statusAt: signature.signedAt, acceptance: { ...signature, total: built.total, withdrawal } });
}

/** Quita la firma para corregirlo: vuelve a ser un borrador. */
export function unsignBudget(budget: SavedBudget, now: string): SavedBudget {
  return budget.acceptance ? { ...budget, status: "borrador", statusAt: now, acceptance: null } : budget;
}

/** Último día en que vale la oferta (AAAA-MM-DD): la fecha del presupuesto más los días de validez. */
export function lastValidDay(budget: Pick<SavedBudget, "date" | "settings">): string {
  const date = new Date(`${budget.date}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + budget.settings.validityDays);
  return Number.isNaN(date.getTime()) ? budget.date : date.toISOString().slice(0, 10);
}
