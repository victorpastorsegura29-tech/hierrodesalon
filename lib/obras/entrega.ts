// Qué documentos de una obra pueden ir en su ZIP y con qué nombre. Los costes
// y el margen no salen: ningún PDF del presupuesto los lleva.
//
// Aquí no hay interfaz ni PDF: el ZIP lo hace components/obras/entrega-zip.tsx.

import type { TestReport } from "@/lib/acta/acta";
import type { WorkOrder } from "@/lib/partes/partes";
import { statusNote } from "@/lib/presupuesto/aceptacion";
import type { SavedBudget } from "@/lib/presupuesto/guardados";
import { buildBudget } from "@/lib/presupuesto/presupuesto";
import type { MemoriaState, ObraFicha } from "./ficha";

interface ItemBase {
  key: string;
  title: string;
  /** Lo que lo distingue de los demás: estado, firma, fotos, lo que le falta. */
  detail: string;
  /** Nombre del PDF dentro del ZIP. */
  fileName: string;
  /** Marcado al abrir. */
  selected: boolean;
}

export type DeliveryItem =
  | (ItemBase & { kind: "presupuesto"; budget: SavedBudget })
  | (ItemBase & { kind: "acta"; report: TestReport })
  | (ItemBase & { kind: "parte"; order: WorkOrder });

/** Letras y números en minúscula, sin acentos, para nombres de archivo. */
export function fileSlug(text: string, max = 40): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, max)
    .replace(/^-+|-+$/g, "");
}

const shortDay = (iso: string) => iso.split("-").reverse().join("/");
const photosText = (count: number) => (count === 0 ? null : count === 1 ? "1 foto" : `${count} fotos`);
const join = (parts: Array<string | null>) => parts.filter(Boolean).join(" · ");

/** Los presupuestos, actas y partes de la obra. La memoria va aparte, porque puede gastar un documento del plan. */
export function deliveryItems(ficha: ObraFicha): DeliveryItem[] {
  const items: DeliveryItem[] = [];
  for (const budget of ficha.budgets) {
    // Sin partidas no hay PDF que hacer (en Presupuestos tampoco se puede descargar)
    if (buildBudget(budget.extract, budget.settings).lines.length === 0) continue;
    items.push({
      kind: "presupuesto",
      key: `presupuesto:${budget.id}`,
      title: `Presupuesto del ${shortDay(budget.date)}`,
      detail: join([budget.settings.reference.trim() || null, statusNote(budget) || "borrador"]),
      fileName: `presupuesto-${fileSlug(budget.settings.reference) || budget.date}.pdf`,
      // Uno rechazado no suele querer entregarse
      selected: budget.status !== "rechazado",
      budget,
    });
  }
  for (const { report, pending, failing } of ficha.reports) {
    items.push({
      kind: "acta",
      key: `acta:${report.id}`,
      title: `Acta de pruebas del ${shortDay(report.date)}`,
      detail: join([failing > 0 ? `${failing} no cumplen` : pending > 0 ? `${pending} sin hacer` : "todas bien", photosText(report.photos.length)]),
      fileName: `acta-pruebas-${report.date}.pdf`,
      selected: true,
      report,
    });
  }
  for (const order of ficha.orders) {
    items.push({
      kind: "parte",
      key: `parte:${order.id}`,
      title: `Parte ${order.number} del ${shortDay(order.date)}`,
      detail: join([order.signature ? "firmado" : "sin firmar", photosText(order.photos.length)]),
      fileName: `parte-${fileSlug(order.number) || order.date}.pdf`,
      selected: true,
      order,
    });
  }
  return items;
}

/** ¿Hay algo que meter en el ZIP? */
export function hasDelivery(items: ReadonlyArray<DeliveryItem>, memoria: MemoriaState | null): boolean {
  return items.length > 0 || memoria !== null;
}

/** Los mismos nombres sin repetir ninguno: el segundo «parte.pdf» pasa a «parte-2.pdf». */
export function uniqueNames(names: ReadonlyArray<string>): string[] {
  const used = new Set<string>();
  return names.map((name) => {
    const base = name.replace(/\.pdf$/, "");
    let next = name;
    for (let count = 2; used.has(next); count += 1) next = `${base}-${count}.pdf`;
    used.add(next);
    return next;
  });
}

/** «obra-c-sol-4-46002-valencia.zip» */
export function zipName(ficha: Pick<ObraFicha, "installation" | "client">): string {
  return `obra-${fileSlug(ficha.installation.address, 60) || fileSlug(ficha.client.name, 60) || "documentos"}.zip`;
}
