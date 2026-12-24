// El piso del expediente de ejemplo, ya dibujado y medido: el resumen y el
// croquis que salen de /planos para una vivienda inventada. Se guarda hecho, y
// no se mide al abrir la página, para que el ejemplo salga al momento y sin
// cargar el lector de planos. Lo hace y lo comprueba
// tests/documentos/ejemplo-plano.test.ts.

import type { PlanExtract } from "@/lib/planos/extracto";
import type { PlanSketch } from "@/lib/planos/lamina/boceto";
import { dossierFromPlan } from "./desde-plano";
import data from "./ejemplo-plano.json";
import type { Dossier } from "./tipos";

export interface ExamplePlan {
  extract: PlanExtract;
  sketches: PlanSketch[];
}

export const EXAMPLE_PLAN = data as unknown as ExamplePlan;

/** La vivienda de ejemplo como si viniera de un plano: sus circuitos, sus metros y el croquis del trazado. */
export const withExamplePlan = (example: Dossier): Dossier => dossierFromPlan(EXAMPLE_PLAN.extract, example, { sketches: EXAMPLE_PLAN.sketches }).dossier;
