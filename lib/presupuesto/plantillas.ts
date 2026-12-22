// Plantillas de presupuesto y copias de uno ya hecho.
//
// Una plantilla es un presupuesto de la misma lista con nombre de plantilla
// (`template`) y sin cliente, obra ni firma: así se guarda, se sube a la
// cuenta y va en la copia como los demás. Sus partidas están escritas una a
// una, también las que salieron de un plano: la plantilla no depende de él.

import { canonicalPriceId, baseArticle } from "./catalogo";
import { DRAFT, MAX_TEMPLATE_NAME, newBudgetId, withTotal, type SavedBudget } from "./guardados";
import { buildBudget, deliverableBudget, type ExtraLine } from "./presupuesto";

/** Las plantillas de la lista, por nombre. */
export function templatesIn(list: ReadonlyArray<SavedBudget>): SavedBudget[] {
  return list.filter((item) => item.template !== null).sort((a, b) => (a.template ?? "").localeCompare(b.template ?? "", "es", { sensitivity: "base", numeric: true }));
}

const sameName = (a: string, b: string) => a.trim().localeCompare(b.trim(), "es", { sensitivity: "base" }) === 0;

/** La plantilla que ya tiene ese nombre (sin mirar mayúsculas ni acentos). */
export function templateNamed(list: ReadonlyArray<SavedBudget>, name: string): SavedBudget | undefined {
  return list.find((item) => item.template !== null && sameName(item.template, name));
}

/** Datos que son de un cliente y una obra concretos, en blanco. Si puede desistir depende de quién contrata. */
const NO_CLIENT = { client: "", clientIdNumber: "", clientAddress: "", clientPhone: "", clientEmail: "", site: "", reference: "", withdrawalDays: null };

/**
 * Hace una plantilla con las partidas, los precios, el IVA, la validez, las
 * condiciones y los costes de un presupuesto. `replaces` es la plantilla que
 * sustituye, si ya había una con ese nombre.
 */
export function templateFrom(budget: SavedBudget, name: string, today: string, now: string, replaces?: SavedBudget): SavedBudget {
  const { lines } = deliverableBudget(buildBudget(budget.extract, budget.settings));
  const mark = Date.parse(now).toString(36);
  const costs: Record<string, number> = {};
  const extras = lines.map((line, index): ExtraLine => {
    const extra: ExtraLine = { id: `extra-${mark}-${index}`, description: line.description, unit: line.unit, quantity: line.quantity, price: line.price };
    if (line.chapter !== "other") extra.chapter = line.chapter;
    // Las del plano siguen unidas a su artículo de la lista básica: así se les puede poner el precio del día
    const canonical = canonicalPriceId(line.id);
    const catalogId = line.catalogId ?? (baseArticle(canonical) ? canonical : undefined);
    if (catalogId) extra.catalogId = catalogId;
    if (line.code) extra.code = line.code;
    const cost = budget.settings.costs.lines[line.id];
    if (cost !== undefined) costs[extra.id] = cost;
    return extra;
  });
  return withTotal({
    ...DRAFT,
    id: replaces?.id ?? newBudgetId(),
    projectId: null,
    installationId: null,
    date: today,
    settings: { ...structuredClone(budget.settings), ...NO_CLIENT, prices: {}, materials: {}, quantities: {}, quantitiesFor: "", extras, costs: { ...budget.settings.costs, lines: costs } },
    extract: null,
    total: 0,
    template: name.trim().slice(0, MAX_TEMPLATE_NAME),
    updatedAt: now,
  });
}

/** Presupuesto nuevo con lo de una plantilla. Si la plantilla no lleva condiciones, valen las guardadas. */
export function budgetFromTemplate(template: SavedBudget, conditions: string, today: string, now: string): SavedBudget {
  const settings = structuredClone(template.settings);
  if (settings.conditions.trim() === "") settings.conditions = conditions;
  return { ...template, ...DRAFT, id: newBudgetId(), projectId: null, installationId: null, date: today, settings, updatedAt: now };
}

/** Copia de un presupuesto, en borrador, sin firma ni referencia y con la fecha de hoy. */
export function duplicateBudget(budget: SavedBudget, today: string, now: string): SavedBudget {
  return { ...structuredClone(budget), ...DRAFT, id: newBudgetId(), date: today, settings: { ...structuredClone(budget.settings), reference: "" }, updatedAt: now };
}

/** Quita de una copia el cliente y la obra, para usarla con otro. */
export function withoutClient(budget: SavedBudget, now: string): SavedBudget {
  return { ...budget, projectId: null, installationId: null, settings: { ...budget.settings, ...NO_CLIENT }, updatedAt: now };
}
