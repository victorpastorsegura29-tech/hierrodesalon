import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { FREE_PROJECT_LIMIT, PACK_PROJECT_LIMIT } from "@/config/planes";
import { resetAccountStore } from "@/lib/cuentas/cuenta";
import { sha256Hex } from "@/lib/cuentas/limites";
import { storedUser } from "@/lib/cuentas/sesion-local";
import { DOSSIER_DRAFT_KEY, emptyDossier, exampleDossier, parseDossier } from "@/lib/documentos/expediente";
import { dossierIdentity } from "@/lib/documentos/huella";
import type { Dossier } from "@/lib/documentos/tipos";
import {
  createProject,
  deleteProject,
  fetchProject,
  placeInDocuments,
  projectsSnapshot,
  pushProject,
  readLink,
  refreshProjects,
  renameProject,
  resetProjectsStore,
  writeLink,
  type ProjectLink,
} from "@/lib/proyectos/almacen";
import { buildProject, isBlankDossier, parseProject, projectIdentity, siteLine, suggestProjectName } from "@/lib/proyectos/proyectos";
import { createTestDatabase, type TestDatabase } from "../base/base";
import { createDevice, testCloud, type Device, type TestCloud } from "../nube/entorno";

const DATE = "2026-12-17";

/** Un expediente de una obra concreta (cada número es una obra distinta). */
function work(number: number): Dossier {
  const dossier = emptyDossier(DATE);
  dossier.holder.name = `Cliente ${number}`;
  dossier.holder.idNumber = `0000000${number}T`;
  dossier.site.address = `Calle de la Obra, ${number}`;
  dossier.site.postalCode = "46001";
  dossier.site.town = "València";
  return dossier;
}

describe("proyectos: lo que se deduce del expediente", () => {
  it("propone un nombre y monta lo que se guarda", () => {
    const dossier = work(1);
    expect(suggestProjectName(dossier)).toBe("Cliente 1 · Calle de la Obra, 1");
    expect(siteLine(dossier)).toBe("Calle de la Obra, 1, 46001 València");
    const project = buildProject({ id: "proyecto-1", name: "  ", createdAt: "2026-12-17T08:00:00.000Z" }, dossier, "2026-12-17T09:00:00.000Z");
    expect(project.name).toBe("Cliente 1 · Calle de la Obra, 1");
    expect(project.client).toBe("Cliente 1");
    expect(project.address).toBe("Calle de la Obra, 1, 46001 València");
    expect(buildProject({ id: "p", name: "Reforma del bar", createdAt: "x" }, dossier, "y").name).toBe("Reforma del bar");
    expect(buildProject({ id: "p", name: "", createdAt: "x" }, emptyDossier(DATE), "y").name).toBe("Proyecto sin nombre");
  });

  it("se guarda y se lee sin perder nada del expediente", () => {
    const dossier = exampleDossier("premises", DATE);
    const project = buildProject({ id: "proyecto-1", name: "Local", createdAt: "2026-12-17T08:00:00.000Z" }, dossier, "2026-12-17T09:00:00.000Z");
    const read = parseProject(JSON.parse(JSON.stringify(project)));
    expect(read).toEqual(project);
    // A un expediente antiguo le pueden faltar datos nuevos: se completan
    expect(parseProject({ ...project, dossier: { version: 1, kind: "premises" } })?.dossier).toMatchObject({ kind: "premises", circuits: [] });
    // Lo que no es un expediente no se abre como si fuera uno vacío
    expect(parseProject({ ...project, dossier: { roto: true } })).toBeNull();
    expect(parseProject({ ...project, id: "con espacios" })).toBeNull();
    expect(parseProject(null)).toBeNull();
    expect(parseProject({ ...project, dossier: "texto" })).toBeNull();
  });

  it("los ejemplos no tienen huella; una obra de verdad sí", () => {
    expect(projectIdentity(exampleDossier("dwelling", DATE))).toBeNull();
    expect(projectIdentity(work(1))).toBe(dossierIdentity(work(1)));
  });

  it("sabe cuándo no hay nada que perder en el borrador", () => {
    expect(isBlankDossier(emptyDossier(DATE))).toBe(true);
    const withInstaller = emptyDossier(DATE);
    withInstaller.installer.company = "Mi empresa";
    withInstaller.region = "general";
    withInstaller.signature.place = "València";
    expect(isBlankDossier(withInstaller)).toBe(true);
    expect(isBlankDossier(work(1))).toBe(false);
    expect(isBlankDossier(exampleDossier("dwelling", DATE))).toBe(false);
  });
});

describe("proyectos guardados en la cuenta", () => {
  let database: TestDatabase;
  let phone: Device;
  let laptop: Device;
  let cloud: TestCloud;
  let userId: string;
  let count = 0;

  const open = (device: Device) => {
    device.use();
    resetProjectsStore();
    resetAccountStore();
  };
  const linkOf = (result: Awaited<ReturnType<typeof createProject>>): ProjectLink => {
    if (!result.ok) throw new Error(`No se ha guardado: ${result.reason}`);
    return result.link;
  };

  beforeAll(async () => {
    database = await createTestDatabase();
  }, 120_000);

  beforeEach(async () => {
    count += 1;
    userId = await database.createUser(`proyectos${count}@ejemplo.es`);
    phone = createDevice();
    laptop = createDevice();
    phone.signIn(userId);
    laptop.signIn(userId);
    cloud = testCloud(database, () => storedUser()?.id ?? null);
    open(phone);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("crea un proyecto con su expediente y sale en la lista", async () => {
    const link = linkOf(await createProject(work(1), "", cloud.api));
    expect(link.dirty).toBe(false);
    expect(link.name).toBe("Cliente 1 · Calle de la Obra, 1");
    expect(projectsSnapshot().list?.map((item) => item.name)).toEqual(["Cliente 1 · Calle de la Obra, 1"]);
    const rows = await database.admin<{ doc_key: string; data: { dossier: Dossier } }>("select doc_key, data from public.user_docs where user_id = $1", [userId]);
    expect(rows).toHaveLength(1);
    expect(rows[0].doc_key).toBe(await sha256Hex(dossierIdentity(work(1))));
    expect(rows[0].data.dossier.holder.name).toBe("Cliente 1");
  });

  it("el plan gratuito guarda 3; con documentos sueltos, 5; con Pro, sin límite", async () => {
    for (let index = 1; index <= FREE_PROJECT_LIMIT; index += 1) linkOf(await createProject(work(index), "", cloud.api));
    const refused = await createProject(work(9), "", cloud.api);
    expect(refused).toEqual({ ok: false, reason: "limit", limit: FREE_PROJECT_LIMIT });
    expect(projectsSnapshot().list).toHaveLength(FREE_PROJECT_LIMIT);

    await database.admin("update public.profiles set document_credits = 3 where id = $1", [userId]);
    for (let index = FREE_PROJECT_LIMIT + 1; index <= PACK_PROJECT_LIMIT; index += 1) linkOf(await createProject(work(index), "", cloud.api));
    expect(await createProject(work(9), "", cloud.api)).toEqual({ ok: false, reason: "limit", limit: PACK_PROJECT_LIMIT });

    await database.admin("update public.profiles set plan = 'pro' where id = $1", [userId]);
    linkOf(await createProject(work(9), "", cloud.api));
    expect(projectsSnapshot().list).toHaveLength(PACK_PROJECT_LIMIT + 1);
  });

  it("los cambios se guardan sobre el mismo proyecto, sin gastar otro", async () => {
    let link = linkOf(await createProject(work(1), "Reforma", cloud.api));
    const changed = work(1);
    changed.site.use = "Oficina";
    link = linkOf(await pushProject({ ...link, dirty: true }, changed, cloud.api));
    expect(link.name).toBe("Reforma");
    expect(await database.admin("select 1 from public.user_docs where user_id = $1", [userId])).toHaveLength(1);
    const found = await fetchProject(link.id, cloud.api);
    expect(found?.project.dossier.site.use).toBe("Oficina");
    expect(found?.at).toBe(link.at);
  });

  it("se abre en otro aparato tal como se dejó", async () => {
    const link = linkOf(await createProject(exampleDossier("premises", DATE), "Local", cloud.api));
    open(laptop);
    await refreshProjects(cloud.api);
    expect(projectsSnapshot().status).toBe("ready");
    expect(projectsSnapshot().list?.map((item) => item.name)).toEqual(["Local"]);
    const found = await fetchProject(link.id, cloud.api);
    expect(found?.project.dossier).toEqual(exampleDossier("premises", DATE));
    expect(placeInDocuments(found!.project, found!.at)).toBe(true);
    expect(parseDossier(laptop.storage.getItem(DOSSIER_DRAFT_KEY) ?? "")).toEqual(exampleDossier("premises", DATE));
    expect(readLink()).toEqual({ owner: userId, id: link.id, name: "Local", createdAt: link.createdAt, at: link.at, dirty: false });
  });

  it("si dos aparatos cambian el mismo proyecto, el segundo se entera y elige", async () => {
    const created = linkOf(await createProject(work(1), "Obra", cloud.api));
    // El portátil lo abre y lo cambia
    open(laptop);
    const onLaptop = work(1);
    onLaptop.site.use = "Cambiado en el portátil";
    const laptopLink = linkOf(await pushProject({ ...created, dirty: true }, onLaptop, cloud.api));

    // El móvil, que tenía la versión de antes, intenta guardar lo suyo
    open(phone);
    const onPhone = work(1);
    onPhone.site.use = "Cambiado en el móvil";
    const conflict = await pushProject({ ...created, dirty: true }, onPhone, cloud.api);
    expect(conflict).toEqual({ ok: false, reason: "conflict", deleted: false, at: laptopLink.at });
    expect((await fetchProject(created.id, cloud.api))?.project.dossier.site.use).toBe("Cambiado en el portátil");

    // Elige quedarse con lo del móvil
    const forced = linkOf(await pushProject({ ...created, dirty: true }, onPhone, cloud.api, true));
    expect(forced.at > laptopLink.at).toBe(true);
    expect((await fetchProject(created.id, cloud.api))?.project.dossier.site.use).toBe("Cambiado en el móvil");
  });

  it("si se borró desde otro aparato, guardar avisa; se puede volver a guardar si cabe en el plan", async () => {
    const created = linkOf(await createProject(work(1), "Obra", cloud.api));
    open(laptop);
    await refreshProjects(cloud.api);
    expect(await deleteProject(created.id, cloud.api)).toEqual({ ok: true });
    expect(projectsSnapshot().list).toEqual([]);

    open(phone);
    const result = await pushProject({ ...created, dirty: true }, work(1), cloud.api);
    expect(result).toMatchObject({ ok: false, reason: "conflict", deleted: true });
    const again = linkOf(await pushProject({ ...created, dirty: true }, work(1), cloud.api, true));
    expect((await fetchProject(again.id, cloud.api))?.project.name).toBe("Obra");
  });

  it("cambia el nombre sin tocar el expediente y lo deja al día donde está abierto", async () => {
    const created = linkOf(await createProject(work(1), "Obra", cloud.api));
    writeLink(created);
    expect(await renameProject(created.id, "Reforma del bar", cloud.api)).toEqual({ ok: true });
    const found = await fetchProject(created.id, cloud.api);
    expect(found?.project.name).toBe("Reforma del bar");
    expect(found?.project.dossier).toEqual(work(1));
    expect(projectsSnapshot().list?.[0].name).toBe("Reforma del bar");
    expect(readLink()).toMatchObject({ name: "Reforma del bar", at: found?.at });
    expect(await renameProject("no-existe", "x", cloud.api)).toMatchObject({ ok: false, reason: "conflict", deleted: true });
  });

  it("borrar deja sitio para otro y desenlaza el que estaba abierto", async () => {
    const links = [];
    for (let index = 1; index <= FREE_PROJECT_LIMIT; index += 1) links.push(linkOf(await createProject(work(index), "", cloud.api)));
    writeLink(links[0]);
    expect(await deleteProject(links[0].id, cloud.api)).toEqual({ ok: true });
    expect(readLink()).toBeNull();
    expect(projectsSnapshot().list).toHaveLength(FREE_PROJECT_LIMIT - 1);
    linkOf(await createProject(work(8), "", cloud.api));
    expect(await fetchProject(links[0].id, cloud.api)).toBeNull();
  });

  it("sin conexión no se pierde nada: lo dice y la lista sigue viéndose", async () => {
    const created = linkOf(await createProject(work(1), "Obra", cloud.api));
    cloud.setOnline(false);
    expect(await createProject(work(2), "", cloud.api)).toEqual({ ok: false, reason: "offline" });
    expect(await pushProject({ ...created, dirty: true }, work(1), cloud.api)).toEqual({ ok: false, reason: "offline" });
    expect(await deleteProject(created.id, cloud.api)).toEqual({ ok: false, reason: "offline" });
    resetProjectsStore();
    await refreshProjects(cloud.api);
    expect(projectsSnapshot().status).toBe("offline");
    expect(projectsSnapshot().list?.map((item) => item.name)).toEqual(["Obra"]);
  });

  it("un invitado no guarda proyectos, y el enlace de otra cuenta no vale", async () => {
    const created = linkOf(await createProject(work(1), "Obra", cloud.api));
    writeLink(created);
    phone.signOut();
    expect(await createProject(work(2), "", cloud.api)).toEqual({ ok: false, reason: "guest" });
    expect(readLink()).toBeNull();
    const other = await database.createUser(`otra${count}@ejemplo.es`);
    phone.signIn(other);
    open(phone);
    expect(readLink()).toBeNull();
    expect(await pushProject(created, work(1), cloud.api)).toEqual({ ok: false, reason: "guest" });
    await refreshProjects(cloud.api);
    expect(projectsSnapshot().list).toEqual([]);
    expect(await fetchProject(created.id, cloud.api)).toBeNull();
  });

  it("marca como pagado el proyecto cuyo expediente se descargó con un documento suelto o con Pro", async () => {
    const created = linkOf(await createProject(work(1), "Obra", cloud.api));
    await refreshProjects(cloud.api);
    expect(projectsSnapshot().list?.[0].paid).toBe(false);
    await database.admin("update public.profiles set plan = 'pro' where id = $1", [userId]);
    await database.rpc(userId, "use_document", { p_key: await sha256Hex(dossierIdentity(work(1))) });
    await database.admin("update public.profiles set plan = 'free' where id = $1", [userId]);
    await refreshProjects(cloud.api);
    expect(projectsSnapshot().list?.find((item) => item.id === created.id)?.paid).toBe(true);
  });
});
