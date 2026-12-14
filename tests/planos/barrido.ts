// Barrido de planos al azar desde la línea de órdenes:
//   PLANOS_DESDE=1 PLANOS_HASTA=2000 npx vitest run tests/planos/planos-aleatorios.test.ts
// Aquí solo está la función que recorre las semillas y resume los fallos.

import { checkPlan, type CheckOptions, STRICT } from "./comprobar";
import { randomPlanSpec, type RandomPlanOptions } from "./aleatorio";
import { checkVariant, variantForSeed } from "./variantes";

export interface SweepSummary {
  plans: number;
  failed: Array<{ seed: number; problems: string[] }>;
  exactRoutes: number;
  singleRoutes: number;
  worstAreaError: number;
  crashed: Array<{ seed: number; error: string }>;
}

export function sweep(from: number, to: number, forced: RandomPlanOptions = {}, options: CheckOptions = STRICT, variants = false): SweepSummary {
  const summary: SweepSummary = { plans: 0, failed: [], exactRoutes: 0, singleRoutes: 0, worstAreaError: 0, crashed: [] };
  for (let seed = from; seed <= to; seed++) {
    summary.plans++;
    try {
      const spec = randomPlanSpec(seed, forced);
      const result = variants ? checkVariant(spec, variantForSeed(seed, spec)) : checkPlan(spec, options);
      summary.exactRoutes += result.exactRoutes;
      summary.singleRoutes += result.singleRoutes;
      summary.worstAreaError = Math.max(summary.worstAreaError, result.worstAreaError);
      if (result.problems.length > 0) summary.failed.push({ seed, problems: result.problems });
    } catch (error) {
      summary.crashed.push({ seed, error: error instanceof Error ? `${error.message}\n${error.stack}` : String(error) });
    }
  }
  return summary;
}
