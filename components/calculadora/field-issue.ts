import type { ZodSafeParseResult } from "zod";
import { formatCompact } from "@/lib/formato";

/**
 * Lo que falla en el dato `path` («rods.count»), para decirlo bajo su casilla:
 * sale de la misma comprobación que deja la calculadora sin resultado, así que
 * no puede decir otra cosa. De un campo vacío no dice nada.
 */
export function fieldIssue(parsed: ZodSafeParseResult<unknown> | null, path: string): string | undefined {
  const issues = parsed?.error?.issues.filter((issue) => issue.path.join(".") === path) ?? [];
  for (const issue of issues) {
    if (issue.code === "invalid_type" && issue.expected === "int") return "Tiene que ser un número entero.";
    if (issue.code === "too_small") {
      if (Number(issue.minimum) !== 0) return `Como mínimo, ${formatCompact(Number(issue.minimum))}.`;
      return issue.inclusive ? "No puede ser menor que cero." : "Tiene que ser mayor que cero.";
    }
    if (issue.code === "too_big") return `Como máximo, ${formatCompact(Number(issue.maximum))}.`;
  }
  return undefined;
}
