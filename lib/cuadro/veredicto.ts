// El veredicto del cuadro en una palabra, para el sello de la pantalla y para
// el PDF. Sale de la comprobación: aquí solo se cuenta.
//
// El simulador comprueba el cableado, el reparto en diferenciales y los
// calibres; no toda la instalación. Por eso el sello bueno dice «sin fallos»
// y no «cumple».

import type { Check } from "./comprobar";

export type Verdict =
  /** No hay ni un cable. */
  | "sin-cablear"
  /** Lo puesto está bien, pero falta cablear. */
  | "faltan-cables"
  | "con-fallos"
  | "con-avisos"
  | "sin-fallos";

export interface Tally {
  verdict: Verdict;
  /** Fallos de verdad: algo está mal puesto o no cumple. */
  failures: number;
  /** Comprobaciones a las que solo les falta un cable por poner. */
  pending: number;
  warnings: number;
  fine: number;
}

export const VERDICT_LABELS: Record<Verdict, string> = {
  "sin-cablear": "Sin cablear",
  "faltan-cables": "Faltan cables",
  "con-fallos": "Con fallos",
  "con-avisos": "Con avisos",
  "sin-fallos": "Sin fallos",
};

export function tallyChecks(checks: readonly Check[], wireCount: number): Tally {
  let failures = 0;
  let pending = 0;
  let warnings = 0;
  let fine = 0;
  for (const check of checks) {
    if (check.pending) pending++;
    else if (check.level === "err") failures++;
    else if (check.level === "warn") warnings++;
    else fine++;
  }
  const verdict: Verdict = wireCount === 0 ? "sin-cablear" : failures > 0 ? "con-fallos" : pending > 0 ? "faltan-cables" : warnings > 0 ? "con-avisos" : "sin-fallos";
  return { verdict, failures, pending, warnings, fine };
}
