import { describe, expect, it } from "vitest";
import { emptyReport, type TestReport } from "@/lib/acta/acta";
import { emptyAgenda, type AgendaData } from "@/lib/agenda/tipos";
import { emptyDossier } from "@/lib/documentos/expediente";
import { buildFicha, obraTodo } from "@/lib/obras/ficha";
import { emptyWorkOrder, type WorkOrder } from "@/lib/partes/partes";
import { newBudget, type SavedBudget } from "@/lib/presupuesto/guardados";

const noAddress = { idNumber: "", address: "", postalCode: "", town: "", province: "" };
const today = "2026-12-22";

function agendaWith(certificateDate: string | null, kind: "vivienda" | "publica-concurrencia" = "vivienda"): AgendaData {
  return {
    ...emptyAgenda(),
    clients: [{ id: "c1", name: "Ana García", phone: "", email: "", ...noAddress, notes: "", createdAt: "2026-01-10" }],
    installations: [
      { id: "i1", clientId: "c1", address: "C/ Mayor 3", kind, powerKw: 10, parkingSpaces: null, initialOverride: "auto", certificateDate, inspections: [], notes: "", createdAt: "2026-01-10" },
      { id: "i2", clientId: "c1", address: "Otra 1", kind: "vivienda", powerKw: null, parkingSpaces: null, initialOverride: "auto", certificateDate: null, inspections: [], notes: "", createdAt: "2026-01-10" },
    ],
    appointments: [
      { id: "a1", date: "2026-12-20", time: "", durationMin: 60, kind: "visita", title: "Visita pasada", clientId: "c1", installationId: "i1", done: false, notes: "" },
      { id: "a2", date: "2026-12-29", time: "09:00", durationMin: 60, kind: "obra", title: "Empezar", clientId: "c1", installationId: "i1", done: false, notes: "" },
      { id: "a3", date: "2026-12-24", time: "", durationMin: 60, kind: "obra", title: "De la otra", clientId: "c1", installationId: "i2", done: false, notes: "" },
    ],
  };
}

const budget = (installationId: string | null): SavedBudget => ({ ...newBudget(null, {}, today, `${today}T10:00:00.000Z`), installationId });
const order = (change: Partial<WorkOrder>): WorkOrder => ({ ...emptyWorkOrder([], today), installationId: "i1", ...change });
function report(change: (draft: TestReport) => void = () => {}): TestReport {
  const value = { ...emptyReport(today), installationId: "i1" };
  change(value);
  return value;
}

describe("ficha de obra", () => {
  it("junta lo de esa instalación y nada de otras", () => {
    const ficha = buildFicha({
      agenda: agendaWith(null),
      installationId: "i1",
      budgets: [budget("i1"), budget("i2"), budget(null)],
      reports: [report(), { ...report(), installationId: "i2" }],
      orders: [order({}), order({ installationId: null })],
      memoria: null,
      today,
    });
    expect(ficha?.client.name).toBe("Ana García");
    expect(ficha?.budgets).toHaveLength(1);
    expect(ficha?.reports).toHaveLength(1);
    expect(ficha?.orders).toHaveLength(1);
    // La próxima cita es la de hoy en adelante, no la pasada sin hacer
    expect(ficha?.appointments.next?.id).toBe("a2");
    expect(ficha?.appointments.pending.map((item) => item.id)).toEqual(["a1", "a2"]);
  });

  it("no hay ficha de una obra que ya no está en la agenda", () => {
    expect(buildFicha({ agenda: agendaWith(null), installationId: "nada", budgets: [], reports: [], orders: [], memoria: null, today })).toBeNull();
  });

  it("una obra vacía pide presupuesto, acta y memoria, con su enlace", () => {
    const ficha = buildFicha({ agenda: agendaWith(null), installationId: "i1", budgets: [], reports: [], orders: [], memoria: null, today });
    if (!ficha) throw new Error("debía haber ficha");
    const todo = obraTodo(ficha, today, 3);
    expect(todo.map((item) => item.key)).toEqual(["presupuesto", "acta", "memoria"]);
    expect(todo[0].href).toBe("/presupuesto?obra=i1");
    expect(todo[2].href).toBe("/documentos?obra=i1");
  });

  it("dice lo que queda a medias: partes sin firmar o por volver, pruebas y datos que faltan, la fecha del boletín", () => {
    const measured = report((draft) => {
      draft.earthOhm = 20;
    });
    const ficha = buildFicha({
      agenda: agendaWith(null),
      installationId: "i1",
      budgets: [budget("i1")],
      reports: [measured],
      orders: [order({ id: "p1", finished: false, pending: "Falta colocar la tapa" })],
      memoria: { dossier: emptyDossier(today), open: false, missing: 3 },
      today,
    });
    if (!ficha) throw new Error("debía haber ficha");
    const todo = obraTodo(ficha, today, 3);
    expect(todo.map((item) => item.key)).toEqual(["partes-firma", "volver", "acta-pendiente", "memoria-datos"]);
    expect(todo.find((item) => item.key === "volver")?.text).toBe("Hay que volver: Falta colocar la tapa");
    expect(todo.find((item) => item.key === "memoria-datos")?.text).toBe("A la memoria le faltan 3 datos.");

    const complete = { ...ficha, memoria: { dossier: emptyDossier(today), open: true, missing: 0 }, orders: [], reports: [] };
    expect(obraTodo(complete, today, 3).map((item) => item.key)).toEqual(["acta", "boletin"]);
  });

  it("dice en qué quedó el presupuesto: sin respuesta, caducado o aceptado sin parte", () => {
    const todoWith = (budgets: SavedBudget[], orders: WorkOrder[] = []) => {
      const ficha = buildFicha({ agenda: agendaWith(null), installationId: "i1", budgets, reports: [], orders, memoria: null, today });
      if (!ficha) throw new Error("debía haber ficha");
      return obraTodo(ficha, today, 3).filter((item) => item.key.startsWith("presupuesto"));
    };
    const sent: SavedBudget = { ...budget("i1"), id: "b1", status: "enviado" };
    expect(todoWith([budget("i1")])).toEqual([]);
    expect(todoWith([sent])).toEqual([{ key: "presupuesto-respuesta", text: "Presupuesto enviado, sin respuesta (vale hasta el 21/01/2027).", href: "/presupuesto?abrir=b1", action: "Ver el presupuesto" }]);
    expect(todoWith([{ ...sent, date: "2026-11-01" }])[0].text).toBe("Presupuesto enviado, sin respuesta (caducó el 01/12/2026).");
    const accepted: SavedBudget = { ...sent, id: "b2", status: "aceptado" };
    expect(todoWith([sent, accepted]).map((item) => item.href)).toEqual(["/partes?presupuesto=b2"]);
    expect(todoWith([accepted], [order({})])).toEqual([]);
    // Una plantilla no es el presupuesto de la obra
    expect(todoWith([{ ...sent, template: "Cuadro" }]).map((item) => item.key)).toEqual(["presupuesto"]);
  });

  it("avisa de la inspección periódica cuando se acerca o ha vencido", () => {
    const soon = buildFicha({ agenda: agendaWith("2022-02-01", "publica-concurrencia"), installationId: "i1", budgets: [budget("i1")], reports: [], orders: [], memoria: { dossier: emptyDossier(today), open: false, missing: 0 }, today });
    if (!soon) throw new Error("debía haber ficha");
    const item = obraTodo(soon, today, 3).find((entry) => entry.key === "inspeccion");
    expect(item?.text).toBe("Inspección periódica antes del 01/02/2027.");
    expect(item?.href).toBe("/agenda?instalacion=i1");

    const late = buildFicha({ agenda: agendaWith("2021-02-01", "publica-concurrencia"), installationId: "i1", budgets: [budget("i1")], reports: [], orders: [], memoria: null, today });
    if (!late) throw new Error("debía haber ficha");
    expect(obraTodo(late, today, 3).find((entry) => entry.key === "inspeccion")?.text).toBe("Inspección periódica vencida el 01/02/2026.");

    // Negativa: es lo que falta, con la fecha en que salió mal
    const agenda = agendaWith("2021-02-01", "publica-concurrencia");
    agenda.installations[0].inspections = [{ id: "p1", date: "2026-12-01", result: "negativa", body: "", notes: "" }];
    const failed = buildFicha({ agenda, installationId: "i1", budgets: [budget("i1")], reports: [], orders: [], memoria: null, today });
    if (!failed) throw new Error("debía haber ficha");
    expect(obraTodo(failed, today, 3).filter((entry) => entry.key.startsWith("inspeccion")).map((entry) => entry.text)).toEqual(["Inspección negativa del 01/12/2026, sin corregir."]);

    const far = buildFicha({ agenda: agendaWith("2026-01-01", "publica-concurrencia"), installationId: "i1", budgets: [], reports: [], orders: [], memoria: null, today });
    if (!far) throw new Error("debía haber ficha");
    expect(obraTodo(far, today, 3).some((entry) => entry.key === "inspeccion")).toBe(false);
  });
});
