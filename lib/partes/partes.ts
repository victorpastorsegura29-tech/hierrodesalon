// Partes de trabajo: qué se hizo en una obra, cuántas horas, qué material
// se puso y la firma del cliente en el móvil. Van unidos a una obra de la
// agenda y, si lo hay, al presupuesto (su referencia y sus partidas).
// Aquí no hay interfaz: tipos, validación, cuentas y almacén.

import { z } from "zod";
import { parseItems, shortList, shortText as text } from "@/lib/dispositivo/lista";
import { photosSchema } from "@/lib/fotos/fotos";

export const MAX_MATERIALS = 200;

export const materialSchema = z.object({
  id: z.string().min(1).max(40),
  description: text(200),
  quantity: z.number().finite().nonnegative().nullable(),
  unit: text(12),
  /** Clave de la partida del presupuesto de la que sale, si sale de una. */
  budgetLineId: z.string().max(80).nullable().default(null),
});
export type Material = z.infer<typeof materialSchema>;

export const signatureSchema = z.object({
  /** Imagen PNG de la firma en «data:image/png;base64,...». */
  image: z.string().startsWith("data:image/png;base64,").max(400_000),
  /** Nombre y DNI de quien firma, como lo escribe. */
  signer: text(200),
  /** Fecha y hora ISO de la firma. */
  signedAt: z.string().max(40),
});
export type Signature = z.infer<typeof signatureSchema>;

export const workOrderSchema = z.object({
  id: z.string().min(1).max(40),
  /** Número correlativo del año: «P-2026-007». */
  number: z.string().max(30),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  installationId: z.string().max(40).nullable().default(null),
  /** Proyecto de la cuenta al que pertenece, si pertenece a alguno. */
  projectId: z.string().max(80).nullable().default(null),
  client: text(200),
  address: text(300),
  phone: text(60),
  /** Referencia del presupuesto al que pertenece. */
  budgetReference: text(80),
  /** Presupuesto del que salió, si salió de uno (ver «Pasar a parte» en /presupuesto). */
  budgetId: z.string().max(80).nullable().default(null),
  /** Hora de entrada y salida «HH:MM» (pueden ir vacías). */
  start: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).or(z.literal("")).default(""),
  end: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).or(z.literal("")).default(""),
  workers: z.number().int().min(1).max(50).default(1),
  work: text(4000),
  materials: shortList(materialSchema, MAX_MATERIALS),
  /** ¿Queda terminado o hay que volver? */
  finished: z.boolean().default(true),
  pending: text(2000),
  /** Fichas de las fotos; las imágenes están en IndexedDB (lib/fotos). */
  photos: photosSchema,
  signature: signatureSchema.nullable().default(null),
  updatedAt: z.string().max(40),
});
export type WorkOrder = z.infer<typeof workOrderSchema>;

export function newId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

/** Siguiente número del año: P-AAAA-NNN, uno más que el mayor que haya ese año. */
export function nextNumber(list: ReadonlyArray<Pick<WorkOrder, "number">>, year: number): string {
  const prefix = `P-${year}-`;
  const used = list
    .map((order) => (order.number.startsWith(prefix) ? Number(order.number.slice(prefix.length)) : 0))
    .filter((value) => Number.isFinite(value));
  const next = Math.max(0, ...used) + 1;
  return `${prefix}${String(next).padStart(3, "0")}`;
}

/**
 * Otros partes con el mismo número. Pasa si dos dispositivos crean un parte a
 * la vez sin conexión: cada uno da el siguiente al último que conoce.
 */
export function sameNumber<T extends Pick<WorkOrder, "id" | "number">>(list: ReadonlyArray<T>, order: Pick<WorkOrder, "id" | "number">): T[] {
  return list.filter((item) => item.id !== order.id && item.number === order.number);
}

/** Número libre para un parte repetido: el siguiente de su año (el del número o, si no lo lleva, el de su fecha). */
export function freeNumber(list: ReadonlyArray<Pick<WorkOrder, "number">>, order: Pick<WorkOrder, "number" | "date">): string {
  const year = /^P-(\d{4})-/.exec(order.number)?.[1] ?? order.date.slice(0, 4);
  return nextNumber(list, Number(year));
}

/** El número más alto de un parte borrado: su PDF puede estar ya entregado, así que no se vuelve a dar. */
export const DELETED_NUMBER_STORAGE_KEY = "instalacalc:partes:numero-borrado";

/** Número que hay que recordar al borrar un parte: el del último año y, dentro de él, el mayor. */
export function numberToRemember(remembered: string | null, deleted: string): string {
  const parts = (number: string | null) => /^P-(\d{4})-(\d+)$/.exec(number ?? "")?.slice(1).map(Number) ?? [0, 0];
  const [oldYear, oldValue] = parts(remembered);
  const [year, value] = parts(deleted);
  return remembered && (oldYear > year || (oldYear === year && oldValue >= value)) ? remembered : deleted;
}

export function emptyWorkOrder(list: ReadonlyArray<Pick<WorkOrder, "number">>, today: string): WorkOrder {
  return {
    id: newId("parte"),
    number: nextNumber(list, Number(today.slice(0, 4))),
    date: today,
    installationId: null,
    projectId: null,
    client: "",
    address: "",
    phone: "",
    budgetReference: "",
    budgetId: null,
    start: "",
    end: "",
    workers: 1,
    work: "",
    materials: [],
    finished: true,
    pending: "",
    photos: [],
    signature: null,
    updatedAt: new Date(0).toISOString(),
  };
}

/** Horas de trabajo (salida menos entrada, por operarios), o `null` si falta alguna hora. Cruza la medianoche si hace falta. */
export function workedHours(order: Pick<WorkOrder, "start" | "end" | "workers">): number | null {
  if (!order.start || !order.end) return null;
  const minutes = (value: string) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));
  let span = minutes(order.end) - minutes(order.start);
  if (span < 0) span += 24 * 60;
  return (span / 60) * order.workers;
}

/** Lo que falta para poder pedir la firma. */
export function missingForSignature(order: WorkOrder): string[] {
  const missing: string[] = [];
  if (!order.client.trim()) missing.push("el cliente");
  if (!order.work.trim()) missing.push("el trabajo hecho");
  return missing;
}

// ---------------------------------------------------------------------------
// Almacén
// ---------------------------------------------------------------------------

export const WORK_ORDERS_STORAGE_KEY = "instalacalc:partes:v1";

export function parseWorkOrders(raw: string | null): WorkOrder[] {
  return parseItems(raw, workOrderSchema);
}

/** Guarda o sustituye un parte, el más reciente primero. Nunca quita otro para hacer sitio. */
export function upsertWorkOrder(list: WorkOrder[], order: WorkOrder): WorkOrder[] {
  return [order, ...list.filter((item) => item.id !== order.id)];
}

// ---------------------------------------------------------------------------
// Del presupuesto al parte
// ---------------------------------------------------------------------------

/** Partida del presupuesto que se puede apuntar como material en el parte. */
export interface BudgetMaterialOption {
  budgetLineId: string;
  description: string;
  unit: string;
  /** Cantidad del presupuesto, solo para orientar: en el parte va lo que se puso ese día. */
  budgetQuantity: number;
}

/**
 * Partidas de material del presupuesto (sin mano de obra, horas ni papeleo).
 * Las partidas añadidas a mano que se quedaron sin descripción no salen: en
 * el parte serían una casilla sin nombre.
 */
export function budgetMaterialOptions(
  lines: ReadonlyArray<{ id: string; chapter: string; description: string; unit: string; quantity: number }>,
): BudgetMaterialOption[] {
  return lines
    .filter((line) => line.chapter !== "labour" && line.unit !== "h" && line.id !== "paperwork" && line.description.trim() !== "")
    .map((line) => ({ budgetLineId: line.id, description: line.description.trim(), unit: line.unit, budgetQuantity: line.quantity }));
}

/**
 * Añade al parte las partidas elegidas que aún no estén. La cantidad se queda
 * vacía para escribir lo que se puso ese día; con `withQuantity`, entra la del
 * presupuesto (una obra que se hace de una vez).
 */
export function addBudgetMaterials(materials: Material[], options: ReadonlyArray<BudgetMaterialOption>, withQuantity = false): Material[] {
  const present = new Set(materials.map((item) => item.budgetLineId).filter(Boolean));
  const added = options
    .filter((option) => !present.has(option.budgetLineId))
    .map((option) => ({
      id: newId("m"),
      description: option.description.slice(0, 200),
      quantity: withQuantity ? option.budgetQuantity : null,
      unit: option.unit.slice(0, 12),
      budgetLineId: option.budgetLineId,
    }));
  return [...materials, ...added].slice(0, MAX_MATERIALS);
}

/** Lo que hace falta de un presupuesto para empezar un parte con él. */
export interface BudgetForOrder {
  id: string;
  projectId: string | null;
  installationId: string | null;
  settings: { client: string; clientPhone: string; clientAddress: string; site: string; reference: string };
}

/** Parte nuevo de un presupuesto: con su cliente, su obra y su referencia. El trabajo, las horas y el material se apuntan en la obra. */
export function workOrderFromBudget(list: ReadonlyArray<Pick<WorkOrder, "number">>, budget: BudgetForOrder, today: string): WorkOrder {
  const { settings } = budget;
  return {
    ...emptyWorkOrder(list, today),
    projectId: budget.projectId,
    installationId: budget.installationId,
    client: settings.client.trim().slice(0, 200),
    address: (settings.site.trim() || settings.clientAddress.trim()).slice(0, 300),
    phone: settings.clientPhone.trim().slice(0, 60),
    budgetReference: settings.reference.trim().slice(0, 80),
    budgetId: budget.id,
  };
}
