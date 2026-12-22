import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as actions from "@/lib/agenda/acciones";
import { loadAgenda, saveAgenda, STORAGE_KEY } from "@/lib/agenda/almacen";
import { AGENDA_SYNC_EVENT, AGENDA_SYNC_KEY, agendaOwner, forgetAgendaBase, syncAgenda } from "@/lib/agenda/nube";
import { emptyAgenda, type AgendaData, type Appointment, type Client } from "@/lib/agenda/tipos";
import { storedUser } from "@/lib/cuentas/sesion-local";
import type { CloudApi } from "@/lib/nube/api";
import { createTestDatabase, type TestDatabase } from "../base/base";
import { createDevice, testCloud, type Device, type TestCloud } from "../nube/entorno";

const client = (id: string, name = `Cliente ${id}`): Client => ({ id, name, phone: "", email: "", idNumber: "", address: "", postalCode: "", town: "", province: "", notes: "", createdAt: "2026-01-10" });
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

describe("la agenda en el dispositivo y en la cuenta", () => {
  let database: TestDatabase;
  let phone: Device;
  let laptop: Device;
  let cloud: TestCloud;
  let userId: string;
  let count = 0;

  const sync = (device: Device, options: { canStore?: boolean; adopt?: boolean; api?: CloudApi } = {}) => {
    device.use();
    return syncAgenda({ api: options.api ?? cloud.api, canStore: options.canStore ?? true, adopt: options.adopt });
  };
  const agendaOf = (device: Device): AgendaData => {
    device.use();
    return loadAgenda(localStorage).data;
  };
  const change = (device: Device, edit: (data: AgendaData) => AgendaData) => {
    device.use();
    saveAgenda(localStorage, edit(loadAgenda(localStorage).data));
  };
  const names = (device: Device) => agendaOf(device).clients.map((item) => item.name).sort();
  const stored = async (id = userId) => (await database.admin<{ data: AgendaData; at: string }>("select data, public.iso_ms(client_updated_at) as at from public.user_docs where user_id = $1 and kind = 'agenda'", [id]))[0] ?? null;
  const newUser = async (plan: "free" | "pro") => {
    count += 1;
    const id = await database.createUser(`agenda${count}@ejemplo.es`);
    if (plan === "pro") await database.admin("update public.profiles set plan = 'pro' where id = $1", [id]);
    return id;
  };

  beforeAll(async () => {
    database = await createTestDatabase();
  }, 120_000);

  beforeEach(async () => {
    userId = await newUser("pro");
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

  it("sin entrar en la cuenta no se habla con ella", async () => {
    phone.signOut();
    change(phone, (data) => actions.saveClient(data, client("c1")));
    expect(await sync(phone)).toEqual({ status: "guest", changed: false });
    expect(cloud.calls).toEqual([]);
    expect(await stored()).toBeNull();
  });

  it("una agenda vacía no se guarda en la cuenta", async () => {
    expect(await sync(phone)).toEqual({ status: "synced", changed: false });
    expect(await stored()).toBeNull();
    expect(cloud.calls).toEqual(["docs_manifest"]);
  });

  it("lo apuntado en el móvil aparece en el ordenador", async () => {
    change(phone, (data) => actions.saveAppointment(actions.saveClient(data, client("c1", "Bar La Esquina")), appointment("a1", { clientId: "c1" })));
    expect(await sync(phone)).toEqual({ status: "synced", changed: false });
    expect((await stored())?.data.clients[0].name).toBe("Bar La Esquina");

    laptop.use();
    const heard = vi.fn();
    window.addEventListener(AGENDA_SYNC_EVENT, heard);
    expect(await sync(laptop)).toEqual({ status: "synced", changed: true });
    expect(heard).toHaveBeenCalledTimes(1);
    expect(agendaOf(laptop)).toEqual(agendaOf(phone));

    // Otra vuelta sin cambios no baja ni sube nada
    cloud.calls.length = 0;
    expect(await sync(laptop)).toEqual({ status: "synced", changed: false });
    expect(cloud.calls).toEqual(["docs_manifest"]);
  });

  it("cambios en los dos dispositivos a la vez: no se pierde ninguno", async () => {
    change(phone, (data) => actions.saveClient(actions.saveClient(data, client("c1", "Bar")), client("c2", "Marta")));
    await sync(phone);
    await sync(laptop);

    change(phone, (data) => actions.saveAppointment(data, appointment("a-movil")));
    change(laptop, (data) => actions.saveClient(actions.deleteClient(data, "c2"), { ...client("c1", "Bar"), phone: "600 111 222" }));
    expect((await sync(laptop)).status).toBe("synced");
    expect(await sync(phone)).toEqual({ status: "synced", changed: true });
    expect(await sync(laptop)).toEqual({ status: "synced", changed: true });

    for (const device of [phone, laptop]) {
      const data = agendaOf(device);
      expect(data.clients).toEqual([{ ...client("c1", "Bar"), phone: "600 111 222" }]);
      expect(data.appointments.map((item) => item.id)).toEqual(["a-movil"]);
    }
    expect((await stored())?.data).toEqual(agendaOf(phone));
  });

  it("el primer guardado de dos dispositivos a la vez: el segundo no pisa al primero", async () => {
    change(phone, (data) => actions.saveClient(data, client("c-movil", "Del móvil")));
    change(laptop, (data) => actions.saveClient(data, client("c-ordenador", "Del ordenador")));
    // El ordenador guarda justo después de que el móvil mire la cuenta y la vea vacía
    let slipped = false;
    const racing: CloudApi = {
      ...cloud.api,
      async put(...args) {
        if (!slipped) {
          slipped = true;
          await sync(laptop);
          phone.use();
        }
        return cloud.api.put(...args);
      },
    };
    expect(await sync(phone, { api: racing })).toEqual({ status: "synced", changed: true });
    expect(names(phone)).toEqual(["Del móvil", "Del ordenador"]);
    expect(await sync(laptop)).toEqual({ status: "synced", changed: true });
    expect(names(laptop)).toEqual(["Del móvil", "Del ordenador"]);
  });

  it("si otro dispositivo guarda mientras este sube, se junta y se reintenta", async () => {
    change(phone, (data) => actions.saveClient(data, client("c1", "Bar")));
    await sync(phone);
    await sync(laptop);
    change(phone, (data) => actions.saveClient(data, client("c2", "Marta")));
    change(laptop, (data) => actions.saveClient(data, client("c3", "Comunidad")));
    let slipped = false;
    const racing: CloudApi = {
      ...cloud.api,
      async put(...args) {
        if (!slipped) {
          slipped = true;
          await sync(laptop);
          phone.use();
        }
        return cloud.api.put(...args);
      },
    };
    expect(await sync(phone, { api: racing })).toEqual({ status: "synced", changed: true });
    expect(names(phone)).toEqual(["Bar", "Comunidad", "Marta"]);
    expect((await stored())?.data.clients.map((item) => item.name).sort()).toEqual(["Bar", "Comunidad", "Marta"]);
  });

  it("lo apuntado mientras se guarda no se pierde: se manda en la misma sincronización", async () => {
    change(phone, (data) => actions.saveClient(data, client("c1", "Bar")));
    let typed = false;
    const slow: CloudApi = {
      ...cloud.api,
      async put(...args) {
        const result = await cloud.api.put(...args);
        if (!typed) {
          typed = true;
          change(phone, (data) => actions.saveClient(data, client("c2", "Marta")));
        }
        return result;
      },
    };
    expect((await sync(phone, { api: slow })).status).toBe("synced");
    expect((await stored())?.data.clients.map((item) => item.name).sort()).toEqual(["Bar", "Marta"]);
  });

  it("lo apuntado en la página mientras se sube no borra lo que acaba de llegar de otro dispositivo", async () => {
    change(phone, (data) => actions.saveClient(data, client("c1", "Bar")));
    await sync(phone);
    await sync(laptop);
    change(laptop, (data) => actions.saveClient(data, client("c3", "Comunidad")));
    await sync(laptop);

    // La página de la agenda abierta en el móvil: guarda siempre a partir de lo que tiene en memoria
    phone.use();
    let page = loadAgenda(localStorage).data;
    window.addEventListener(AGENDA_SYNC_EVENT, () => (page = loadAgenda(localStorage).data));
    const typeInPage = (edit: (data: AgendaData) => AgendaData) => {
      page = edit(page);
      saveAgenda(localStorage, page);
    };
    typeInPage((data) => actions.saveClient(data, client("c2", "Marta")));

    let typed = false;
    const slow: CloudApi = {
      ...cloud.api,
      async put(...args) {
        if (!typed) {
          typed = true;
          // Se apunta otro cliente justo mientras se sube lo juntado
          typeInPage((data) => actions.saveClient(data, client("c4", "Taller")));
        }
        return cloud.api.put(...args);
      },
    };
    expect((await sync(phone, { api: slow })).status).toBe("synced");
    expect(names(phone)).toEqual(["Bar", "Comunidad", "Marta", "Taller"]);
    expect((await stored())?.data.clients.map((item) => item.name).sort()).toEqual(["Bar", "Comunidad", "Marta", "Taller"]);
  });

  it("sin conexión se queda en el dispositivo y se guarda al volver", async () => {
    change(phone, (data) => actions.saveClient(data, client("c1", "Bar")));
    cloud.setOnline(false);
    expect(await sync(phone)).toEqual({ status: "offline", changed: false });
    expect(names(phone)).toEqual(["Bar"]);
    cloud.setOnline(true);
    expect((await sync(phone)).status).toBe("synced");
    expect((await stored())?.data.clients).toHaveLength(1);
  });

  it("con el plan Gratis la agenda se queda en el dispositivo", async () => {
    const free = await newUser("free");
    phone.signIn(free);
    change(phone, (data) => actions.saveClient(data, client("c1", "Bar")));
    // Aunque la web creyera que puede, la cuenta lo rechaza
    expect(await sync(phone, { canStore: true })).toEqual({ status: "local", changed: false });
    expect(await sync(phone, { canStore: false })).toEqual({ status: "local", changed: false });
    expect(await stored(free)).toBeNull();
    expect(names(phone)).toEqual(["Bar"]);
  });

  it("al dejar Pro se sigue viendo lo guardado, y lo nuevo se queda en el dispositivo", async () => {
    change(phone, (data) => actions.saveClient(data, client("c1", "Bar")));
    await sync(phone);
    await database.admin("update public.profiles set plan = 'free' where id = $1", [userId]);
    // Un dispositivo nuevo todavía puede bajarla
    expect(await sync(laptop, { canStore: false })).toEqual({ status: "synced", changed: true });
    expect(names(laptop)).toEqual(["Bar"]);
    change(laptop, (data) => actions.saveClient(data, client("c2", "Marta")));
    expect(await sync(laptop, { canStore: false })).toEqual({ status: "local", changed: false });
    expect((await stored())?.data.clients).toHaveLength(1);
    // Al volver a Pro, sube
    await database.admin("update public.profiles set plan = 'pro' where id = $1", [userId]);
    expect((await sync(laptop)).status).toBe("synced");
    expect((await stored())?.data.clients).toHaveLength(2);
  });

  it("la agenda hecha sin cuenta pasa a la cuenta al entrar y se suma a la que ya había", async () => {
    change(phone, (data) => actions.saveClient(data, client("c1", "Bar")));
    await sync(phone);
    laptop.signOut();
    change(laptop, (data) => actions.saveClient(data, client("c9", "Apuntado sin cuenta")));
    laptop.signIn(userId);
    expect(await sync(laptop)).toEqual({ status: "synced", changed: true });
    expect(names(laptop)).toEqual(["Apuntado sin cuenta", "Bar"]);
    expect(agendaOwner()).toBe(userId);
    expect((await sync(phone)).changed).toBe(true);
    expect(names(phone)).toEqual(["Apuntado sin cuenta", "Bar"]);
  });

  it("la agenda de otra cuenta no se mezcla hasta que la persona lo pide", async () => {
    change(phone, (data) => actions.saveClient(data, client("c1", "Cliente de la primera cuenta")));
    await sync(phone);
    const other = await newUser("pro");
    phone.signIn(other);
    expect(await sync(phone)).toEqual({ status: "other-account", changed: false });
    expect(await stored(other)).toBeNull();
    expect(names(phone)).toEqual(["Cliente de la primera cuenta"]);
    // Al pedirlo, pasa a la cuenta nueva (y la primera conserva la suya)
    expect((await sync(phone, { adopt: true })).status).toBe("synced");
    expect((await stored(other))?.data.clients).toHaveLength(1);
    expect((await stored(userId))?.data.clients).toHaveLength(1);
    expect(agendaOwner()).toBe(other);
  });

  it("si la agenda del dispositivo está vacía, al entrar con otra cuenta se baja la suya sin preguntar", async () => {
    await sync(phone);
    const other = await newUser("pro");
    laptop.signIn(other);
    change(laptop, (data) => actions.saveClient(data, client("c5", "De la otra cuenta")));
    await sync(laptop);
    phone.signIn(other);
    expect(await sync(phone)).toEqual({ status: "synced", changed: true });
    expect(names(phone)).toEqual(["De la otra cuenta"]);
  });

  it("una agenda dañada en el dispositivo no borra la de la cuenta: se recupera de ella", async () => {
    change(phone, (data) => actions.saveClient(data, client("c1", "Bar")));
    await sync(phone);
    phone.storage.setItem(STORAGE_KEY, "{esto no es una agenda");
    expect(await sync(phone)).toEqual({ status: "synced", changed: true });
    expect((await stored())?.data.clients).toHaveLength(1);
    expect(names(phone)).toEqual(["Bar"]);
  });

  it("dañada y sin nada en la cuenta: no se toca", async () => {
    phone.storage.setItem(STORAGE_KEY, "{esto no es una agenda");
    expect(await sync(phone)).toEqual({ status: "error", changed: false });
    expect(phone.storage.getItem(STORAGE_KEY)).toBe("{esto no es una agenda");
    expect(await stored()).toBeNull();
  });

  it("si se sigue apuntando encima de una agenda dañada, lo nuevo se suma a la cuenta y no borra lo que había", async () => {
    change(phone, (data) => actions.saveClient(actions.saveClient(data, client("c1", "Bar")), client("c2", "Marta")));
    await sync(phone);
    // Se daña, la página lo detecta al abrir y la persona apunta un cliente encima (sin conexión)
    phone.storage.setItem(STORAGE_KEY, "{esto no es una agenda");
    phone.use();
    forgetAgendaBase();
    phone.storage.removeItem(STORAGE_KEY);
    change(phone, (data) => actions.saveClient(data, client("c3", "Apuntado después")));
    expect((await sync(phone)).status).toBe("synced");
    expect(names(phone)).toEqual(["Apuntado después", "Bar", "Marta"]);
    expect((await stored())?.data.clients).toHaveLength(3);
  });

  it("si la cuenta tiene algo que esta versión no sabe leer, no se toca nada", async () => {
    change(phone, (data) => actions.saveClient(data, client("c1", "Bar")));
    await sync(phone);
    await database.admin(`update public.user_docs set data = '{"version": 99}'::jsonb, client_updated_at = client_updated_at + interval '1 minute' where user_id = $1 and kind = 'agenda'`, [userId]);
    change(phone, (data) => actions.saveClient(data, client("c2", "Marta")));
    expect(await sync(phone)).toEqual({ status: "error", changed: false });
    expect(names(phone)).toEqual(["Bar", "Marta"]);
    expect((await stored())?.data).toEqual({ version: 99 });
  });

  it("si no cabe en el dispositivo la versión común, la próxima vez se suman sin perder nada", async () => {
    change(phone, (data) => actions.saveClient(data, client("c1", "Bar")));
    await sync(phone);
    await sync(laptop);
    laptop.storage.removeItem(AGENDA_SYNC_KEY);
    change(phone, (data) => actions.saveClient(data, client("c2", "Marta")));
    await sync(phone);
    change(laptop, (data) => actions.saveClient(data, client("c3", "Comunidad")));
    expect((await sync(laptop)).status).toBe("synced");
    expect(names(laptop)).toEqual(["Bar", "Comunidad", "Marta"]);
  });

  it("una agenda que pesa demasiado se queda en el dispositivo y lo dice", async () => {
    const notes = "x".repeat(1990);
    change(phone, () => ({ ...emptyAgenda(), clients: Array.from({ length: 1000 }, (_, index) => ({ ...client(`c${index}`), notes })) }));
    expect(await sync(phone)).toEqual({ status: "size", changed: false });
    expect(await stored()).toBeNull();
  });

  it("vaciar la agenda en un dispositivo la vacía en el otro", async () => {
    change(phone, (data) => actions.saveClient(data, client("c1", "Bar")));
    await sync(phone);
    await sync(laptop);
    change(laptop, (data) => actions.deleteClient(data, "c1"));
    expect((await sync(laptop)).status).toBe("synced");
    expect(await sync(phone)).toEqual({ status: "synced", changed: true });
    expect(agendaOf(phone).clients).toEqual([]);
  });
});
