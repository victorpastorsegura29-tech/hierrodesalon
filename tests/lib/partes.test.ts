import { describe, expect, it } from "vitest";
import {
  addBudgetMaterials,
  budgetMaterialOptions,
  emptyWorkOrder,
  freeNumber,
  numberToRemember,
  missingForSignature,
  nextNumber,
  parseWorkOrders,
  sameNumber,
  upsertWorkOrder,
  workedHours,
} from "@/lib/partes/partes";
import { workOrderPdf } from "@/lib/partes/pdf";

// PNG de 1 × 1 píxel transparente
const PIXEL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

describe("partes de trabajo", () => {
  it("numera seguido dentro del año y empieza de nuevo el siguiente", () => {
    expect(nextNumber([], 2026)).toBe("P-2026-001");
    expect(nextNumber([{ number: "P-2026-001" }, { number: "P-2026-009" }, { number: "P-2025-120" }], 2026)).toBe("P-2026-010");
    expect(nextNumber([{ number: "P-2026-009" }], 2027)).toBe("P-2027-001");
  });

  it("encuentra el número repetido de dos dispositivos y le busca uno libre de su año", () => {
    const list = [
      { id: "a", number: "P-2026-004", date: "2026-12-10" },
      { id: "b", number: "P-2026-005", date: "2026-12-16" },
      { id: "c", number: "P-2026-005", date: "2026-12-16" },
      { id: "d", number: "P-2025-120", date: "2025-12-30" },
    ];
    expect(sameNumber(list, list[1]).map((item) => item.id)).toEqual(["c"]);
    expect(sameNumber(list, list[0])).toEqual([]);
    expect(freeNumber(list, list[2])).toBe("P-2026-006");
    // Un parte de diciembre que se arregla en enero sigue en su año
    expect(freeNumber(list, { number: "P-2025-120", date: "2025-12-30" })).toBe("P-2025-121");
    expect(freeNumber(list, { number: "", date: "2026-01-02" })).toBe("P-2026-006");
  });

  it("el número de un parte borrado no se vuelve a dar", () => {
    const remembered = numberToRemember(null, "P-2026-007");
    expect(emptyWorkOrder([{ number: "P-2026-006" }, { number: remembered }], "2026-12-15").number).toBe("P-2026-008");
    // Borrar después otro más antiguo no lo olvida; el primero del año siguiente sí empieza de nuevo
    expect(numberToRemember(remembered, "P-2026-003")).toBe(remembered);
    expect(numberToRemember(remembered, "P-2025-120")).toBe(remembered);
    expect(numberToRemember(remembered, "P-2027-001")).toBe("P-2027-001");
    expect(emptyWorkOrder([{ number: remembered }], "2027-01-02").number).toBe("P-2027-001");
  });

  it("cuenta las horas por operarios, también pasando la medianoche", () => {
    expect(workedHours({ start: "08:00", end: "13:30", workers: 2 })).toBe(11);
    expect(workedHours({ start: "22:00", end: "01:00", workers: 1 })).toBe(3);
    expect(workedHours({ start: "", end: "13:30", workers: 1 })).toBeNull();
  });

  it("pide cliente y trabajo antes de firmar", () => {
    const order = emptyWorkOrder([], "2026-12-15");
    expect(missingForSignature(order)).toEqual(["el cliente", "el trabajo hecho"]);
    expect(missingForSignature({ ...order, client: "Ana", work: "Cambio de diferencial" })).toEqual([]);
  });

  it("se guarda y se lee con la firma", () => {
    const order = {
      ...emptyWorkOrder([], "2026-12-15"),
      client: "Ana",
      work: "Cambio de diferencial",
      signature: { image: PIXEL, signer: "Ana López", signedAt: "2026-12-15T10:00:00.000Z" },
    };
    const list = upsertWorkOrder([], order);
    expect(parseWorkOrders(JSON.stringify(list))).toEqual(list);
    expect(parseWorkOrders("roto")).toEqual([]);
  });

  it("guardar uno nuevo no quita los antiguos, por muchos que haya", () => {
    const base = emptyWorkOrder([], "2026-12-15");
    const many = Array.from({ length: 600 }, (_, index) => ({ ...base, id: `parte-${index}` }));
    const read = parseWorkOrders(JSON.stringify(upsertWorkOrder(many, { ...base, id: "nuevo" })));
    expect(read).toHaveLength(601);
    expect([read[0].id, read[600].id]).toEqual(["nuevo", "parte-599"]);
  });

  it("hace el PDF con la firma", async () => {
    const order = {
      ...emptyWorkOrder([], "2026-12-15"),
      client: "Ana López",
      work: "Cambio de diferencial de 40 A 30 mA.\nPrueba con el comprobador: correcto.",
      start: "09:00",
      end: "10:30",
      materials: [{ id: "m1", description: "Diferencial 2P 40 A 30 mA", quantity: 1, unit: "ud", budgetLineId: null }],
      signature: { image: PIXEL, signer: "Ana López", signedAt: "2026-12-15T10:00:00.000Z" },
    };
    const bytes = await workOrderPdf(order, "Instalaciones Ejemplo");
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");
  });
});

describe("del presupuesto al parte", () => {
  const lines = [
    { id: "cable:2.5", chapter: "wiring", description: "Cable 2,5", unit: "m", quantity: 120 },
    { id: "labour-board", chapter: "labour", description: "Montaje", unit: "ud", quantity: 1 },
    { id: "paperwork", chapter: "other", description: "Memoria", unit: "ud", quantity: 1 },
    { id: "rcd", chapter: "board", description: "Diferencial", unit: "ud", quantity: 2 },
  ];

  it("solo ofrece material, sin mano de obra ni papeleo", () => {
    expect(budgetMaterialOptions(lines).map((option) => option.budgetLineId)).toEqual(["cable:2.5", "rcd"]);
  });

  it("no repite partidas ya apuntadas y deja la cantidad vacía", () => {
    const options = budgetMaterialOptions(lines);
    const once = addBudgetMaterials([], options);
    const twice = addBudgetMaterials(once, options);
    expect(twice).toHaveLength(2);
    expect(twice.every((item) => item.quantity === null)).toBe(true);
  });
});
