// Resumen de un plano de ejemplo (un piso), para las pruebas que necesitan un presupuesto.

import { analyzeBuilding } from "@/lib/planos/edificio";
import { EXAMPLE_PLANS, exampleDxf } from "@/lib/planos/ejemplos";
import { exportableUnits, extractUnit, type PlanExtract } from "@/lib/planos/extracto";

const flat = analyzeBuilding([{ name: "piso.dxf", source: exampleDxf(EXAMPLE_PLANS[0]) }]);

export const TEST_EXTRACT: PlanExtract = extractUnit(flat, exportableUnits(flat)[0].key, new Date("2026-12-15T10:00:00Z"))!;
