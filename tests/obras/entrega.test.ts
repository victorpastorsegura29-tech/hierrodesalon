// El ZIP de una obra: qué documentos entran, cómo se llaman y que los costes no salen.

import { describe, expect, it } from "vitest";
import { emptyReport } from "@/lib/acta/acta";
import { emptyAgenda } from "@/lib/agenda/tipos";
import { emptyDossier } from "@/lib/documentos/expediente";
import { deliveryItems, fileSlug, hasDelivery, uniqueNames, zipName } from "@/lib/obras/entrega";
import { buildFicha } from "@/lib/obras/ficha";
import { emptyWorkOrder, type WorkOrder } from "@/lib/partes/partes";
import { newBudget, type SavedBudget } from "@/lib/presupuesto/guardados";

const today = "2026-12-22";
const photo = (id: string) => ({ id, caption: "", width: 10, height: 10 }) as unknown as WorkOrder["photos"][number];

function budget(change: Partial<SavedBudget> = {}, reference = "", withLine = true): SavedBudget {
  const base = newBudget(null, {}, today, `${today}T10:00:00.000Z`);
  return {
    ...base,
    installationId: "i1",
    settings: { ...base.settings, reference, extras: withLine ? [{ id: "x1", description: "Cuadro", unit: "ud", quantity: 1, price: 350 }] : [] },
    ...change,
  };
}

function ficha(budgets: SavedBudget[], orders: WorkOrder[] = [], reports = [emptyReport(today)]) {
  const agenda = emptyAgenda();
  agenda.clients = [{ id: "c1", name: "Ana García", phone: "", email: "", idNumber: "", address: "", postalCode: "", town: "", province: "", notes: "", createdAt: today }];
  agenda.installations = [
    { id: "i1", clientId: "c1", address: "C/ Peñón 3, 2.º A, 46001 València", kind: "vivienda", powerKw: null, parkingSpaces: null, initialOverride: "auto", certificateDate: null, inspections: [], notes: "", createdAt: today },
  ];
  const built = buildFicha({ agenda, installationId: "i1", budgets, reports: reports.map((report) => ({ ...report, installationId: "i1" })), orders, memoria: null, today });
  if (!built) throw new Error("debía haber ficha");
  return built;
}

describe("documentos del ZIP de una obra", () => {
  it("entran presupuestos con partidas, actas y partes; el rechazado sale sin marcar", () => {
    const order: WorkOrder = { ...emptyWorkOrder([], today), installationId: "i1", number: "P-2026-001", photos: [photo("f1"), photo("f2")] };
    const items = deliveryItems(ficha([budget({}, "2026/041"), budget({ status: "rechazado" }), budget({}, "vacío", false)], [order]));
    expect(items.map((item) => [item.fileName, item.selected])).toEqual([
      ["presupuesto-2026-041.pdf", true],
      ["presupuesto-2026-12-22.pdf", false],
      ["acta-pruebas-2026-12-22.pdf", true],
      ["parte-p-2026-001.pdf", true],
    ]);
    expect(items[3].detail).toBe("sin firmar · 2 fotos");
    expect(items[0].detail).toBe("2026/041 · borrador");
  });

  it("una obra vacía no ofrece ZIP; con memoria sí", () => {
    expect(hasDelivery(deliveryItems(ficha([], [], [])), null)).toBe(false);
    expect(hasDelivery([], { dossier: emptyDossier(today), open: false, missing: 3 })).toBe(true);
  });

  it("ningún nombre se repite, tampoco si el numerado ya existía", () => {
    expect(uniqueNames(["a.pdf", "a.pdf", "a-2.pdf", "a.pdf"])).toEqual(["a.pdf", "a-2.pdf", "a-2-2.pdf", "a-3.pdf"]);
  });

  it("los nombres de archivo van sin acentos, barras ni signos", () => {
    expect(fileSlug("  Peñón/3: «2.º A»  ")).toBe("penon-3-2-a");
    expect(fileSlug("¿?")).toBe("");
    expect(zipName(ficha([]))).toBe("obra-c-penon-3-2-a-46001-valencia.zip");
  });
});
