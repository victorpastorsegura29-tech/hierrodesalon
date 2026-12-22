// Presupuestos guardados: cada uno lleva sus datos (cliente, obra, partidas a
// mano, cantidades cambiadas), los precios con los que se hizo y, si salió de
// un plano, el resumen de ese plano. Así un presupuesto ya enviado no cambia
// aunque después se cambien los precios o se mida otro plano.
// Aquí no hay interfaz: tipos, validación y almacén de este dispositivo.

import { z } from "zod";
import { isoAt, NEVER } from "@/lib/nube/fusion";
import { signatureSchema, type Signature } from "@/lib/partes/partes";
import { parsePlanExtract, type PlanExtract } from "@/lib/planos/extracto";
import { EMPTY_TRADER, parseTrader, type BudgetWithdrawal } from "./desistimiento";
import { buildBudget, DEFAULT_BUDGET_SETTINGS, parseBudgetSettings, type BudgetMaterial, type BudgetSettings } from "./presupuesto";

/** En qué punto está un presupuesto con el cliente. */
export const BUDGET_STATUSES = ["borrador", "enviado", "aceptado", "rechazado"] as const;
export type BudgetStatus = (typeof BUDGET_STATUSES)[number];

/** Aceptación firmada por el cliente. Mientras está, el contenido del presupuesto no se cambia (ver aceptacion.ts). */
export interface BudgetAcceptance extends Signature {
  /** Total con IVA que aceptó. */
  total: number;
  /** Lo del desistimiento, si es un particular que podía desistir; null si no le tocaba. */
  withdrawal: BudgetWithdrawal | null;
}

export interface SavedBudget {
  id: string;
  /** Proyecto de la cuenta al que pertenece, si pertenece a alguno. */
  projectId: string | null;
  /** Obra de la agenda (instalación) a la que pertenece, si pertenece a alguna. */
  installationId: string | null;
  /** Fecha del presupuesto, AAAA-MM-DD. */
  date: string;
  /** Cliente, obra, referencia, IVA, validez, cantidades cambiadas, partidas a mano y precios de este presupuesto. */
  settings: BudgetSettings;
  /** Resumen del plano del que sale; null si está hecho a mano. */
  extract: PlanExtract | null;
  /** Total con IVA, para verlo en las listas sin rehacer las cuentas. */
  total: number;
  status: BudgetStatus;
  /** Fecha y hora ISO en que pasó a ese estado; null si nunca se ha cambiado. */
  statusAt: string | null;
  acceptance: BudgetAcceptance | null;
  /** Nombre de la plantilla, si lo es (ver plantillas.ts); null en un presupuesto de verdad. */
  template: string | null;
  /** Fecha ISO del último cambio. La de un presupuesto nuevo sin tocar es «nunca». */
  updatedAt: string;
}

/** Lista de presupuestos guardados en este dispositivo. */
export const SAVED_BUDGETS_KEY = "instalacalc:presupuestos:v1";
/** Presupuesto que estaba abierto la última vez. */
export const OPEN_BUDGET_KEY = "instalacalc:presupuesto:abierto:v1";
/** Fecha del último resumen de plano que ya se convirtió en presupuesto (para no repetirlo). */
export const SEEN_EXTRACT_KEY = "instalacalc:presupuesto:plano-visto:v1";
export const SAVED_BUDGETS_MAX = 100;
/** Lo más largo que puede ser el nombre de una plantilla. */
export const MAX_TEMPLATE_NAME = 80;
/** Partidas añadidas que caben en un presupuesto. */
const MAX_EXTRAS = 500;

/** Si llega mal, se pierde esta parte pero no la firma. */
const withdrawalSchema = z
  .object({
    days: z.union([z.literal(14), z.literal(30)]),
    earlyStart: z.boolean().default(false),
    trader: z.unknown().transform((value) => parseTrader(value) ?? { ...EMPTY_TRADER }),
  })
  .nullable()
  .default(null)
  .catch(null);

const envelopeSchema = z.object({
  id: z.string().regex(/^[A-Za-z0-9_.:-]{1,80}$/),
  projectId: z.string().max(80).nullable().default(null),
  installationId: z.string().max(80).nullable().default(null),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  settings: z.looseObject({}),
  extract: z.looseObject({}).nullable().default(null),
  total: z.number().finite().nonnegative().default(0),
  // Los de antes de haber estados no los llevan; si alguno llega mal, no se pierde el presupuesto por eso
  status: z.enum(BUDGET_STATUSES).default("borrador").catch("borrador"),
  statusAt: z.string().max(40).nullable().default(null).catch(null),
  acceptance: signatureSchema.extend({ total: z.number().finite().nonnegative(), withdrawal: withdrawalSchema }).nullable().default(null).catch(null),
  template: z.string().max(MAX_TEMPLATE_NAME).nullable().default(null).catch(null),
  updatedAt: z.string().max(40),
});

/** Un presupuesto recién hecho: borrador, sin firma y sin ser plantilla. */
export const DRAFT = { status: "borrador", statusAt: null, acceptance: null, template: null } as const satisfies Partial<SavedBudget>;

export function newBudgetId(): string {
  return `presupuesto-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

const cut = (value: string, max: number) => (value.length > max ? value.slice(0, max) : value);

/** Deja los ajustes dentro de unos tamaños razonables (lo que llega de fuera puede venir de cualquier forma). */
function tidySettings(settings: BudgetSettings): BudgetSettings {
  return {
    ...settings,
    client: cut(settings.client, 200),
    clientIdNumber: cut(settings.clientIdNumber, 40),
    clientAddress: cut(settings.clientAddress, 300),
    clientPhone: cut(settings.clientPhone, 60),
    clientEmail: cut(settings.clientEmail, 200),
    site: cut(settings.site, 300),
    reference: cut(settings.reference, 80),
    quantitiesFor: cut(settings.quantitiesFor, 40),
    extras: settings.extras.slice(0, MAX_EXTRAS).map((extra) => ({ ...extra, id: cut(extra.id, 80), description: cut(extra.description, 300) })),
  };
}

/** Lee un presupuesto guardado; null si no vale. */
export function parseSavedBudget(value: unknown): SavedBudget | null {
  const envelope = envelopeSchema.safeParse(value);
  if (!envelope.success) return null;
  const { id, projectId, installationId, date, total, status, statusAt, acceptance, template, updatedAt } = envelope.data;
  let extract: PlanExtract | null = null;
  if (envelope.data.extract !== null) {
    extract = parsePlanExtract(JSON.stringify(envelope.data.extract));
    // Salía de un plano que ya no se sabe leer: abrirlo «a mano» le quitaría casi todas las partidas
    if (!extract) return null;
  }
  const settings = tidySettings(parseBudgetSettings(JSON.stringify(envelope.data.settings)));
  return { id, projectId, installationId, date, settings, extract, total, status: acceptance ? "aceptado" : status, statusAt, acceptance, template: template?.trim() || null, updatedAt };
}

export function parseSavedBudgets(raw: string | null): SavedBudget[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return value
      .map(parseSavedBudget)
      .filter((item): item is SavedBudget => item !== null)
      .slice(0, SAVED_BUDGETS_MAX);
  } catch {
    return [];
  }
}

/**
 * Presupuesto nuevo: con el resumen de un plano o a mano (`extract` null).
 * Empieza con los precios propios y las condiciones guardadas. El que sale de un
 * plano ya tiene contenido, así que cuenta como cambiado ahora; el que se
 * empieza a mano no se guarda hasta que se escribe algo.
 */
export function newBudget(
  extract: PlanExtract | null,
  prices: Readonly<Record<string, number>>,
  today: string,
  now: string,
  projectId: string | null = null,
  materials: Readonly<Record<string, BudgetMaterial>> = {},
  conditions = "",
): SavedBudget {
  // El material elegido para las partidas del plano solo tiene sentido con plano
  const settings: BudgetSettings = { ...structuredClone(DEFAULT_BUDGET_SETTINGS), prices: { ...prices }, materials: extract ? structuredClone({ ...materials }) : {}, quantitiesFor: extract?.createdAt ?? "", conditions };
  const budget: SavedBudget = { id: newBudgetId(), projectId, installationId: null, date: today, settings, extract, total: 0, ...DRAFT, updatedAt: extract ? now : NEVER };
  return withTotal(budget);
}

/** El mismo presupuesto con el total al día. */
export function withTotal(budget: SavedBudget): SavedBudget {
  const total = buildBudget(budget.extract, budget.settings).total;
  return total === budget.total ? budget : { ...budget, total };
}

/** ¿Se ha tocado alguna vez? (Uno nuevo hecho a mano y sin tocar no se guarda ni se sube.) */
export function isTouched(budget: Pick<SavedBudget, "updatedAt">): boolean {
  return isoAt(budget.updatedAt) > NEVER;
}

/**
 * Guarda o sustituye un presupuesto, el más reciente primero. Si no caben
 * todos, sale el más antiguo que no sea plantilla ni esté firmado.
 */
export function upsertBudget(list: ReadonlyArray<SavedBudget>, budget: SavedBudget): SavedBudget[] {
  const next = [budget, ...list.filter((item) => item.id !== budget.id)];
  while (next.length > SAVED_BUDGETS_MAX) {
    let at = next.findLastIndex((item) => item.id !== budget.id && item.template === null && item.acceptance === null);
    if (at < 0) at = next.length - 1;
    next.splice(at, 1);
  }
  return next;
}

/** Los presupuestos de verdad, sin las plantillas. */
export function onlyBudgets(list: ReadonlyArray<SavedBudget>): SavedBudget[] {
  return list.filter((item) => item.template === null);
}

/** Cómo se llama en las listas: cliente, obra o el nombre del plano. */
export function budgetTitle(budget: Pick<SavedBudget, "settings" | "extract">): string {
  const { client, site, reference } = budget.settings;
  return client.trim() || site.trim() || reference.trim() || budget.extract?.unitName || "Sin nombre";
}

/**
 * Presupuesto que había antes de que existiera la lista (un solo juego de
 * ajustes con el último plano): se convierte en el primero de la lista para no
 * perder lo que estuviera hecho. Devuelve null si no había nada que conservar.
 */
export function budgetFromLegacy(rawSettings: string | null, extract: PlanExtract | null, today: string, now: string): SavedBudget | null {
  if (!rawSettings) return null;
  const settings = parseBudgetSettings(rawSettings);
  const written = settings.client !== "" || settings.site !== "" || settings.reference !== "" || settings.extras.length > 0;
  const forThisPlan = extract !== null && settings.quantitiesFor === extract.createdAt && Object.keys(settings.quantities).length > 0;
  if (!extract && !written) return null;
  // Las cantidades cambiadas eran de otro plano: no valen para este
  const kept: BudgetSettings = forThisPlan || !extract ? settings : { ...settings, quantities: {}, quantitiesFor: extract.createdAt };
  if (!extract) {
    kept.quantities = {};
    kept.quantitiesFor = "";
  }
  return withTotal({ id: newBudgetId(), projectId: null, installationId: null, date: today, settings: tidySettings(kept), extract, total: 0, ...DRAFT, updatedAt: now });
}

export interface InitialBudget {
  budget: SavedBudget;
  /** Viene de un plano recién medido que aún no tenía presupuesto. */
  fromNewPlan: boolean;
}

/**
 * Con qué presupuesto se abre la página:
 *  1. el que pide la dirección (`openId`, desde «Mis proyectos»);
 *  2. uno nuevo con el plano recién medido, si aún no se había usado;
 *  3. uno nuevo a mano para un proyecto (`projectId`);
 *  4. el que estaba abierto la última vez, o el más reciente;
 *  5. uno nuevo a mano.
 */
export function initialBudget(input: {
  list: ReadonlyArray<SavedBudget>;
  extract: PlanExtract | null;
  /** Fecha del último resumen de plano ya usado. */
  seenExtract: string | null;
  openId: string | null;
  lastOpenId: string | null;
  projectId: string | null;
  prices: Readonly<Record<string, number>>;
  /** Material ya elegido para las partidas del plano (ver `catalogStart`). */
  materials?: Readonly<Record<string, BudgetMaterial>>;
  /** Condiciones con las que empieza uno nuevo. */
  conditions?: string;
  today: string;
  now: string;
}): InitialBudget {
  const { extract, prices, today, now, conditions } = input;
  const list = onlyBudgets(input.list);
  const materials = input.materials ?? {};
  const asked = input.openId ? list.find((item) => item.id === input.openId) : undefined;
  if (asked) return { budget: asked, fromNewPlan: false };
  if (extract && extract.createdAt !== input.seenExtract) {
    // Si ya hay un presupuesto de ese mismo plano (otra pestaña, otro dispositivo), es ese
    const same = list.find((item) => item.extract?.createdAt === extract.createdAt);
    if (same) return { budget: same, fromNewPlan: false };
    return { budget: newBudget(extract, prices, today, now, input.projectId, materials, conditions), fromNewPlan: true };
  }
  if (input.projectId) return { budget: newBudget(null, prices, today, now, input.projectId, {}, conditions), fromNewPlan: false };
  const last = input.lastOpenId ? list.find((item) => item.id === input.lastOpenId) : undefined;
  if (last) return { budget: last, fromNewPlan: false };
  if (list.length > 0) return { budget: list[0], fromNewPlan: false };
  return { budget: newBudget(null, prices, today, now, null, {}, conditions), fromNewPlan: false };
}

// ---------------------------------------------------------------------------
// Del expediente de /documentos al presupuesto del mismo plano
// ---------------------------------------------------------------------------

/**
 * Cliente y obra del expediente que se manda al presupuesto del mismo plano
 * (lo deja /documentos al pulsar «Abrir el presupuesto» y lo lee
 * /presupuesto al abrirse).
 */
export const BUDGET_DETAILS_KEY = "instalacalc:presupuesto:del-expediente:v1";

export interface BudgetDetails {
  /** Fecha del resumen del plano del que salen el expediente y el presupuesto. */
  extractAt: string;
  client: string;
  site: string;
  /** Proyecto de la cuenta del expediente, si lo es. */
  projectId: string | null;
  /** Obra de la agenda del expediente, si está unido a una. */
  installationId?: string | null;
}

const detailsSchema = z.object({
  extractAt: z.string().min(1).max(40),
  client: z.string().max(200),
  site: z.string().max(300),
  projectId: z.string().regex(/^[A-Za-z0-9_.:-]{1,80}$/).nullable(),
  installationId: z.string().regex(/^[A-Za-z0-9_.:-]{1,80}$/).nullable().optional(),
});

export function parseBudgetDetails(raw: string | null): BudgetDetails | null {
  if (!raw) return null;
  try {
    const parsed = detailsSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Presupuesto ya hecho con ese plano (el más reciente), o `undefined`. */
export function budgetForPlan(list: ReadonlyArray<SavedBudget>, extractAt: string): SavedBudget | undefined {
  return list.find((item) => item.extract?.createdAt === extractAt);
}

/**
 * Pone en el presupuesto del mismo plano el cliente, la obra y el proyecto
 * del expediente, solo donde estén vacíos: lo escrito en el presupuesto no se
 * toca. Devuelve el mismo objeto si no cambia nada (o si es de otro plano).
 */
export function withDossierDetails(budget: SavedBudget, details: BudgetDetails | null): SavedBudget {
  // Uno firmado se queda como lo aceptó el cliente
  if (!details || budget.acceptance !== null || budget.extract?.createdAt !== details.extractAt) return budget;
  const client = budget.settings.client.trim() === "" ? details.client.trim() : budget.settings.client;
  const site = budget.settings.site.trim() === "" ? details.site.trim() : budget.settings.site;
  const projectId = budget.projectId ?? details.projectId;
  const installationId = budget.installationId ?? details.installationId ?? null;
  if (client === budget.settings.client && site === budget.settings.site && projectId === budget.projectId && installationId === budget.installationId) return budget;
  return { ...budget, projectId, installationId, settings: { ...budget.settings, client, site } };
}
