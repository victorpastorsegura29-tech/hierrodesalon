// Cómo se guardan los presupuestos en la cuenta: la lista de este dispositivo
// se pone de acuerdo con la de la cuenta (lib/nube/listas.ts).

import type { ListAdapter } from "@/lib/nube/listas";
import { parseSavedBudget, parseSavedBudgets, SAVED_BUDGETS_KEY, SAVED_BUDGETS_MAX, type SavedBudget } from "./guardados";

export const savedBudgetsAdapter: ListAdapter<SavedBudget> = {
  kind: "presupuesto",
  storageKey: SAVED_BUDGETS_KEY,
  parseList: parseSavedBudgets,
  parseItem: parseSavedBudget,
  id: (budget) => budget.id,
  at: (budget) => budget.updatedAt,
  withAt: (budget, at) => ({ ...budget, updatedAt: at }),
  projectId: (budget) => budget.projectId,
  max: SAVED_BUDGETS_MAX,
};
