import { describe, expect, it } from "vitest";
import { emptyReport } from "@/lib/acta/acta";
import { emptyAgenda, type AgendaData } from "@/lib/agenda/tipos";
import { CUADROS_STORAGE_KEY, readStore } from "@/lib/cuadro/almacen";
import { defaultDesign } from "@/lib/cuadro/diseno";
import {
  BACKUP_KEYS,
  backupFileName,
  buildBackup,
  hasWork,
  mergeList,
  readBackup,
  restoreBackup,
  summarize,
  summarizeStorage,
  unreadableIn,
  type BackupFile,
} from "@/lib/dispositivo/copia";
import { emptyDossier, exampleDossier } from "@/lib/documentos/expediente";
import { parseHistory, type SavedCalc } from "@/lib/historial/historial";
import { emptyWorkOrder } from "@/lib/partes/partes";
import { newBudget, type SavedBudget } from "@/lib/presupuesto/guardados";
import { savedBudgetsAdapter } from "@/lib/presupuesto/nube";
import { parseDrawings } from "@/lib/planos/dibujo/guardar";
import { DRAWING_TEMPLATES, drawingFromTemplate } from "@/lib/planos/dibujo/plantillas";

class MemoryStorage {
  data = new Map<string, string>();
  getItem(key: string) {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.data.set(key, value);
  }
}

const NOW = new Date("2026-12-22T10:00:00.000Z");

function budget(id: string, client: string, at: string): SavedBudget {
  const item = newBudget(null, {}, "2026-12-01", at);
  return { ...item, id, updatedAt: at, settings: { ...item.settings, client } };
}

function agendaWith(...names: string[]): AgendaData {
  return { ...emptyAgenda(), clients: names.map((name, index) => ({ id: `cli-${name}`, name, phone: "", email: "", idNumber: "", address: "", postalCode: "", town: "", province: "", notes: "", createdAt: `2026-12-0${index + 1}` })) };
}

function calc(id: string, savedAt: string, pinned = false): SavedCalc {
  return { id, path: "/electricidad/caida-de-tension", query: "", name: "Caída de tensión", label: "Caída", valueText: "1,2", unit: "%", status: "cumple", details: [], savedAt, pinned };
}

const drawing = (id: string, name: string, at: string) => ({ ...drawingFromTemplate(DRAWING_TEMPLATES[0], id, name, new Date(at)), updatedAt: at });

/** Un dispositivo con un poco de todo. */
function filledDevice(): MemoryStorage {
  const storage = new MemoryStorage();
  storage.setItem(BACKUP_KEYS.presupuestos, JSON.stringify([budget("p-1", "Ana", "2026-12-10T10:00:00.000Z")]));
  const order = { ...emptyWorkOrder([], "2026-12-10"), client: "Luis", updatedAt: "2026-12-10T11:00:00.000Z" };
  storage.setItem(BACKUP_KEYS.partes, JSON.stringify([order]));
  const report = { ...emptyReport("2026-12-10"), title: "Local", updatedAt: "2026-12-10T12:00:00.000Z" };
  storage.setItem(BACKUP_KEYS.actas, JSON.stringify([report]));
  storage.setItem(BACKUP_KEYS.agenda, JSON.stringify(agendaWith("Ana", "Luis")));
  storage.setItem(BACKUP_KEYS.calculos, JSON.stringify([calc("h-1", "2026-12-10T09:00:00.000Z", true)]));
  storage.setItem(BACKUP_KEYS.tarifa, JSON.stringify({ prices: { rcd: 90 } }));
  storage.setItem(BACKUP_KEYS.planos, JSON.stringify([drawing("plano-1", "Piso de Ana", "2026-12-10T13:00:00.000Z")]));
  const dossier = exampleDossier("dwelling", "2026-12-10");
  dossier.holder.name = "Marta Ruiz";
  storage.setItem(BACKUP_KEYS.memoria, JSON.stringify(dossier));
  storage.setItem("instalacalc:sesion", '{"access_token":"secreto"}');
  storage.setItem("sb-abc-auth-token", '{"refresh_token":"secreto"}');
  return storage;
}

describe("copia de todo lo guardado", () => {
  it("cuenta lo que hay y sabe si merece copia", () => {
    const empty = summarizeStorage(new MemoryStorage());
    expect(hasWork(empty)).toBe(false);
    const summary = summarizeStorage(filledDevice());
    expect(summary).toMatchObject({ presupuestos: 1, partes: 1, actas: 1, agenda: 2, planos: 1, calculos: 1, tarifa: 1, memoria: 1 });
    expect(hasWork(summary)).toBe(true);
  });

  it("no cuenta el expediente de ejemplo ni uno en blanco", () => {
    const storage = new MemoryStorage();
    storage.setItem(BACKUP_KEYS.memoria, JSON.stringify(exampleDossier("dwelling", "2026-12-10")));
    expect(summarizeStorage(storage).memoria).toBe(0);
    storage.setItem(BACKUP_KEYS.memoria, JSON.stringify(emptyDossier("2026-12-10")));
    expect(summarizeStorage(storage).memoria).toBe(0);
  });

  it("nunca lleva la sesión ni credenciales", () => {
    const text = JSON.stringify(buildBackup(filledDevice(), NOW));
    expect(text).not.toContain("secreto");
    expect(text).not.toContain("access_token");
  });

  it("se lee de vuelta y rechaza lo que no es una copia", () => {
    const text = JSON.stringify(buildBackup(filledDevice(), NOW));
    const read = readBackup(text);
    expect(read.ok).toBe(true);
    expect(readBackup("{roto").ok).toBe(false);
    expect(readBackup(JSON.stringify(agendaWith("Ana"))).ok).toBe(false);
    expect(readBackup(JSON.stringify({ kind: "instalacalc-copia", version: 99, data: {} })).ok).toBe(false);
    expect(backupFileName(NOW)).toMatch(/^instalacalc-copia-2026-12-2[12]\.json$/);
  });

  it("en un dispositivo vacío lo deja todo como estaba", () => {
    const source = filledDevice();
    const backup = buildBackup(source, NOW);
    const target = new MemoryStorage();
    const report = restoreBackup(target, backup, NOW);
    expect(summarizeStorage(target)).toEqual(summarizeStorage(source));
    expect(report.parts.presupuestos?.added).toBe(1);
    expect(report.otherDossier).toBeNull();
    expect(target.getItem("instalacalc:sesion")).toBeNull();
  });

  it("cargar la misma copia dos veces no duplica nada", () => {
    const source = filledDevice();
    const backup = buildBackup(source, NOW);
    const target = new MemoryStorage();
    restoreBackup(target, backup, NOW);
    const before = new Map(target.data);
    const again = restoreBackup(target, backup, NOW);
    expect(target.data).toEqual(before);
    for (const part of Object.values(again.parts)) expect(part?.added ?? 0).toBe(0);
  });

  it("suma sin borrar: se queda lo de aquí y lo nuevo de la copia, y gana la versión más reciente", () => {
    const backup: BackupFile = buildBackup(filledDevice(), NOW);
    const target = new MemoryStorage();
    target.setItem(
      BACKUP_KEYS.presupuestos,
      JSON.stringify([budget("p-2", "Pepe", "2026-12-11T10:00:00.000Z"), budget("p-1", "Ana (vieja)", "2026-12-01T10:00:00.000Z")]),
    );
    target.setItem(BACKUP_KEYS.agenda, JSON.stringify(agendaWith("Pepe")));
    const report = restoreBackup(target, backup, NOW);
    const budgets = savedBudgetsAdapter.parseList(target.getItem(BACKUP_KEYS.presupuestos));
    expect(budgets.map((item) => item.id)).toEqual(["p-2", "p-1"]);
    expect(budgets.find((item) => item.id === "p-1")?.settings.client).toBe("Ana");
    expect(report.parts.presupuestos).toMatchObject({ added: 0, updated: 1 });
    const agenda = JSON.parse(target.getItem(BACKUP_KEYS.agenda) ?? "{}") as AgendaData;
    expect(agenda.clients.map((client) => client.name).sort()).toEqual(["Ana", "Luis", "Pepe"]);
  });

  it("una ficha mala no deja fuera el resto de la agenda, y se dice cuántas faltan", () => {
    const agenda = agendaWith("Ana", "Luis");
    const damaged = { ...agenda, clients: [...agenda.clients, { ...agenda.clients[0], id: "cli-mala", createdAt: "ayer" }] };
    const read = readBackup(JSON.stringify({ kind: "instalacalc-copia", version: 1, createdAt: "", data: { agenda: JSON.stringify(damaged), partes: JSON.stringify([{ id: "roto" }]) } }));
    if (!read.ok) throw new Error(read.error);
    expect(summarize((part) => read.backup.data[part] ?? null)).toMatchObject({ agenda: 2, partes: 0 });
    expect(unreadableIn(read.backup)).toEqual({ agenda: 1, partes: 1 });
    const target = new MemoryStorage();
    expect(restoreBackup(target, read.backup, NOW).parts.agenda).toMatchObject({ added: 2 });
    const saved = JSON.parse(target.getItem(BACKUP_KEYS.agenda) ?? "{}") as AgendaData;
    expect(saved.clients.map((client) => client.name)).toEqual(["Ana", "Luis"]);
  });

  it("una copia entera no dice que falte nada", () => {
    expect(unreadableIn(buildBackup(filledDevice(), NOW))).toEqual({});
  });

  it("si una ficha de la agenda está en los dos sitios, vale la de este dispositivo", () => {
    const backup = buildBackup(filledDevice(), NOW);
    const target = new MemoryStorage();
    const local = agendaWith("Ana");
    local.clients[0].phone = "600000000";
    target.setItem(BACKUP_KEYS.agenda, JSON.stringify(local));
    restoreBackup(target, backup, NOW);
    const agenda = JSON.parse(target.getItem(BACKUP_KEYS.agenda) ?? "{}") as AgendaData;
    expect(agenda.clients.find((client) => client.id === "cli-Ana")?.phone).toBe("600000000");
  });

  it("no pisa el expediente abierto: lo ofrece aparte", () => {
    const backup = buildBackup(filledDevice(), NOW);
    const target = new MemoryStorage();
    const mine = emptyDossier("2026-12-20");
    mine.holder.name = "Otro titular";
    target.setItem(BACKUP_KEYS.memoria, JSON.stringify(mine));
    const report = restoreBackup(target, backup, NOW);
    expect(JSON.parse(target.getItem(BACKUP_KEYS.memoria) ?? "{}").holder.name).toBe("Otro titular");
    expect(report.otherDossier?.holder.name).toBe("Marta Ruiz");
  });

  it("los cuadros de otro dispositivo se añaden con número nuevo (los números se repiten)", () => {
    const design = defaultDesign();
    const source = new MemoryStorage();
    source.setItem(CUADROS_STORAGE_KEY, JSON.stringify({ version: 2, current: "c1", items: [{ id: "c1", name: "Del otro móvil", updatedAt: NOW.toISOString(), design }], unreadable: [] }));
    const target = new MemoryStorage();
    target.setItem(CUADROS_STORAGE_KEY, JSON.stringify({ version: 2, current: "c1", items: [{ id: "c1", name: "Mío", updatedAt: NOW.toISOString(), design }], unreadable: [] }));
    const report = restoreBackup(target, buildBackup(source, NOW), NOW);
    const store = readStore(target.getItem(CUADROS_STORAGE_KEY), null, NOW).store;
    expect(store.items.map((item) => `${item.id} ${item.name}`)).toEqual(["c1 Mío", "c2 Del otro móvil"]);
    expect(store.current).toBe("c1");
    expect(report.parts.cuadros?.added).toBe(1);
    // Otra vez: ya está, no se repite
    restoreBackup(target, buildBackup(source, NOW), NOW);
    expect(readStore(target.getItem(CUADROS_STORAGE_KEY), null, NOW).store.items).toHaveLength(2);
  });

  it("junta los cálculos guardados sin perder los fijados", () => {
    const source = new MemoryStorage();
    source.setItem(BACKUP_KEYS.calculos, JSON.stringify([calc("a", "2026-12-10T09:00:00.000Z", true), calc("b", "2026-12-12T09:00:00.000Z")]));
    const target = new MemoryStorage();
    target.setItem(BACKUP_KEYS.calculos, JSON.stringify([calc("a", "2026-12-11T09:00:00.000Z"), calc("c", "2026-12-13T09:00:00.000Z")]));
    restoreBackup(target, buildBackup(source, NOW), NOW);
    const merged = parseHistory(target.getItem(BACKUP_KEYS.calculos));
    expect(merged.map((entry) => entry.id).sort()).toEqual(["a", "b", "c"]);
    expect(merged.find((entry) => entry.id === "a")).toMatchObject({ pinned: true, savedAt: "2026-12-11T09:00:00.000Z" });
  });

  it("la tarifa suma precios y, si chocan, vale el de este dispositivo", () => {
    const source = new MemoryStorage();
    source.setItem(BACKUP_KEYS.tarifa, JSON.stringify({ prices: { rcd: 90, pia: 12 } }));
    const target = new MemoryStorage();
    target.setItem(BACKUP_KEYS.tarifa, JSON.stringify({ prices: { rcd: 80 } }));
    restoreBackup(target, buildBackup(source, NOW), NOW);
    const prices = JSON.parse(target.getItem(BACKUP_KEYS.tarifa) ?? "{}").prices as Record<string, number>;
    expect(prices.rcd).toBe(80);
    expect(prices.pia).toBe(12);
  });
});

describe("planos dibujados en la copia", () => {
  const source = new MemoryStorage();
  source.setItem(BACKUP_KEYS.planos, JSON.stringify([drawing("a", "Copia nueva", "2026-12-21T10:00:00.000Z"), drawing("b", "Solo en la copia", "2026-12-01T10:00:00.000Z"), drawing("c", "Copia vieja", "2026-12-01T10:00:00.000Z"), { id: "roto" }, 7]));

  it("se cuentan los que se entienden y vuelven enteros", () => {
    expect(summarizeStorage(source).planos).toBe(3);
    const target = new MemoryStorage();
    restoreBackup(target, buildBackup(source, NOW), NOW);
    expect(parseDrawings(target.getItem(BACKUP_KEYS.planos))).toEqual(parseDrawings(source.getItem(BACKUP_KEYS.planos)));
  });

  it("de un mismo plano vale el último que se tocó", () => {
    const target = new MemoryStorage();
    target.setItem(BACKUP_KEYS.planos, JSON.stringify([drawing("a", "Aquí viejo", "2026-12-02T10:00:00.000Z"), drawing("c", "Aquí nuevo", "2026-12-20T10:00:00.000Z")]));
    const report = restoreBackup(target, buildBackup(source, NOW), NOW);
    expect(report.parts.planos).toEqual({ added: 1, updated: 1, skipped: 0, failed: false });
    expect(parseDrawings(target.getItem(BACKUP_KEYS.planos)).map((item) => `${item.id} ${item.name}`)).toEqual(["a Copia nueva", "c Aquí nuevo", "b Solo en la copia"]);
  });

  it("la imagen que se calca no va en la copia, y sin ella el plano se abre igual", () => {
    const traced = { ...drawing("d", "Calcado", "2026-12-05T10:00:00.000Z"), underlay: { imageId: "foto-1", width: 1200, height: 900, metersPerPixel: 0.01, x: 0, y: 0, opacity: 0.7 } };
    const other = new MemoryStorage();
    other.setItem(BACKUP_KEYS.planos, JSON.stringify([traced]));
    const target = new MemoryStorage();
    restoreBackup(target, buildBackup(other, NOW), NOW);
    const [back] = parseDrawings(target.getItem(BACKUP_KEYS.planos));
    expect(back.rooms).toHaveLength(traced.rooms.length);
    expect(back.underlay?.imageId).toBe("foto-1");
  });
});

describe("memorias guardadas con su obra en la copia", () => {
  it("se cuentan, se añaden las que faltan y por obra gana la más reciente", () => {
    const dossier = (name: string) => {
      const value = emptyDossier("2026-12-10");
      value.holder.name = name;
      return value;
    };
    const entry = (installationId: string, name: string, at: string) => ({ installationId, at, dossier: dossier(name), project: null });
    const source = new MemoryStorage();
    source.setItem(BACKUP_KEYS.obras, JSON.stringify([entry("i1", "Copia nueva", "2026-12-21T10:00:00.000Z"), entry("i2", "Solo en la copia", "2026-12-01T10:00:00.000Z"), entry("i3", "Copia vieja", "2026-12-01T10:00:00.000Z")]));
    expect(summarizeStorage(source).obras).toBe(3);
    const target = new MemoryStorage();
    target.setItem(BACKUP_KEYS.obras, JSON.stringify([entry("i1", "Aquí vieja", "2026-12-02T10:00:00.000Z"), entry("i3", "Aquí nueva", "2026-12-20T10:00:00.000Z")]));
    const report = restoreBackup(target, buildBackup(source, NOW), NOW);
    expect(report.parts.obras).toEqual({ added: 1, updated: 1, skipped: 0, failed: false });
    const names = (JSON.parse(target.getItem(BACKUP_KEYS.obras) ?? "[]") as Array<{ installationId: string; dossier: { holder: { name: string } } }>).map((item) => `${item.installationId}:${item.dossier.holder.name}`);
    expect(names.sort()).toEqual(["i1:Copia nueva", "i2:Solo en la copia", "i3:Aquí nueva"]);
  });
});

describe("juntar listas sin quitar nada de aquí", () => {
  it("están los de aquí y todos los de la copia, por muchos que sean", () => {
    const local = [budget("l1", "", "2026-12-01T00:00:00.000Z"), budget("l2", "", "2026-12-04T00:00:00.000Z")];
    const incoming = [budget("b1", "", "2026-12-05T00:00:00.000Z"), budget("b2", "", "2026-12-03T00:00:00.000Z")];
    const { list, result } = mergeList(savedBudgetsAdapter, local, incoming);
    expect(list.map((item) => item.id)).toEqual(["b1", "l2", "b2", "l1"]);
    expect(result).toEqual({ added: 2, updated: 0, skipped: 0, failed: false });

    const many = Array.from({ length: 700 }, (_, index) => budget(`m${index}`, "", "2026-11-01T00:00:00.000Z"));
    const big = mergeList(savedBudgetsAdapter, local, many);
    expect(big.list).toHaveLength(702);
    expect(big.result).toMatchObject({ added: 700, skipped: 0 });
  });
});
