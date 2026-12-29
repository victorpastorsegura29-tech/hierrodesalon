import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { addDays, addMonths, addYears } from "@/lib/agenda/fechas";
import { buildReminders, MAX_REMINDERS, REMINDERS_SYNC_KEY, syncReminders } from "@/lib/agenda/recordatorios";
import { emptyAgenda, type AgendaData, type Client, type Inspection, type Installation } from "@/lib/agenda/tipos";
import { storedUser } from "@/lib/cuentas/sesion-local";
import { createTestDatabase, type TestDatabase } from "../base/base";
import { createDevice, testCloud, type Device, type TestCloud } from "../nube/entorno";

const TODAY = "2026-12-17";

const client = (id: string, name = `Cliente ${id}`, phone = ""): Client => ({ id, name, phone, email: "", idNumber: "", address: "", postalCode: "", town: "", province: "", notes: "", createdAt: "2026-01-10" });
const installation = (id: string, clientId: string, extra: Partial<Installation> = {}): Installation => ({
  id,
  clientId,
  address: `Calle ${id}`,
  // Pública concurrencia: inspección inicial siempre y periódica cada 5 años (ITC-BT-05)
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
const inspection = (id: string, date: string, result: Inspection["result"] = "favorable"): Inspection => ({ id, date, result, body: "", notes: "" });

function agenda(extra: Partial<AgendaData> = {}): AgendaData {
  return { ...emptyAgenda(), settings: { noticeMonths: 3, emailNotices: true }, ...extra };
}

/** Certificado de hace 5 años menos `days` días: la primera periódica vence dentro de `days` días. */
const certificateDueIn = (days: number) => addYears(addDays(TODAY, days), -5);

describe("qué avisos por correo salen de la agenda", () => {
  it("ninguno si no están activados", () => {
    const data = agenda({ clients: [client("c1")], installations: [installation("i1", "c1", { certificateDate: certificateDueIn(200) })], settings: { noticeMonths: 3, emailNotices: false } });
    expect(buildReminders(data, TODAY)).toEqual([]);
  });

  it("inspección lejana: uno con la antelación elegida y otro 15 días antes", () => {
    const due = addDays(TODAY, 200);
    const data = agenda({ clients: [client("c1", "Bar La Esquina", "600 000 001")], installations: [installation("i1", "c1", { certificateDate: certificateDueIn(200), address: "Calle Mayor, 4" })] });
    expect(buildReminders(data, TODAY)).toEqual([
      {
        key: `insp:i1:${due}:1`,
        send_on: addMonths(due, -3),
        kind: "inspeccion",
        title: "Inspección periódica: Bar La Esquina",
        detail: "Calle Mayor, 4. La inspección periódica vence el 5 de julio de 2027. Teléfono: 600 000 001.",
      },
      expect.objectContaining({ key: `insp:i1:${due}:2`, send_on: addDays(due, -15), kind: "inspeccion" }),
    ]);
  });

  it("la antelación sale de los ajustes de la agenda y no cambia la clave del aviso", () => {
    const due = addDays(TODAY, 300);
    const base = agenda({ clients: [client("c1")], installations: [installation("i1", "c1", { certificateDate: certificateDueIn(300) })] });
    const six = buildReminders({ ...base, settings: { noticeMonths: 6, emailNotices: true } }, TODAY);
    const one = buildReminders({ ...base, settings: { noticeMonths: 1, emailNotices: true } }, TODAY);
    expect(six[0]).toMatchObject({ key: `insp:i1:${due}:1`, send_on: addMonths(due, -6) });
    expect(one.find((item) => item.key === `insp:i1:${due}:1`)?.send_on).toBe(addMonths(due, -1));
  });

  it("si la fecha del aviso ya pasó, sale en el siguiente envío; nunca dos el mismo día", () => {
    const soon = agenda({ clients: [client("c1")], installations: [installation("i1", "c1", { certificateDate: certificateDueIn(40) })] });
    expect(buildReminders(soon, TODAY).map((item) => item.send_on)).toEqual([TODAY, addDays(TODAY, 25)]);
    // Vence en 10 días: el de la antelación y el de 15 días caerían hoy los dos
    const verySoon = agenda({ clients: [client("c1")], installations: [installation("i1", "c1", { certificateDate: certificateDueIn(10) })] });
    expect(buildReminders(verySoon, TODAY).map((item) => item.send_on)).toEqual([TODAY]);
    // Vence hoy: todavía se avisa
    const dueToday = agenda({ clients: [client("c1")], installations: [installation("i1", "c1", { certificateDate: certificateDueIn(0) })] });
    expect(buildReminders(dueToday, TODAY)).toHaveLength(1);
  });

  it("el segundo aviso no se pierde si se abre la agenda el día que le toca (o después, antes del envío)", () => {
    const due = addDays(TODAY, 200);
    const data = agenda({ clients: [client("c1")], installations: [installation("i1", "c1", { certificateDate: certificateDueIn(200) })] });
    for (const day of [addDays(due, -15), addDays(due, -14)]) {
      expect(buildReminders(data, day).map(({ key, send_on }) => ({ key, send_on }))).toEqual([{ key: `insp:i1:${due}:2`, send_on: day }]);
    }
    const inspected = addDays(TODAY, -60);
    const deadline = addMonths(inspected, 6);
    const fixing = agenda({ clients: [client("c1")], installations: [installation("i1", "c1", { kind: "vivienda", inspections: [inspection("s1", inspected, "condicionada")] })] });
    expect(buildReminders(fixing, addDays(deadline, -7)).map((item) => item.key)).toEqual([`fix:i1:${deadline}:2`]);
    expect(buildReminders(fixing, addDays(deadline, -8)).map((item) => item.key)).toEqual([`fix:i1:${deadline}:1`, `fix:i1:${deadline}:2`]);
  });

  it("de lo ya vencido no se avisa por correo", () => {
    const data = agenda({ clients: [client("c1")], installations: [installation("i1", "c1", { certificateDate: certificateDueIn(-1) })] });
    expect(buildReminders(data, TODAY)).toEqual([]);
  });

  it("al apuntar la inspección hecha, los avisos pasan a la siguiente", () => {
    const before = agenda({ clients: [client("c1")], installations: [installation("i1", "c1", { certificateDate: certificateDueIn(20) })] });
    const done = { ...before, installations: [{ ...before.installations[0], inspections: [inspection("s1", TODAY)] }] };
    const next = addYears(TODAY, 5);
    expect(buildReminders(done, TODAY).map((item) => item.key)).toEqual([`insp:i1:${next}:1`, `insp:i1:${next}:2`]);
  });

  it("inspección condicionada: avisa 30 y 7 días antes de que acabe el plazo para corregir", () => {
    const inspected = addDays(TODAY, -60);
    const deadline = addMonths(inspected, 6);
    const data = agenda({ clients: [client("c1", "Marta Ruiz")], installations: [installation("i1", "c1", { inspections: [inspection("s1", inspected, "condicionada")] })] });
    const fixes = buildReminders(data, TODAY).filter((item) => item.kind === "subsanar");
    expect(fixes).toEqual([
      expect.objectContaining({ key: `fix:i1:${deadline}:1`, send_on: addDays(deadline, -30), title: "Corregir defectos: Marta Ruiz" }),
      expect.objectContaining({ key: `fix:i1:${deadline}:2`, send_on: addDays(deadline, -7) }),
    ]);
    expect(fixes[0].detail).toContain("El plazo para corregir los defectos de la inspección termina el");
  });

  it("las instalaciones sin inspección periódica o sin fecha no dan avisos", () => {
    const data = agenda({
      clients: [client("c1")],
      installations: [installation("casa", "c1", { kind: "vivienda" }), installation("sin-fecha", "c1", { certificateDate: null })],
    });
    expect(buildReminders(data, TODAY)).toEqual([]);
  });

  it("las claves valen para la cuenta aunque el identificador de la ficha sea raro", () => {
    const data = agenda({
      clients: [client("c1")],
      installations: [
        installation("ficha con espacios y ñ", "c1", { certificateDate: certificateDueIn(100) }),
        installation("otra ficha con espacios", "c1", { certificateDate: certificateDueIn(100) }),
        installation("x".repeat(200), "c1", { certificateDate: certificateDueIn(100) }),
      ],
    });
    const keys = buildReminders(data, TODAY).map((item) => item.key);
    expect(keys).toHaveLength(6);
    expect(new Set(keys).size).toBe(6);
    for (const key of keys) expect(key).toMatch(/^[A-Za-z0-9_.:-]{1,120}$/);
  });

  it("los textos caben en la cuenta y van en una línea", () => {
    const data = agenda({
      clients: [client("c1", `Nombre\nmuy ${"largo ".repeat(60)}`, "600 000 001")],
      installations: [installation("i1", "c1", { certificateDate: certificateDueIn(100), address: `Dirección ${"larguísima ".repeat(40)}` })],
    });
    for (const item of buildReminders(data, TODAY)) {
      expect(item.title.length).toBeLessThanOrEqual(200);
      expect(item.detail.length).toBeLessThanOrEqual(500);
      expect(item.title).not.toMatch(/\n/);
    }
  });

  it("salen ordenados por fecha y como mucho los que admite la cuenta", () => {
    const installations = Array.from({ length: 700 }, (_, index) => installation(`i${index}`, "c1", { certificateDate: certificateDueIn(100 + (index % 300)) }));
    const items = buildReminders(agenda({ clients: [client("c1")], installations }), TODAY);
    expect(items).toHaveLength(MAX_REMINDERS);
    expect(items.map((item) => item.send_on)).toEqual([...items.map((item) => item.send_on)].sort());
  });
});

describe("dejar los avisos en la cuenta", () => {
  let database: TestDatabase;
  let phone: Device;
  let laptop: Device;
  let cloud: TestCloud;
  let userId: string;
  let count = 0;
  let today = "";

  const dueIn = (days: number) => addYears(addDays(today, days), -5);
  const withNotices = (on: boolean, days = 100): AgendaData =>
    agenda({ clients: [client("c1", "Bar La Esquina")], installations: [installation("i1", "c1", { certificateDate: dueIn(days) })], settings: { noticeMonths: 3, emailNotices: on } });
  const send = (device: Device, data: AgendaData, canSend = true) => {
    device.use();
    return syncReminders({ api: cloud.api, data, today, canSend });
  };
  const saved = (id = userId) => database.admin<{ key: string; send_on: string; title: string }>("select key, send_on::text, title from public.reminders where user_id = $1 order by key", [id]);

  beforeAll(async () => {
    database = await createTestDatabase();
    today = (await database.admin<{ day: string }>("select public.madrid_today()::text as day"))[0].day;
  }, 120_000);

  beforeEach(async () => {
    count += 1;
    userId = await database.createUser(`recordatorios${count}@ejemplo.es`);
    await database.admin("update public.profiles set plan = 'pro' where id = $1", [userId]);
    phone = createDevice();
    laptop = createDevice();
    phone.signIn(userId);
    laptop.signIn(userId);
    cloud = testCloud(database, () => storedUser()?.id ?? null);
    phone.use();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("al activarlos quedan apuntados en la cuenta con su fecha", async () => {
    expect(await send(phone, withNotices(true))).toBe("synced");
    const due = addDays(today, 100);
    expect(await saved()).toEqual([
      { key: `insp:i1:${due}:1`, send_on: addMonths(due, -3), title: "Inspección periódica: Bar La Esquina" },
      { key: `insp:i1:${due}:2`, send_on: addDays(due, -15), title: "Inspección periódica: Bar La Esquina" },
    ]);
  });

  it("si la lista no ha cambiado no se vuelve a mandar", async () => {
    await send(phone, withNotices(true));
    cloud.calls.length = 0;
    expect(await send(phone, withNotices(true))).toBe("synced");
    expect(cloud.calls).toEqual([]);
    // Cambia la agenda: se manda la nueva
    expect(await send(phone, withNotices(true, 150))).toBe("synced");
    expect(cloud.calls).toEqual(["reminders_sync"]);
    expect((await saved()).map((row) => row.key)).toEqual([`insp:i1:${addDays(today, 150)}:1`, `insp:i1:${addDays(today, 150)}:2`]);
  });

  it("al desactivarlos en otro dispositivo se quitan de la cuenta", async () => {
    await send(phone, withNotices(true));
    expect(await saved()).toHaveLength(2);
    expect(await send(laptop, withNotices(false))).toBe("synced");
    expect(await saved()).toEqual([]);
  });

  it("con el plan Gratis no se apunta ninguno y lo dice", async () => {
    await database.admin("update public.profiles set plan = 'free' where id = $1", [userId]);
    expect(await send(phone, withNotices(true), false)).toBe("plan");
    expect(await saved()).toEqual([]);
    // Aunque la web creyera que puede, la cuenta lo rechaza
    expect(await send(laptop, withNotices(true), true)).toBe("plan");
    expect(await saved()).toEqual([]);
  });

  it("al dejar Pro, la próxima vez se quitan los que había", async () => {
    await send(phone, withNotices(true));
    await database.admin("update public.profiles set plan = 'free' where id = $1", [userId]);
    expect(await send(phone, withNotices(true), false)).toBe("plan");
    expect(await saved()).toEqual([]);
  });

  it("sin conexión o sin entrar no se apunta nada y se reintenta después", async () => {
    cloud.setOnline(false);
    expect(await send(phone, withNotices(true))).toBe("offline");
    expect(phone.storage.getItem(REMINDERS_SYNC_KEY)).toBeNull();
    cloud.setOnline(true);
    expect(await send(phone, withNotices(true))).toBe("synced");
    expect(await saved()).toHaveLength(2);
    phone.signOut();
    expect(await send(phone, withNotices(false))).toBe("guest");
    expect(await saved()).toHaveLength(2);
  });

  it("los avisos de una cuenta no se dan por sabidos en otra", async () => {
    await send(phone, withNotices(true));
    count += 1;
    const other = await database.createUser(`recordatorios${count}@ejemplo.es`);
    await database.admin("update public.profiles set plan = 'pro' where id = $1", [other]);
    phone.signIn(other);
    expect(await send(phone, withNotices(true))).toBe("synced");
    expect(await saved(other)).toHaveLength(2);
  });

  it("lo que apunta la web es lo que el servidor manda ese día", async () => {
    // Vence en 20 días: el primer aviso toca hoy
    await send(phone, withNotices(true, 20));
    const due = await database.admin<{ key: string; email: string; title: string }>("select key, email, title from public.due_reminders() where user_id = $1", [userId]);
    expect(due).toEqual([{ key: `insp:i1:${addDays(today, 20)}:1`, email: `recordatorios${count}@ejemplo.es`, title: "Inspección periódica: Bar La Esquina" }]);
  });
});
