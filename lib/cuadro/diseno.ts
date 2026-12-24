// Lo que se guarda de un cuadro en el dispositivo: de dónde salen los
// circuitos, lo añadido a mano, los cables y el estado de cada aparato.
//
// Cada origen (vivienda, plano o local) tiene su propio banco de trabajo: sus
// cables, sus aparatos añadidos y sus palancas. Al pasar de uno a otro, el que
// se deja queda aparcado tal cual y vuelve entero al regresar.

import { z } from "zod";
import type { WireColor } from "./aparatos";
import type { ExtraItem, PanelSetup } from "./modelo";
import { setupFromDwelling, setupFromPlan, setupFromPremises, type DwellingInput, type Overrides, type PlanSnapshot, type PremisesInput } from "./origen";
import type { DeviceStates, Wire } from "./red";

/** Clave de la versión anterior, con un solo cuadro. Se lee una vez para traerlo y no se borra. */
export const CUADRO_STORAGE_KEY = "instalacalc.cuadro.v1";

export type SourceKind = "dwelling" | "plan" | "premises";

/**
 * Tamaños máximos de un cuadro (criterio de la herramienta, no de la norma):
 * lo que se dibuja y se simula con soltura en un móvil. La pantalla no deja
 * pasar de aquí y lo guardado tampoco, para que lo que se guarda se pueda
 * volver a leer siempre.
 */
export const LIMITS = {
  rooms: 60,
  premisesCircuits: 40,
  planCircuits: 80,
  extras: 60,
  wires: 600,
  /** Diferenciales generales como mucho. */
  rcds: 20,
  /** Puntos previstos de cada tipo. */
  points: 999,
  areaM2: 100_000,
  roomSize: 10_000,
  /** Último número de los ids de lo añadido (X1... X99999). */
  seq: 99_999,
} as const;

/** Banco de trabajo de un origen: lo añadido a mano, los cables y el estado de los aparatos. */
export interface Bench {
  extras: ExtraItem[];
  /** Último número usado en los ids de lo añadido (X1, X2...). */
  seq: number;
  wires: Wire[];
  states: DeviceStates;
}

export interface CuadroDesign extends Bench {
  version: 2;
  source: SourceKind;
  dwelling: DwellingInput;
  premises: PremisesInput;
  /** Plano traído de /planos; `null` si no se ha traído ninguno. */
  plan: PlanSnapshot | null;
  planMainBreakerA: number | null;
  planRcdRatingA: number | null;
  overrides: Record<SourceKind, Overrides>;
  /** Bancos de los orígenes que no están a la vista (el del origen elegido va arriba, en el propio diseño). */
  parked: Partial<Record<SourceKind, Bench>>;
  /** Color del próximo cable: el del papel de la borna o uno fijo. */
  color: "auto" | WireColor;
  /** Módulos de carril de cada PIA de 1P+N: los hay estrechos (1) y de dos módulos. Solo cambia la cuenta de la caja. */
  breakerModules: 1 | 2;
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

/** ¿Están solo los cables de partida, sin que nadie haya puesto ni quitado ninguno? */
export function isStarterWiring(wires: readonly Wire[]): boolean {
  const starter = starterWires();
  return wires.length === starter.length && starter.every((cable) => wires.some((wire) => wire.a === cable.a && wire.b === cable.b && wire.color === cable.color));
}

/** Banco recién estrenado: solo los cables de partida. */
export function starterBench(): Bench {
  return { extras: [], seq: 0, wires: starterWires(), states: {} };
}

const benchOf = (design: Bench): Bench => ({ extras: design.extras, seq: design.seq, wires: design.wires, states: design.states });

/** Vivienda de ejemplo: 85 m² con las estancias de un piso de tres dormitorios. */
export function defaultDesign(): CuadroDesign {
  return {
    version: 2,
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
    ...starterBench(),
    parked: {},
    color: "auto",
    breakerModules: 1,
  };
}

/** Lo que decide los circuitos de un cuadro. Cablear no lo cambia. */
export type SetupSource = Pick<CuadroDesign, "source" | "dwelling" | "premises" | "plan" | "planMainBreakerA" | "planRcdRatingA" | "overrides">;

/** Circuitos y cabecera según de dónde salen. */
export function setupOf(design: SetupSource): PanelSetup {
  if (design.source === "plan" && design.plan) return setupFromPlan(design.plan, design.overrides.plan, design.planMainBreakerA, design.planRcdRatingA);
  if (design.source === "premises") return setupFromPremises(design.premises, design.overrides.premises);
  return setupFromDwelling(design.dwelling, design.overrides.dwelling);
}

/**
 * Cambia de origen sin perder nada: el banco del que se deja queda aparcado y
 * el del que se elige vuelve como estaba (o empieza con los cables de partida).
 */
export function switchSource(design: CuadroDesign, to: SourceKind): CuadroDesign {
  if (design.source === to) return design;
  const parked = { ...design.parked, [design.source]: benchOf(design) };
  const back = parked[to] ?? starterBench();
  delete parked[to];
  return { ...design, source: to, parked, ...back };
}

/** Deja el plano medido en un cuadro que aún no tenía ninguno y pasa a «Plano». */
function firstPlan(design: CuadroDesign, plan: PlanSnapshot): CuadroDesign {
  const moved = switchSource(design, "plan");
  return { ...moved, plan, planMainBreakerA: null, planRcdRatingA: null, overrides: { ...moved.overrides, plan: {} } };
}

/**
 * Trae un plano medido al cuadro y pasa a «Plano». Si el cuadro ya tenía otro
 * plano, es una medición nueva del mismo trabajo: se quedan los cables y los
 * cambios a mano que sigan teniendo sitio.
 */
export function withPlan(design: CuadroDesign, plan: PlanSnapshot): CuadroDesign {
  const snapshot = clampPlan(plan);
  if (!design.plan) return firstPlan(design, snapshot);
  const moved = switchSource(design, "plan");
  return { ...moved, plan: snapshot, planMainBreakerA: null, planRcdRatingA: null };
}

// ---------------------------------------------------------------------------
// Límites: lo que entra en un cuadro
// ---------------------------------------------------------------------------

const clampNumber = (value: number, min: number, max: number, fallback: number) => (Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback);
const clampCount = (value: number | null) => (value === null ? null : Math.round(clampNumber(value, 0, LIMITS.points, 0)));
const cut = (text: string, max: number) => (text.length > max ? text.slice(0, max) : text);

/** Recorta un plano a lo que cabe en un cuadro. */
export function clampPlan(plan: PlanSnapshot): PlanSnapshot {
  return {
    ...plan,
    unitName: cut(plan.unitName, 200),
    areaM2: clampNumber(plan.areaM2, 0, LIMITS.areaM2, 0),
    rcdCount: Math.round(clampNumber(plan.rcdCount, 1, LIMITS.rcds, 1)),
    circuits: plan.circuits.slice(0, LIMITS.planCircuits).map((circuit) => ({ ...circuit, code: cut(circuit.code, 40), name: cut(circuit.name, 200) })),
  };
}

function clampOverrides(overrides: Overrides): Overrides {
  let changed = false;
  const out: Overrides = {};
  for (const [id, value] of Object.entries(overrides)) {
    if (value.rcd !== undefined && (value.rcd > LIMITS.rcds || value.rcd < 1 || !Number.isInteger(value.rcd))) {
      out[id] = { ...value, rcd: Math.round(clampNumber(value.rcd, 1, LIMITS.rcds, 1)) };
      changed = true;
    } else out[id] = value;
  }
  return changed ? out : overrides;
}

export interface ClampResult {
  design: CuadroDesign;
  /** Lo que se ha dejado fuera, en frases para la persona. Vacío si todo cabía. */
  notes: string[];
}

/**
 * Deja el diseño dentro de los límites. Devuelve el mismo objeto si ya cabía,
 * para no dar trabajo de más a quien lo compara.
 */
export function clampDesign(design: CuadroDesign): ClampResult {
  const notes: string[] = [];
  let next = design;
  const { dwelling, premises } = design;

  const rooms = dwelling.rooms.length > LIMITS.rooms ? dwelling.rooms.slice(0, LIMITS.rooms) : dwelling.rooms;
  if (rooms !== dwelling.rooms) notes.push(`Un cuadro admite ${LIMITS.rooms} estancias como mucho.`);
  const sizedRooms = rooms.some((room) => !(room.size >= 0 && room.size <= LIMITS.roomSize)) ? rooms.map((room) => ({ ...room, size: clampNumber(room.size, 0, LIMITS.roomSize, 0) })) : rooms;
  const areaM2 = clampNumber(dwelling.areaM2, 0, LIMITS.areaM2, 0);
  const lightPoints = clampCount(dwelling.lightPoints);
  const generalSockets = clampCount(dwelling.generalSockets);
  const wetSockets = clampCount(dwelling.wetSockets);
  if ([lightPoints, generalSockets, wetSockets].some((value, index) => value !== [dwelling.lightPoints, dwelling.generalSockets, dwelling.wetSockets][index] && value === LIMITS.points)) {
    notes.push(`Como mucho ${LIMITS.points} puntos de cada tipo.`);
  }
  if (sizedRooms !== dwelling.rooms || areaM2 !== dwelling.areaM2 || lightPoints !== dwelling.lightPoints || generalSockets !== dwelling.generalSockets || wetSockets !== dwelling.wetSockets) {
    next = { ...next, dwelling: { ...dwelling, rooms: sizedRooms, areaM2, lightPoints, generalSockets, wetSockets } };
  }

  if (premises.circuits.length > LIMITS.premisesCircuits) {
    next = { ...next, premises: { ...premises, circuits: premises.circuits.slice(0, LIMITS.premisesCircuits) } };
    notes.push(`Un cuadro admite ${LIMITS.premisesCircuits} circuitos como mucho. Para más, reparte en subcuadros: cada uno en su cuadro.`);
  }
  if (premises.circuits.some((circuit) => circuit.use.length > 120)) {
    next = { ...next, premises: { ...next.premises, circuits: next.premises.circuits.map((circuit) => ({ ...circuit, use: cut(circuit.use, 120) })) } };
  }

  if (design.plan && (design.plan.circuits.length > LIMITS.planCircuits || design.plan.rcdCount > LIMITS.rcds)) {
    next = { ...next, plan: clampPlan(design.plan) };
    notes.push(`Del plano se han traído los ${LIMITS.planCircuits} primeros circuitos, que es lo que admite un cuadro. Reparte el resto en otro.`);
  }

  const overrides = { dwelling: clampOverrides(design.overrides.dwelling), plan: clampOverrides(design.overrides.plan), premises: clampOverrides(design.overrides.premises) };
  if (overrides.dwelling !== design.overrides.dwelling || overrides.plan !== design.overrides.plan || overrides.premises !== design.overrides.premises) {
    next = { ...next, overrides };
    notes.push(`Un cuadro admite ${LIMITS.rcds} diferenciales como mucho.`);
  }

  if (design.extras.length > LIMITS.extras) {
    next = { ...next, extras: design.extras.slice(0, LIMITS.extras) };
    notes.push(`Se pueden añadir ${LIMITS.extras} aparatos como mucho.`);
  }
  if (design.wires.length > LIMITS.wires) {
    next = { ...next, wires: design.wires.slice(0, LIMITS.wires) };
    notes.push(`Un cuadro admite ${LIMITS.wires} cables como mucho.`);
  }
  return { design: next, notes };
}

// ---------------------------------------------------------------------------
// Lectura de lo guardado (con cuidado: puede venir de una versión anterior)
// ---------------------------------------------------------------------------

const count = z.number().int().min(0).max(LIMITS.points);
const rating = z.number().positive().max(1000);
const color = z.enum(["L", "L2", "N", "PE"]);
const override = z.object({ breakerA: rating.optional(), sectionMm2: rating.optional(), rcd: z.number().int().min(1).max(LIMITS.rcds).optional() });
const overrides = z.record(z.string(), override);

const benchShape = {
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
    .max(LIMITS.extras),
  seq: z.number().int().min(0).max(LIMITS.seq),
  wires: z.array(z.object({ a: z.string().max(60), b: z.string().max(60), color })).max(LIMITS.wires),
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
};
const bench = z.object(benchShape);

const designSchema = z.object({
  version: z.literal(2),
  source: z.enum(["dwelling", "plan", "premises"]),
  dwelling: z.object({
    areaM2: z.number().min(0).max(LIMITS.areaM2),
    rooms: z.array(z.object({ kind: z.enum(["hall", "living", "bedroom", "bathroom", "corridor", "kitchen", "terrace", "garage"]), size: z.number().min(0).max(LIMITS.roomSize) })).max(LIMITS.rooms),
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
    circuits: z.array(z.object({ id: z.string().regex(/^[A-Za-z0-9-]{1,24}$/), use: z.string().max(120), breakerA: rating, sectionMm2: rating })).max(LIMITS.premisesCircuits),
  }),
  plan: z
    .object({
      createdAt: z.string().max(60),
      unitName: z.string().max(200),
      dwelling: z.boolean(),
      areaM2: z.number().min(0),
      gradeName: z.string().max(60).nullable(),
      high: z.boolean(),
      mainBreakerA: rating,
      rcdCount: z.number().int().min(1).max(LIMITS.rcds),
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
        .max(LIMITS.planCircuits),
    })
    .nullable(),
  planMainBreakerA: rating.nullable(),
  planRcdRatingA: rating.nullable(),
  overrides: z.object({ dwelling: overrides, plan: overrides, premises: overrides }),
  ...benchShape,
  parked: z.object({ dwelling: bench.optional(), plan: bench.optional(), premises: bench.optional() }),
  color: z.union([z.literal("auto"), color]),
  breakerModules: z.union([z.literal(1), z.literal(2)]),
});

/** El diseño se puede guardar y volver a leer tal cual. */
export function isSavable(design: CuadroDesign): boolean {
  return designSchema.safeParse(design).success;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** Recorta una lista guardada que se pasó del máximo (la versión anterior dejaba añadir de más). */
function trimList(holder: unknown, key: string, max: number): boolean {
  if (!isRecord(holder)) return false;
  const list = holder[key];
  if (!Array.isArray(list) || list.length <= max) return false;
  holder[key] = list.slice(0, max);
  return true;
}

export interface ReadDesign {
  design: CuadroDesign;
  /** Venía con más circuitos, estancias, aparatos o cables de los que caben y se ha recortado. */
  trimmed: boolean;
}

/**
 * Lee un diseño guardado, de esta versión o de la anterior. Lo que venía
 * pasado de tamaño se recorta en vez de tirarlo todo; lo que no se entiende,
 * `null`.
 */
export function readDesign(value: unknown): ReadDesign | null {
  if (!isRecord(value)) return null;
  let raw: Record<string, unknown>;
  try {
    raw = structuredClone(value);
  } catch {
    return null;
  }
  // La versión 1 tenía un solo banco para los tres orígenes y no contaba módulos
  if (raw.version === 1) {
    raw.version = 2;
    raw.parked = {};
    raw.breakerModules = 1;
  }
  let trimmed = false;
  trimmed = trimList(raw.dwelling, "rooms", LIMITS.rooms) || trimmed;
  trimmed = trimList(raw.premises, "circuits", LIMITS.premisesCircuits) || trimmed;
  trimmed = trimList(raw.plan, "circuits", LIMITS.planCircuits) || trimmed;
  for (const holder of [raw, ...(isRecord(raw.parked) ? Object.values(raw.parked) : [])]) {
    trimmed = trimList(holder, "extras", LIMITS.extras) || trimmed;
    trimmed = trimList(holder, "wires", LIMITS.wires) || trimmed;
  }
  const parsed = designSchema.safeParse(raw);
  if (!parsed.success) return null;
  const design = parsed.data as CuadroDesign;
  // Un pulsador nunca se queda apretado al volver
  for (const item of [design, ...Object.values(design.parked)]) for (const state of Object.values(item?.states ?? {})) delete state.pressed;
  return { design, trimmed };
}

/** Lee el texto de un diseño guardado. `null` si no hay nada o no se entiende. */
export function parseDesign(raw: string | null): CuadroDesign | null {
  if (!raw) return null;
  try {
    return readDesign(JSON.parse(raw))?.design ?? null;
  } catch {
    return null;
  }
}

/** Copia para guardar: con los pulsadores sueltos. */
export function calmDesign(design: CuadroDesign): CuadroDesign {
  const calm = (states: DeviceStates): DeviceStates => {
    if (!Object.values(states).some((state) => state.pressed !== undefined)) return states;
    return Object.fromEntries(
      Object.entries(states).map(([id, state]) => {
        const rest = { ...state };
        delete rest.pressed;
        return [id, rest];
      }),
    );
  };
  const states = calm(design.states);
  return states === design.states ? design : { ...design, states };
}
