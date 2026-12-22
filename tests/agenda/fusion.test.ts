import { describe, expect, it } from "vitest";
import * as actions from "@/lib/agenda/acciones";
import { isBlankAgenda, mergeAgenda, sameValue } from "@/lib/agenda/fusion";
import { emptyAgenda, type AgendaData, type Appointment, type Client, type Inspection, type Installation } from "@/lib/agenda/tipos";

const client = (id: string, name = `Cliente ${id}`): Client => ({ id, name, phone: "", email: "", idNumber: "", address: "", postalCode: "", town: "", province: "", notes: "", createdAt: "2026-01-10" });
const installation = (id: string, clientId: string, extra: Partial<Installation> = {}): Installation => ({
  id,
  clientId,
  address: `Calle ${id}`,
  kind: "publica-concurrencia",
  powerKw: 20,
  parkingSpaces: null,
  initialOverride: "auto",
  certificateDate: "2022-03-01",
  inspections: [],
  notes: "",
  createdAt: "2026-01-10",
  ...extra,
});
const appointment = (id: string, extra: Partial<Appointment> = {}): Appointment => ({
  id,
  date: "2027-01-15",
  time: "09:00",
  durationMin: 60,
  kind: "visita",
  title: `Cita ${id}`,
  clientId: null,
  installationId: null,
  done: false,
  notes: "",
  ...extra,
});
const inspection = (id: string, date = "2026-05-05"): Inspection => ({ id, date, result: "favorable", body: "", notes: "" });

function agenda(extra: Partial<AgendaData> = {}): AgendaData {
  return { ...emptyAgenda(), ...extra };
}

const ids = (list: ReadonlyArray<{ id: string }>) => list.map((item) => item.id).sort();

describe("comparar valores", () => {
  it("no depende del orden de las claves y distingue listas de objetos", () => {
    expect(sameValue({ a: 1, b: [1, { c: null }] }, { b: [1, { c: null }], a: 1 })).toBe(true);
    expect(sameValue({ a: 1 }, { a: 1, b: undefined })).toBe(true);
    expect(sameValue({ a: 1 }, { a: 2 })).toBe(false);
    expect(sameValue([1, 2], [2, 1])).toBe(false);
    expect(sameValue([], {})).toBe(false);
    expect(sameValue(null, {})).toBe(false);
    expect(sameValue("1", 1)).toBe(false);
  });

  it("una agenda sin nada apuntado está vacía aunque tenga ajustes", () => {
    expect(isBlankAgenda(agenda({ settings: { noticeMonths: 6, emailNotices: true } }))).toBe(true);
    expect(isBlankAgenda(agenda({ appointments: [appointment("a1")] }))).toBe(false);
  });
});

describe("juntar la agenda de dos dispositivos", () => {
  const base = agenda({
    clients: [client("c1"), client("c2")],
    installations: [installation("i1", "c1"), installation("i2", "c2")],
    appointments: [appointment("a1", { clientId: "c1", installationId: "i1" })],
  });

  it("si nada ha cambiado, queda igual", () => {
    expect(mergeAgenda(base, base, base)).toEqual(base);
  });

  it("lo que apuntó cada dispositivo se suma", () => {
    const phone = actions.saveAppointment(base, appointment("a-movil"));
    const laptop = actions.saveClient(base, client("c-ordenador"));
    const merged = mergeAgenda(base, phone, laptop);
    expect(ids(merged.clients)).toEqual(["c-ordenador", "c1", "c2"]);
    expect(ids(merged.appointments)).toEqual(["a-movil", "a1"]);
    // Da igual quién sea «este dispositivo»
    const other = mergeAgenda(base, laptop, phone);
    expect(ids(other.clients)).toEqual(ids(merged.clients));
    expect(ids(other.appointments)).toEqual(ids(merged.appointments));
  });

  it("lo que solo cambió uno queda como él lo dejó", () => {
    const phone = actions.saveClient(base, { ...client("c1"), phone: "600 111 222" });
    const laptop = actions.setAppointmentDone(base, "a1", true);
    const merged = mergeAgenda(base, phone, laptop);
    expect(merged.clients.find((item) => item.id === "c1")?.phone).toBe("600 111 222");
    expect(merged.appointments[0].done).toBe(true);
  });

  it("si los dos cambiaron la misma ficha, se mira dato a dato; en el mismo dato vale el de este dispositivo", () => {
    const phone = actions.saveClient(base, { ...client("c1"), phone: "600 111 222", notes: "nota del móvil" });
    const laptop = actions.saveClient(base, { ...client("c1"), email: "bar@ejemplo.es", notes: "nota del ordenador" });
    const merged = mergeAgenda(base, phone, laptop).clients.find((item) => item.id === "c1");
    expect(merged).toMatchObject({ phone: "600 111 222", email: "bar@ejemplo.es", notes: "nota del móvil" });
  });

  it("lo borrado en un dispositivo se borra en el otro", () => {
    const phone = actions.deleteAppointment(base, "a1");
    const laptop = actions.deleteClient(base, "c2");
    const merged = mergeAgenda(base, phone, laptop);
    expect(merged.appointments).toEqual([]);
    expect(ids(merged.clients)).toEqual(["c1"]);
    expect(ids(merged.installations)).toEqual(["i1"]);
    expect(mergeAgenda(base, laptop, phone)).toEqual({ ...merged, clients: merged.clients, installations: merged.installations });
  });

  it("si uno borró lo que el otro cambió, se conserva", () => {
    const phone = actions.saveAppointment(base, { ...appointment("a1", { clientId: "c1", installationId: "i1" }), date: "2027-02-01" });
    const laptop = actions.deleteAppointment(base, "a1");
    expect(mergeAgenda(base, phone, laptop).appointments[0].date).toBe("2027-02-01");
    expect(mergeAgenda(base, laptop, phone).appointments[0].date).toBe("2027-02-01");
  });

  it("una inspección apuntada en cada dispositivo: quedan las dos", () => {
    const phone = actions.addInspection(base, "i1", inspection("s-movil", "2026-05-05"));
    const laptop = actions.addInspection(actions.saveInstallation(base, installation("i1", "c1", { powerKw: 35 })), "i1", inspection("s-ordenador", "2021-05-05"));
    const merged = mergeAgenda(base, phone, laptop).installations.find((item) => item.id === "i1");
    expect(ids(merged?.inspections ?? [])).toEqual(["s-movil", "s-ordenador"]);
    expect(merged?.powerKw).toBe(35);
  });

  it("borrar una inspección en uno y cambiar la potencia en otro: las dos cosas", () => {
    const withInspection = actions.addInspection(base, "i1", inspection("s1"));
    const phone = actions.deleteInspection(withInspection, "i1", "s1");
    const laptop = actions.saveInstallation(withInspection, { ...withInspection.installations[0], powerKw: 50 });
    const merged = mergeAgenda(withInspection, phone, laptop).installations.find((item) => item.id === "i1");
    expect(merged?.inspections).toEqual([]);
    expect(merged?.powerKw).toBe(50);
  });

  it("un cliente borrado en un dispositivo vuelve si en el otro se le añadió una instalación", () => {
    const phone = actions.saveInstallation(base, installation("i-nueva", "c2"));
    const laptop = actions.deleteClient(base, "c2");
    const merged = mergeAgenda(base, phone, laptop);
    expect(ids(merged.clients)).toEqual(["c1", "c2"]);
    // La instalación que no se tocó se borra con el cliente; la nueva se queda
    expect(ids(merged.installations)).toEqual(["i-nueva", "i1"]);
    const reversed = mergeAgenda(base, laptop, phone);
    expect(ids(reversed.clients)).toEqual(["c1", "c2"]);
    expect(ids(reversed.installations)).toEqual(["i-nueva", "i1"]);
  });

  it("las citas de un cliente borrado en el otro dispositivo se quedan sin cliente", () => {
    const phone = actions.saveAppointment(base, appointment("a-nueva", { clientId: "c2", installationId: "i2" }));
    const laptop = actions.deleteClient(base, "c2");
    const merged = mergeAgenda(base, phone, laptop);
    expect(merged.appointments.find((item) => item.id === "a-nueva")).toMatchObject({ clientId: null, installationId: null });
    expect(ids(merged.clients)).toEqual(["c1"]);
  });

  it("los ajustes se juntan dato a dato", () => {
    const phone = { ...base, settings: { ...base.settings, noticeMonths: 6 } };
    const laptop = { ...base, settings: { ...base.settings, emailNotices: true } };
    expect(mergeAgenda(base, phone, laptop).settings).toEqual({ noticeMonths: 6, emailNotices: true });
  });

  it("sin versión común se suman las dos y, si una ficha está en ambas, vale la de la cuenta", () => {
    const phone = agenda({ clients: [client("c1", "Bar (móvil)"), client("c-movil")], appointments: [appointment("a-movil")], settings: { noticeMonths: 6, emailNotices: false } });
    const account = agenda({ clients: [client("c1", "Bar (cuenta)"), client("c-cuenta")], installations: [installation("i1", "c1")], settings: { noticeMonths: 1, emailNotices: true } });
    const merged = mergeAgenda(null, phone, account);
    expect(ids(merged.clients)).toEqual(["c-cuenta", "c-movil", "c1"]);
    expect(merged.clients.find((item) => item.id === "c1")?.name).toBe("Bar (cuenta)");
    expect(ids(merged.installations)).toEqual(["i1"]);
    expect(ids(merged.appointments)).toEqual(["a-movil"]);
    expect(merged.settings).toEqual({ noticeMonths: 1, emailNotices: true });
  });

  it("no cambia nada de lo que recibe", () => {
    const phone = actions.saveAppointment(base, appointment("a-movil"));
    const laptop = actions.deleteClient(base, "c2");
    const copies = [base, phone, laptop].map((item) => JSON.stringify(item));
    mergeAgenda(base, phone, laptop);
    expect([base, phone, laptop].map((item) => JSON.stringify(item))).toEqual(copies);
  });
});
