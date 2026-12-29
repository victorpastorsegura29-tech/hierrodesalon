// E12 · ¿Memoria técnica de diseño o proyecto? (REBT, ITC-BT-04 y ITC-BT-05).
//
// Formulario corto para la obra: tipo de instalación, potencia prevista y lo
// que la haga especial. Por dentro monta un expediente mínimo y usa la misma
// función que /documentos (lib/documentos/requisitos.ts), así que las dos
// herramientas siempre dicen lo mismo.

import { z } from "zod";
import { emptyDossier } from "@/lib/documentos/expediente";
import { documentationFor, type DocumentationResult } from "@/lib/documentos/requisitos";
import type { InstallationKind } from "@/lib/documentos/tipos";

const kinds = [
  "dwelling",
  "detachedDwelling",
  "premises",
  "publicPremises",
  "industry",
  "commonServices",
  "garageNatural",
  "garageForced",
  "outdoorLighting",
  "temporaryWorks",
] as const satisfies ReadonlyArray<InstallationKind>;

export const docRequirementInputSchema = z.object({
  kind: z.enum(kinds),
  work: z.enum(["new", "extension", "modification"]),
  /** Ampliación: ¿la instalación se hizo con proyecto? (`null` = no se sabe). */
  hadProject: z.boolean().nullable(),
  /** Ampliación: potencia prevista en ese proyecto, en kW (`null` = no se sabe). */
  previousProjectKw: z.number().finite().nonnegative().nullable(),
  /** Modificación: ¿es de importancia? (REBT, art. 2.2; `null` = no se sabe). */
  majorModification: z.boolean().nullable(),
  /** Potencia prevista, en kW (`null` = sin saber todavía). En una ampliación, la total. */
  powerKw: z.number().finite().nonnegative().nullable(),
  /** Solo aparcamientos: número de plazas. */
  parkingSpaces: z.number().int().nonnegative().nullable(),
  /** Locales húmedos, polvorientos o con riesgo de corrosión (grupo b). */
  humidOrDusty: z.boolean(),
  /**
   * Bombas de extracción o elevación de agua (grupo b), con su potencia en kW
   * (`null` = sin saber todavía). No es la de la vivienda o el local.
   */
  waterPumps: z.object({ powerKw: z.number().finite().nonnegative().nullable() }).nullish(),
  /** Locales mojados (grupo c). */
  wet: z.boolean(),
  /** Generadores, convertidores o cables calefactores fuera de viviendas (grupo c). */
  generators: z.boolean(),
  /** Potencia de esos generadores, convertidores o cables, en kW (`null` = sin saber todavía). No es la de la vivienda o el local. */
  generatorsKw: z.number().finite().nonnegative().nullable(),
  /** Locales con riesgo de incendio o explosión (grupo l). */
  fireRisk: z.boolean(),
  /** Piscina o fuente (grupo n): `null` si no hay. */
  pool: z.enum(["pool", "fountain"]).nullable(),
  /** Potencia de la piscina o fuente, en kW (`null` = sin saber todavía). */
  poolKw: z.number().finite().nonnegative().nullable(),
  /** Recarga del vehículo eléctrico (grupo z): `null` si no hay. */
  ev: z
    .object({
      powerKw: z.number().finite().nonnegative().nullable(),
      outdoor: z.boolean(),
      mode4: z.boolean(),
      /** Solo aparcamientos: solo se monta la recarga, en uno que ya existe de un edificio de viviendas. */
      existingResidentialGarage: z.boolean(),
    })
    .nullable(),
});

export type DocRequirementInput = z.infer<typeof docRequirementInputSchema>;

export function calculateDocRequirement(input: DocRequirementInput): DocumentationResult {
  const dossier = emptyDossier("2000-01-01");
  dossier.kind = input.kind;
  dossier.work = input.work;
  dossier.existing = { hadProject: input.hadProject, projectKw: input.previousProjectKw, majorModification: input.majorModification };
  dossier.supply.plannedPowerW = input.powerKw === null ? null : input.powerKw * 1000;
  dossier.site.parkingSpaces = input.parkingSpaces;
  dossier.fireRisk = input.fireRisk;
  dossier.specialPremises = [
    ...(input.humidOrDusty ? [{ type: "humid" as const, description: "" }] : []),
    ...(input.wet ? [{ type: "wet" as const, description: "" }] : []),
  ];
  dossier.otherInstallations = [
    ...(input.generators ? [{ type: "generating" as const, description: "", powerKw: input.generatorsKw }] : []),
    ...(input.waterPumps ? [{ type: "waterPumps" as const, description: "", powerKw: input.waterPumps.powerKw }] : []),
  ];
  dossier.pool = { ...dossier.pool, present: input.pool !== null, kind: input.pool ?? "pool", powerKw: input.poolKw };
  dossier.ev = input.ev
    ? { present: true, schemes: [], ...input.ev }
    : dossier.ev;
  return documentationFor(dossier, input.powerKw === null ? 0 : input.powerKw * 1000);
}
