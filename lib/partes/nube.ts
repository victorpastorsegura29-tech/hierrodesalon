// Cómo se guardan los partes de trabajo en la cuenta: la lista de este aparato
// se pone de acuerdo con la de la cuenta (lib/nube/listas.ts).

import { deletePhotosOf } from "@/lib/fotos/almacen";
import type { ListAdapter } from "@/lib/nube/listas";
import { parseWorkOrders, WORK_ORDERS_STORAGE_KEY, workOrderSchema, type WorkOrder } from "./partes";

export const workOrdersAdapter: ListAdapter<WorkOrder> = {
  kind: "parte",
  storageKey: WORK_ORDERS_STORAGE_KEY,
  parseList: parseWorkOrders,
  parseItem(value) {
    const parsed = workOrderSchema.safeParse(value);
    return parsed.success ? parsed.data : null;
  },
  id: (order) => order.id,
  at: (order) => order.updatedAt,
  withAt: (order, at) => ({ ...order, updatedAt: at }),
  projectId: (order) => order.projectId,
  maxDownloads: 500,
  onRemoved: (id) => void deletePhotosOf(id).catch(() => {}),
};
