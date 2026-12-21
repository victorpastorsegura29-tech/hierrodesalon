// Lo que se guarda del cuadro en el dispositivo: de dónde salen los circuitos,
// lo añadido a mano, los cables y el estado de cada aparato.

import { z } from "zod";
import type { WireColor } from "./aparatos";
import type { ExtraItem, PanelSetup } from "./modelo";
import { setupFromDwelling, setupFromPlan, setupFromPremises, type DwellingInput, type Overrides, type PlanSnapshot, type PremisesInput } from "./origen";
import type { DeviceStates, Wire } from "./red";

export const CUADRO_STORAGE_KEY = "instalacalc.cuadro.v1";

export type SourceKind = "dwelling" | "plan" | "premises";

export interface CuadroDesign {
  version: 1;
  source: SourceKind;
  dwelling: DwellingInput;
  premises: PremisesInput;
  /** Plano traído de /planos; `null` si no se ha traído ninguno. */
  plan: PlanSnapshot | null;
  planMainBreakerA: number | null;
  planRcdRatingA: number | null;
  overrides: Record<SourceKind, Overrides>;
  extras: ExtraItem[];
  /** Último número usado en los ids de lo añadido (X1, X2...). */
  seq: number;
  wires: Wire[];
  states: DeviceStates;
  /** Color del próximo cable: el del papel de la borna o uno fijo. */
  color: "auto" | WireColor;
}

/** Cables de partida: la llegada al IGA y a la borna de tierra, y el IGA al primer diferencial. */
export function starterWires(): Wire[] {
  return [
    { a: "S.L", b: "IGA.Lt", color: "L" },
    { a: "S.N", b: "IGA.Nt", color: "N" },
    { a: "IGA.Lb", b: "ID1.Lt", color: "L" },
    { a: "IGA.Nb", b: "ID1.Nt", color: "N" },
    { a: "S.PE", b: "TB.0", color: "PE" },
  ];
}

/** Vivienda de ejemplo: 85 m² con las estancias de un piso de tres dormitorios. */
export function defaultDesign(): CuadroDesign {
  return {
    version: 1,
    source: "dwelling",
    dwelling: {
      areaM2: 85,
      rooms: [
        { kind: "hall", size: 4 },
        { kind: "living", size: 22 },
        { kind: "kitchen", size: 10 },
        { kind: "bedroom", size: 14 },
        { kind: "bedroom", size: 10 },
        { kind: "bathroom", size: 5 },
        { kind: "corridor", size: 6 },
        { kind: "terrace", size: 6 },
      ],
      lightPoints: null,
      generalSockets: null,
      wetSockets: null,
      heating: false,
      airConditioning: false,
      dryer: false,
      automation: false,
      ev: false,
      splitC4: false,
      mainBreakerA: null,
      rcdRatingA: null,
    },
    premises: {
      mainBreakerA: 40,
      rcdRatingA: null,
      circuits: [
        { id: "L1", use: "Alumbrado", breakerA: 10, sectionMm2: 1.5 },
        { id: "L2", use: "Alumbrado de emergencia", breakerA: 10, sectionMm2: 1.5 },
        { id: "L3", use: "Tomas de corriente", breakerA: 16, sectionMm2: 2.5 },
        { id: "L4", use: "Climatización", breakerA: 25, sectionMm2: 6 },
      ],
    },
    plan: null,
    planMainBreakerA: null,
    planRcdRatingA: null,
    overrides: { dwelling: {}, plan: {}, premises: {} },
    extras: [],
    seq: 0,
    wires: starterWires(),
    states: {},
    color: "auto",
  };
}

/** Circuitos y cabecera según de dónde salen. */
export function setupOf(design: CuadroDesign): PanelSetup {
  if (design.source === "plan" && design.plan) return setupFromPlan(design.plan, design.overrides.plan, design.planMainBreakerA, design.planRcdRatingA);
  if (design.source === "premises") return setupFromPremises(design.premises, design.overrides.premises);
  return setupFromDwelling(design.dwelling, design.overrides.dwelling);
}

// ---------------------------------------------------------------------------
// Lectura de lo guardado (con cuidado: puede venir de una versión anterior)
// ---------------------------------------------------------------------------

const count = z.number().int().min(0).max(999);
const rating = z.number().positive().max(1000);
const color = z.enum(["L", "L2", "N", "PE"]);
const override = z.object({ breakerA: rating.optional(), sectionMm2: rating.optional(), rcd: z.number().int().min(1).max(20).optional() });
const overrides = z.record(z.string(), override);

const designSchema = z.object({
  version: z.literal(1),
  source: z.enum(["dwelling", "plan", "premises"]),
  dwelling: z.object({
    areaM2: z.number().min(0).max(100000),
    rooms: z.array(z.object({ kind: z.enum(["hall", "living", "bedroom", "bathroom", "corridor", "kitchen", "terrace", "garage"]), size: z.number().min(0).max(10000) })).max(60),
    lightPoints: count.nullable(),
    generalSockets: count.nullable(),
    wetSockets: count.nullable(),
    heating: z.boolean(),
    airConditioning: z.boolean(),
    dryer: z.boolean(),
    automation: z.boolean(),
    ev: z.boolean(),
    splitC4: z.boolean(),
    mainBreakerA: rating.nullable(),
    rcdRatingA: rating.nullable(),
  }),
  premises: z.object({
    mainBreakerA: rating,
    rcdRatingA: rating.nullable(),
    circuits: z.array(z.object({ id: z.string().regex(/^[A-Za-z0-9-]{1,24}$/), use: z.string().max(120), breakerA: rating, sectionMm2: rating })).max(40),
  }),
  plan: z
    .object({
      createdAt: z.string(),
      unitName: z.string().max(200),
      dwelling: z.boolean(),
      areaM2: z.number().min(0),
      gradeName: z.string().nullable(),
      high: z.boolean(),
      mainBreakerA: rating,
      rcdCount: z.number().int().min(1).max(20),
      circuits: z
        .array(
          z.object({
            code: z.string().max(40),
            name: z.string().max(200),
            baseCode: z.enum(["C1", "C2", "C3", "C4", "C5", "C8", "C9", "C10", "C11"]),
            lighting: z.boolean(),
            breakerA: rating,
            sectionMm2: rating,
            conduitMm: z.number().min(0),
          }),
        )
        .max(80),
    })
    .nullable(),
  planMainBreakerA: rating.nullable(),
  planRcdRatingA: rating.nullable(),
  overrides: z.object({ dwelling: overrides, plan: overrides, premises: overrides }),
  extras: z
    .array(
      z.object({
        id: z.string().regex(/^X\d{1,5}$/),
        kind: z.enum(["id", "pia", "tele", "mint", "rele", "cont", "push", "lamp"]),
        ratingA: rating.optional(),
        seconds: z.number().positive().max(3600).optional(),
        kit: z.string().max(20).optional(),
        host: z.string().max(40).optional(),
      }),
    )
    .max(60),
  seq: z.number().int().min(0),
  wires: z.array(z.object({ a: z.string().max(60), b: z.string().max(60), color })).max(600),
  states: z.record(
    z.string(),
    z.object({
      on: z.boolean().optional(),
      trip: z.enum(["LN", "LPE", "NPE", "DES", "TEST"]).optional(),
      coil: z.boolean().optional(),
      run: z.boolean().optional(),
      until: z.number().optional(),
      pressed: z.boolean().optional(),
    }),
  ),
  color: z.union([z.literal("auto"), color]),
});

export function parseDesign(raw: string | null): CuadroDesign | null {
  if (!raw) return null;
  try {
    const parsed = designSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) return null;
    const design = parsed.data as CuadroDesign;
    // Un pulsador nunca se queda apretado al volver
    for (const state of Object.values(design.states)) delete state.pressed;
    return design;
  } catch {
    return null;
  }
}
