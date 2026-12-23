// Pasos de un cálculo escritos como en el «Ver cálculo paso a paso» de las
// calculadoras, para los ejemplos resueltos de las guías.

import type { CalcStep } from "@/lib/calc/tipos";

export function StepsBlock({ steps }: { steps: CalcStep[] }) {
  return (
    <pre tabIndex={0}>
      {steps
        .map((step) => `${step.title}\n  ${step.formula}\n  ${step.substitution} = ${step.result}`)
        .join("\n\n")}
    </pre>
  );
}
