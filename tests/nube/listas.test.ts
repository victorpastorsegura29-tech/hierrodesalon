import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyReport, parseReports, REPORTS_STORAGE_KEY, type TestReport } from "@/lib/acta/acta";
import { reportsAdapter } from "@/lib/acta/nube";
import { storedUser } from "@/lib/cuentas/sesion-local";
import { downloadsThatFit, isoAt, NEVER, planListSync, type ListPlan } from "@/lib/nube/fusion";
import { LIST_SYNC_EVENT, listChanges, listOwner, noteDeletion, syncList, type ListAdapter } from "@/lib/nube/listas";
import { createTestDatabase, type TestDatabase } from "../base/base";
import { createDevice, testCloud, type Device, type TestCloud } from "./entorno";

// Fechas ya pasadas: un borrado de «ahora» es siempre posterior
const T1 = "2026-12-10T08:00:00.000Z";
const T2 = "2026-12-10T09:00:00.000Z";
const T3 = "2026-12-10T10:00:00.000Z";
const EMPTY: ListPlan = { download: [], upload: [], removeLocal: [], removeRemote: [], forget: [] };

describe("poner de acuerdo una lista con la cuenta: qué hay que hacer", () => {
  it("sin nada en ningún sitio no hay nada que hacer", () => {
    expect(planListSync([], {}, [])).toEqual(EMPTY);
  });

  it("sube lo que solo está aquí, salvo lo que nunca se ha tocado", () => {
    const plan = planListSync(
      [
        { id: "a", at: T1 },
        { id: "nueva-en-blanco", at: NEVER },
      ],
      {},
      [],
    );
    expect(plan).toEqual({ ...EMPTY, upload: ["a"] });
  });

  it("baja lo que solo está en la cuenta, salvo lo que allí está borrado", () => {
    const plan = planListSync([], {}, [
      { id: "a", at: T1, deleted: false },
      { id: "b", at: T1, deleted: true },
    ]);
    expect(plan).toEqual({ ...EMPTY, download: ["a"] });
  });

  it("si está en los dos sitios gana el cambio más nuevo y, si son iguales, no hace nada", () => {
    const plan = planListSync(
      [
        { id: "viejo-aqui", at: T1 },
        { id: "nuevo-aqui", at: T3 },
        { id: "igual", at: T2 },
      ],
      {},
      [
        { id: "viejo-aqui", at: T2, deleted: false },
        { id: "nuevo-aqui", at: T2, deleted: false },
        { id: "igual", at: T2, deleted: false },
      ],
    );
    expect(plan).toEqual({ ...EMPTY, download: ["viejo-aqui"], upload: ["nuevo-aqui"] });
  });

  it("lo borrado en otro aparato se quita de este, salvo que aquí se cambiara después", () => {
    const plan = planListSync(
      [
        { id: "borrado-despues", at: T1 },
        { id: "borrado-a-la-vez", at: T2 },
        { id: "cambiado-despues", at: T3 },
      ],
      {},
      [
        { id: "borrado-despues", at: T2, deleted: true },
        { id: "borrado-a-la-vez", at: T2, deleted: true },
        { id: "cambiado-despues", at: T2, deleted: true },
      ],
    );
    expect(plan).toEqual({ ...EMPTY, removeLocal: ["borrado-despues", "borrado-a-la-vez"], upload: ["cambiado-despues"] });
  });

  it("lo borrado aquí se borra de la cuenta, salvo que allí se cambiara después", () => {
    const plan = planListSync([], { a: T2, b: T2, c: T2, d: T2 }, [
      { id: "a", at: T1, deleted: false },
      { id: "b", at: T3, deleted: false },
      { id: "c", at: T1, deleted: true },
    ]);
    expect(plan.removeRemote).toEqual([{ id: "a", at: T2 }]);
    // «b» se cambió en otro aparato después de borrarlo aquí: vuelve
    expect(plan.download).toEqual(["b"]);
    // «c» ya estaba borrado allí y «d» nunca llegó a la cuenta: no hay nada que recordar
    expect([...plan.forget].sort()).toEqual(["b", "c", "d"]);
    expect(plan.upload).toEqual([]);
    expect(plan.removeLocal).toEqual([]);
  });

  it("si algo borrado vuelve a estar en la lista, el borrado se olvida", () => {
    const plan = planListSync([{ id: "a", at: T3 }], { a: T2 }, [{ id: "a", at: T1, deleted: false }]);
    expect(plan).toEqual({ ...EMPTY, upload: ["a"], forget: ["a"] });
  });

  it("de lo nuevo, solo baja lo más reciente", () => {
    const local = [
      { id: "l1", at: T3 },
      { id: "l2", at: T1 },
    ];
    const remote = [
      { id: "r1", at: T2, deleted: false },
      { id: "r2", at: "2026-12-09T08:00:00.000Z", deleted: false },
    ];
    const plan = planListSync(local, {}, remote);
    expect(plan.download).toEqual(["r1", "r2"]);
    expect(downloadsThatFit(plan, local, remote, 10)).toEqual(["r1", "r2"]);
    // Con un máximo de 3: l1, r1 y l2 son más recientes que r2
    expect(downloadsThatFit(plan, local, remote, 3)).toEqual(["r1"]);
    expect(downloadsThatFit(plan, local, remote, 1)).toEqual([]);
    expect(downloadsThatFit(EMPTY, local, remote, 10)).toEqual([]);
  });

  it("lo que ya está aquí se pone al día aunque sea de lo más antiguo", () => {
    const local = [
      { id: "l1", at: T3 },
      { id: "l2", at: T3 },
      { id: "vieja", at: T1 },
    ];
    const remote = [
      { id: "vieja", at: T2, deleted: false },
      { id: "nueva", at: T2, deleted: false },
    ];
    // Si no se bajara, al cambiarla aquí se pisaría en la cuenta lo que se hizo en otro aparato
    expect(downloadsThatFit(planListSync(local, {}, remote), local, remote, 2)).toEqual(["vieja"]);
  });

  it("pone las fechas en un solo formato para compararlas", () => {
    expect(isoAt("2026-12-10T09:00:00+01:00")).toBe(T1);
    expect(isoAt("2026-12-10T08:00:00Z")).toBe(T1);
    expect(isoAt("no es una fecha")).toBe(NEVER);
    expect(isoAt("")).toBe(NEVER);
  });
});

/** Un acta con nombre y fecha de último cambio. */
function report(id: string, title: string, at: string, projectId: string | null = null): TestReport {
  return { ...emptyReport("2026-12-17"), id, title, projectId, updatedAt: at };
}

describe("actas guardadas en la cuenta y en varios aparatos", () => {
  let database: TestDatabase;
  let phone: Device;
  let laptop: Device;
  let cloud: TestCloud;
  let userId: string;
  let count = 0;

  const adapter = reportsAdapter;
  const always = { canStore: () => true };
  const list = (device: Device) => parseReports(device.storage.getItem(REPORTS_STORAGE_KEY));
  const titles = (device: Device) => list(device).map((item) => item.title);
  const save = (device: Device, ...reports: TestReport[]) => {
    const rest = list(device).filter((item) => !reports.some((added) => added.id === item.id));
    device.storage.setItem(REPORTS_STORAGE_KEY, JSON.stringify([...reports, ...rest]));
  };
  const remove = (device: Device, id: string) => {
    device.use();
    const gone = list(device).find((item) => item.id === id);
    device.storage.setItem(REPORTS_STORAGE_KEY, JSON.stringify(list(device).filter((item) => item.id !== id)));
    noteDeletion("acta", id, gone?.updatedAt);
  };
  const sync = (device: Device, options: Partial<Parameters<typeof syncList<TestReport>>[1]> = {}) => {
    device.use();
    return syncList(adapter, { api: cloud.api, ...always, ...options });
  };
  const rows = (id = userId) =>
    database.admin<{ id: string; deleted: boolean; project_id: string | null; data: { title?: string } }>(
      "select id, deleted, project_id, data from public.user_docs where user_id = $1 and kind = 'acta' order by id",
      [id],
    );
  const makePro = (id = userId) => database.admin("update public.profiles set plan = 'pro' where id = $1", [id]);

  beforeAll(async () => {
    database = await createTestDatabase();
  }, 120_000);

  beforeEach(async () => {
    count += 1;
    userId = await database.createUser(`actas${count}@ejemplo.es`);
    await makePro();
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

  it("sin entrar en la cuenta no hace nada", async () => {
    phone.signOut();
    save(phone, report("acta-1", "Bar", T1));
    expect(await sync(phone)).toMatchObject({ status: "guest", uploaded: 0, changed: false });
    expect(cloud.calls).toEqual([]);
    expect(titles(phone)).toEqual(["Bar"]);
    expect(listOwner("acta")).toBeNull();
  });

  it("lo que se hace en el móvil aparece en el portátil", async () => {
    save(phone, report("acta-1", "Bar", T1), report("acta-2", "Piso", T2));
    expect(await sync(phone)).toMatchObject({ status: "synced", uploaded: 2, downloaded: 0, changed: false, localOnly: [], refused: [] });
    expect((await rows()).map((row) => row.data.title)).toEqual(["Bar", "Piso"]);

    laptop.use();
    const heard: unknown[] = [];
    window.addEventListener(LIST_SYNC_EVENT, (event) => heard.push((event as CustomEvent).detail));
    expect(await sync(laptop)).toMatchObject({ status: "synced", uploaded: 0, downloaded: 2, changed: true });
    // La más reciente, primero; y la herramienta abierta se entera
    expect(titles(laptop)).toEqual(["Piso", "Bar"]);
    expect(heard).toEqual([{ kind: "acta", updated: ["acta-1", "acta-2"], removed: [] }]);
    expect(list(laptop)[0]).toEqual(list(phone).find((item) => item.id === "acta-2"));

    // Otra vuelta sin cambios no toca nada
    cloud.calls.length = 0;
    expect(await sync(laptop)).toMatchObject({ status: "synced", uploaded: 0, downloaded: 0, changed: false });
    expect(cloud.calls).toEqual(["docs_manifest"]);
  });

  it("gana el cambio más nuevo, se haga donde se haga", async () => {
    save(phone, report("acta-1", "Bar", T1));
    await sync(phone);
    await sync(laptop);

    save(laptop, report("acta-1", "Bar (portátil)", T3));
    save(phone, report("acta-1", "Bar (móvil, antes)", T2));
    expect(await sync(laptop)).toMatchObject({ uploaded: 1 });
    // El cambio del móvil es anterior: pierde y se queda con el del portátil
    expect(await sync(phone)).toMatchObject({ uploaded: 0, downloaded: 1, changed: true });
    expect(titles(phone)).toEqual(["Bar (portátil)"]);
    expect((await rows()).map((row) => row.data.title)).toEqual(["Bar (portátil)"]);
  });

  it("un acta nueva sin tocar no se sube", async () => {
    save(phone, emptyReport("2026-12-17"));
    expect(await sync(phone)).toMatchObject({ status: "synced", uploaded: 0 });
    expect(await rows()).toEqual([]);
    expect(list(phone)).toHaveLength(1);
  });

  it("lo que se borra en un aparato desaparece de los demás", async () => {
    save(phone, report("acta-1", "Bar", T1), report("acta-2", "Piso", T2));
    await sync(phone);
    await sync(laptop);

    remove(phone, "acta-1");
    expect(await sync(phone)).toMatchObject({ status: "synced", changed: false });
    expect((await rows()).map((row) => [row.id, row.deleted])).toEqual([
      ["acta-1", true],
      ["acta-2", false],
    ]);
    laptop.use();
    const heard: unknown[] = [];
    window.addEventListener(LIST_SYNC_EVENT, (event) => heard.push((event as CustomEvent).detail));
    expect(await sync(laptop)).toMatchObject({ changed: true, downloaded: 0 });
    expect(heard).toEqual([{ kind: "acta", updated: [], removed: ["acta-1"] }]);
    expect(titles(laptop)).toEqual(["Piso"]);
    // Y no vuelve a aparecer ni a borrarse otra vez
    cloud.calls.length = 0;
    await sync(phone);
    await sync(laptop);
    expect(cloud.calls).toEqual(["docs_manifest", "docs_manifest"]);
    expect(titles(phone)).toEqual(["Piso"]);
  });

  it("lo que se borra mientras se habla con la cuenta no vuelve y el borrado llega a la cuenta", async () => {
    save(phone, report("acta-1", "Bar", T1), report("acta-2", "Piso", T2));
    await sync(phone);
    await sync(laptop);
    // En el portátil se cambia el acta 1: el móvil la tendrá que bajar
    save(laptop, report("acta-1", "Bar (portátil)", T3));
    await sync(laptop);

    // Justo mientras el móvil pregunta a la cuenta, se borran las dos actas en el móvil
    phone.use();
    const slow = {
      ...cloud.api,
      manifest: async (kind: Parameters<typeof cloud.api.manifest>[0]) => {
        const answer = await cloud.api.manifest(kind);
        remove(phone, "acta-1");
        remove(phone, "acta-2");
        return answer;
      },
    };
    await syncList(adapter, { api: slow, ...always });
    // No vuelve a aparecer lo que se acaba de borrar
    expect(titles(phone)).toEqual([]);
    // Y en la siguiente vuelta el borrado llega a la cuenta y al portátil
    await sync(phone);
    expect((await rows()).map((row) => [row.id, row.deleted])).toEqual([
      ["acta-1", true],
      ["acta-2", true],
    ]);
    await sync(laptop);
    expect(titles(laptop)).toEqual([]);
  });

  it("si se cambió en otro aparato después de borrarla aquí, vuelve", async () => {
    save(phone, report("acta-1", "Bar", T1));
    await sync(phone);
    await sync(laptop);

    remove(phone, "acta-1");
    const later = new Date(Date.now() + 60_000).toISOString();
    save(laptop, report("acta-1", "Bar (seguí en el portátil)", later));
    await sync(laptop);
    expect(await sync(phone)).toMatchObject({ downloaded: 1, changed: true });
    expect(titles(phone)).toEqual(["Bar (seguí en el portátil)"]);
    expect((await rows())[0].deleted).toBe(false);
  });

  it("lo borrado sin haber entrado nunca en la cuenta no se apunta", () => {
    phone.signOut();
    save(phone, report("acta-1", "Bar", T1));
    remove(phone, "acta-1");
    expect(phone.storage.getItem("instalacalc:nube:acta:v1")).toBeNull();
  });

  it("sin Pro se quedan en el aparato, salvo las de un proyecto con el expediente pagado", async () => {
    await database.admin("update public.profiles set plan = 'free' where id = $1", [userId]);
    const key = "a".repeat(64);
    await cloud.api.put("proyecto", "proyecto-pagado", { name: "Pagado" }, T1, { docKey: key });
    await cloud.api.put("proyecto", "proyecto-gratis", { name: "Gratis" }, T1, { docKey: "b".repeat(64) });
    await database.admin("insert into public.document_uses (user_id, doc_key, source) values ($1, $2, 'pack')", [userId, key]);

    save(phone, report("acta-1", "Suelta", T1), report("acta-2", "Del pagado", T2, "proyecto-pagado"), report("acta-3", "Del gratis", T3, "proyecto-gratis"));
    const paid = new Set(["proyecto-pagado"]);
    // La web ya sabe qué no puede guardar y ni lo intenta
    cloud.calls.length = 0;
    const careful = await sync(phone, { canStore: (item) => item.projectId !== null && paid.has(item.projectId) });
    expect(careful).toMatchObject({ status: "synced", uploaded: 1, refused: [] });
    expect([...careful.localOnly].sort()).toEqual(["acta-1", "acta-3"]);
    expect(cloud.calls.filter((call) => call === "doc_put")).toHaveLength(1);
    expect((await rows()).map((row) => [row.id, row.project_id])).toEqual([["acta-2", "proyecto-pagado"]]);

    // Y aunque lo intentara, la base no la deja
    const pushy = await sync(phone);
    expect(pushy).toMatchObject({ status: "synced", uploaded: 0, refused: [] });
    expect([...pushy.localOnly].sort()).toEqual(["acta-1", "acta-3"]);
    expect(await rows()).toHaveLength(1);
    expect(titles(phone)).toHaveLength(3);

    // En el otro aparato solo aparece la del proyecto pagado
    await sync(laptop, { canStore: () => false });
    expect(titles(laptop)).toEqual(["Del pagado"]);
  });

  it("si deja de ser Pro no pierde lo guardado, pero lo nuevo ya no se sube", async () => {
    save(phone, report("acta-1", "Bar", T1));
    await sync(phone);
    await database.admin("update public.profiles set plan = 'free' where id = $1", [userId]);

    expect(await sync(laptop, { canStore: () => false })).toMatchObject({ downloaded: 1 });
    expect(titles(laptop)).toEqual(["Bar"]);
    save(laptop, report("acta-1", "Bar (cambiada sin Pro)", T3));
    expect(await sync(laptop)).toMatchObject({ uploaded: 0, localOnly: ["acta-1"] });
    expect((await rows())[0].data.title).toBe("Bar");
    expect(titles(laptop)).toEqual(["Bar (cambiada sin Pro)"]);
  });

  it("sin conexión no pierde nada y lo sube al volver", async () => {
    save(phone, report("acta-1", "Bar", T1));
    cloud.setOnline(false);
    expect(await sync(phone)).toMatchObject({ status: "offline", uploaded: 0, changed: false });
    expect(titles(phone)).toEqual(["Bar"]);
    remove(phone, "acta-inexistente");
    cloud.setOnline(true);
    expect(await sync(phone)).toMatchObject({ status: "synced", uploaded: 1 });
    expect(await rows()).toHaveLength(1);
  });

  it("si la cuenta falla lo dice y no rompe la lista", async () => {
    save(phone, report("acta-1", "Bar", T1));
    const broken = { ...cloud.api, manifest: () => Promise.reject(new Error("fallo")) };
    expect(await sync(phone, { api: broken })).toMatchObject({ status: "error" });
    expect(titles(phone)).toEqual(["Bar"]);
  });

  it("la lista de otra cuenta no se mezcla sola", async () => {
    save(phone, report("acta-1", "De la primera cuenta", T1));
    await sync(phone);
    remove(phone, "acta-0");

    const other = await database.createUser(`otra${count}@ejemplo.es`);
    await makePro(other);
    phone.signOut();
    phone.signIn(other);
    expect(await sync(phone)).toMatchObject({ status: "other-account", uploaded: 0 });
    expect(await rows(other)).toEqual([]);
    expect(titles(phone)).toEqual(["De la primera cuenta"]);

    // Si la persona lo pide, lo que hay en el aparato pasa a ser de la cuenta que ha entrado
    expect(await sync(phone, { adopt: true })).toMatchObject({ status: "synced", uploaded: 1 });
    expect((await rows(other)).map((row) => row.data.title)).toEqual(["De la primera cuenta"]);
    expect(listOwner("acta")).toBe(other);
    // Y a la primera cuenta no se le ha borrado nada
    expect((await rows()).map((row) => row.deleted)).toEqual([false]);
  });

  it("lo que llega mal de la cuenta se ignora", async () => {
    await cloud.api.put("acta", "acta-rota", { title: 7 }, T1);
    await cloud.api.put("acta", "acta-otro-id", { ...report("acta-distinta", "Con otro id", T1) }, T1);
    await cloud.api.put("acta", "acta-1", report("acta-1", "Buena", T2), T2);
    expect(await sync(phone)).toMatchObject({ status: "synced", downloaded: 1, changed: true });
    expect(titles(phone)).toEqual(["Buena"]);
  });

  it("si el aparato está lleno no da por bajado lo que no ha podido guardar", async () => {
    await cloud.api.put("acta", "acta-1", report("acta-1", "Bar", T1), T1);
    phone.use();
    phone.storage.full = true;
    expect(await sync(phone)).toMatchObject({ status: "synced", changed: false, downloaded: 0 });
    phone.storage.full = false;
    expect(await sync(phone)).toMatchObject({ changed: true, downloaded: 1 });
    expect(titles(phone)).toEqual(["Bar"]);
  });

  it("lo que se guarda en el aparato mientras se habla con la cuenta no se pierde", async () => {
    await cloud.api.put("acta", "acta-1", report("acta-1", "De otro aparato", T1), T1);
    await cloud.api.put("acta", "acta-2", report("acta-2", "También de otro", T1), T1);
    const slow = {
      ...cloud.api,
      get: async (...args: Parameters<typeof cloud.api.get>) => {
        const docs = await cloud.api.get(...args);
        // Justo ahora la herramienta abierta guarda un acta nueva y cambia otra que se estaba bajando
        save(phone, report("acta-3", "Recién escrita", T3), report("acta-2", "Cambiada aquí a la vez", T3));
        return docs;
      },
    };
    expect(await sync(phone, { api: slow })).toMatchObject({ status: "synced", downloaded: 1, changed: true });
    expect([...titles(phone)].sort()).toEqual(["Cambiada aquí a la vez", "De otro aparato", "Recién escrita"]);
    // En la siguiente vuelta sube lo que se escribió entre medias
    expect(await sync(phone)).toMatchObject({ uploaded: 2 });
  });

  it("no baja más del máximo", async () => {
    const small: ListAdapter<TestReport> = { ...adapter, maxDownloads: 2 };
    await cloud.api.put("acta", "acta-1", report("acta-1", "Vieja", T1), T1);
    await cloud.api.put("acta", "acta-2", report("acta-2", "Media", T2), T2);
    await cloud.api.put("acta", "acta-3", report("acta-3", "Nueva", T3), T3);
    phone.use();
    expect(await syncList(small, { api: cloud.api, ...always })).toMatchObject({ downloaded: 2 });
    expect(titles(phone)).toEqual(["Nueva", "Media"]);
    // Y no borra de la cuenta la que no ha cabido
    await syncList(small, { api: cloud.api, ...always });
    expect((await rows()).map((row) => row.deleted)).toEqual([false, false, false]);
  });

  it("al bajar algo nuevo no quita del aparato lo más antiguo, que puede no estar en la cuenta", async () => {
    const small: ListAdapter<TestReport> = { ...adapter, maxDownloads: 2 };
    save(phone, report("acta-1", "Solo aquí, la más vieja", T1), report("acta-2", "Solo aquí", T2));
    await cloud.api.put("acta", "acta-3", report("acta-3", "De otro aparato", T3), T3);
    phone.use();
    // Plan gratis: lo de aquí no se guarda en la cuenta
    expect(await syncList(small, { api: cloud.api, canStore: () => false })).toMatchObject({ downloaded: 1, localOnly: ["acta-1", "acta-2"] });
    expect(titles(phone)).toEqual(["De otro aparato", "Solo aquí", "Solo aquí, la más vieja"]);
  });

  it("si sale de la cuenta a mitad, no escribe nada", async () => {
    await cloud.api.put("acta", "acta-1", report("acta-1", "Bar", T1), T1);
    const leaving = {
      ...cloud.api,
      get: async (...args: Parameters<typeof cloud.api.get>) => {
        const docs = await cloud.api.get(...args);
        phone.signOut();
        return docs;
      },
    };
    expect(await sync(phone, { api: leaving })).toMatchObject({ status: "guest", changed: false });
    expect(titles(phone)).toEqual([]);
  });
});

describe("lo que cambia la lista desde otra pestaña", () => {
  const at = (id: string, updatedAt: string): TestReport => ({ ...emptyReport("2026-12-10"), id, updatedAt });
  const text = (...items: TestReport[]) => JSON.stringify(items);

  it("dice lo nuevo, lo más reciente y lo borrado; reordenar no cuenta", () => {
    const before = text(at("acta-1", T1), at("acta-2", T2), at("acta-3", T1));
    expect(listChanges(reportsAdapter, before, text(at("acta-4", T1), at("acta-1", T3), at("acta-2", T2)))).toEqual({ kind: "acta", updated: ["acta-4", "acta-1"], removed: ["acta-3"] });
    expect(listChanges(reportsAdapter, before, text(at("acta-3", T1), at("acta-2", T2), at("acta-1", T1)))).toBeNull();
    expect(listChanges(reportsAdapter, null, text(at("acta-1", T1)))).toEqual({ kind: "acta", updated: ["acta-1"], removed: [] });
  });
});
