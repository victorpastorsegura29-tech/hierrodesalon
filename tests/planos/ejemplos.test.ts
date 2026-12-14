// Los planos de ejemplo de la web tienen que leerse sin un solo fallo: se
// comprueban con el mismo comprobador que los planos al azar.

import { describe, expect, it } from "vitest";
import { EXAMPLE_BUILDINGS, exampleBuildingDxf } from "@/lib/planos/ejemplo-edificio";
import { EXAMPLE_PLANS } from "@/lib/planos/ejemplos";
import { analyzeBuilding } from "@/lib/planos/edificio";
import { generateBuilding } from "@/lib/planos/generador-edificio";
import { checkBuilding } from "./comprobar-edificio";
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

  for (const example of EXAMPLE_BUILDINGS) {
    it(example.name, () => {
      const result = checkBuilding({ layout: example.layout, kind: "residential", generated: generateBuilding(example.layout) });
      expect(result.problems).toEqual([]);
      const building = result.building;
      expect(building.single).toBe(false);
      expect(building.floors.map((floor) => floor.name)).toEqual(["Planta baja", "Planta 1ª", "Planta 2ª", "Ático"]);
      const count = (type: string) => building.units.filter((unit) => unit.type === type).length;
      expect([count("dwelling"), count("premises"), count("office"), count("common")]).toEqual([6, 2, 2, 1]);
      // Un local por encima de 50 personas y otro por debajo (ITC-BT-28).
      const shops = building.units.filter((unit) => unit.type === "premises");
      expect(shops.map((unit) => unit.publicConcurrence)).toEqual([true, false]);
      // Lo que se descarga es lo mismo que se lee.
      const again = analyzeBuilding([{ name: example.fileName, source: exampleBuildingDxf(example) }]);
      expect(again.totals.cableM).toBeCloseTo(building.totals.cableM, 6);
    }, 120_000);
  }
});
