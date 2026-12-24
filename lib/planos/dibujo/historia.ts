// Deshacer y rehacer. Cada dibujo es inmutable, así que basta con guardar los
// anteriores. Los cambios seguidos de lo mismo (arrastrar una pared, escribir un
// nombre) se juntan en uno: se deshacen de una vez.

import type { PlanDrawing } from "./modelo";

export const MAX_STEPS = 100;

export interface History {
  past: ReadonlyArray<PlanDrawing>;
  present: PlanDrawing;
  future: ReadonlyArray<PlanDrawing>;
  /** Qué se está haciendo; con la misma marca, el paso nuevo sustituye al anterior. */
  mark: string | null;
}

export const startHistory = (present: PlanDrawing): History => ({ past: [], present, future: [], mark: null });

/** Apunta un dibujo nuevo. Con `mark` igual que la del paso anterior, no añade otro paso. */
export function commit(history: History, next: PlanDrawing, mark: string | null = null): History {
  if (next === history.present) return mark === history.mark ? history : { ...history, mark };
  if (mark !== null && mark === history.mark) return { ...history, present: next, future: [] };
  return { past: [...history.past, history.present].slice(-MAX_STEPS), present: next, future: [], mark };
}

/** Acaba lo que se estaba haciendo: lo siguiente será otro paso aunque lleve la misma marca. */
export const settle = (history: History): History => (history.mark === null ? history : { ...history, mark: null });

export function undo(history: History): History {
  const previous = history.past[history.past.length - 1];
  return previous ? { past: history.past.slice(0, -1), present: previous, future: [history.present, ...history.future], mark: null } : history;
}

export function redo(history: History): History {
  const [next, ...future] = history.future;
  return next ? { past: [...history.past, history.present].slice(-MAX_STEPS), present: next, future, mark: null } : history;
}
