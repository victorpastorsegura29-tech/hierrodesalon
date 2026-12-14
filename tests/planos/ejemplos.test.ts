// Los planos de ejemplo de la web tienen que leerse sin un solo fallo: se
// comprueban con el mismo comprobador que los planos al azar.

import { describe, expect, it } from "vitest";
import { EXAMPLE_PLANS } from "@/lib/planos/ejemplos";
import { checkPlan } from "./comprobar";

describe("planos de ejemplo de la web", () => {
  for (const example of EXAMPLE_PLANS) {
    it(example.name, () => {
      const result = checkPlan(example.spec);
      expect(result.problems).toEqual([]);
      expect(result.analysis.rooms).toHaveLength(example.spec.rooms.length);
      expect(result.analysis.circuits.length).toBeGreaterThanOrEqual(5);
      expect(result.analysis.points.every((point) => point.kind === "panel" || point.kind === "telecom" || point.circuitId !== null)).toBe(true);
    });
  }
});
