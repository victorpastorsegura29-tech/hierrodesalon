// Partes de trabajo: qué se hizo en una obra, cuántas horas, qué material
// se puso y la firma del cliente en el móvil. Van unidos a una obra de la
// agenda y, si lo hay, al presupuesto (su referencia y sus partidas).
// Aquí no hay interfaz: tipos, validación, cuentas y almacén.

import { z } from "zod";

const text = (max: number) => z.string().max(max).default("");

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
  /** Hora de entrada y salida «HH:MM» (pueden ir vacías). */
  start: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).or(z.literal("")).default(""),
  end: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).or(z.literal("")).default(""),
  workers: z.number().int().min(1).max(50).default(1),
  work: text(4000),
  materials: z.array(materialSchema).max(100),
  /** ¿Queda terminado o hay que volver? */
  finished: z.boolean().default(true),
  pending: text(2000),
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

export function emptyWorkOrder(list: ReadonlyArray<WorkOrder>, today: string): WorkOrder {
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
    start: "",
    end: "",
    workers: 1,
    work: "",
    materials: [],
    finished: true,
    pending: "",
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

const listSchema = z.array(workOrderSchema).max(500);

export function parseWorkOrders(raw: string | null): WorkOrder[] {
  if (!raw) return [];
  try {
    const parsed = listSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}

export function upsertWorkOrder(list: WorkOrder[], order: WorkOrder): WorkOrder[] {
  return [order, ...list.filter((item) => item.id !== order.id)].slice(0, 500);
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

/** Añade al parte las partidas elegidas que aún no estén (cantidad vacía: se escribe lo que se puso). */
export function addBudgetMaterials(materials: Material[], options: ReadonlyArray<BudgetMaterialOption>): Material[] {
  const present = new Set(materials.map((item) => item.budgetLineId).filter(Boolean));
  const added = options
    .filter((option) => !present.has(option.budgetLineId))
    .map((option) => ({
      id: newId("m"),
      description: option.description,
      quantity: null,
      unit: option.unit,
      budgetLineId: option.budgetLineId,
    }));
  return [...materials, ...added].slice(0, 100);
}
