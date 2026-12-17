import { beforeAll, describe, expect, it } from "vitest";
import { FREE_PROJECT_LIMIT, PACK_PROJECT_LIMIT } from "@/config/planes";
import { createTestDatabase, readMigration, type TestDatabase } from "./base";

// Las reglas de lo que se guarda en la cuenta, probadas contra el SQL de
// verdad (supabase/migrations/0005_datos_de_la_cuenta.sql) en un Postgres en memoria.

let base: TestDatabase;
let counter = 0;

beforeAll(async () => {
  base = await createTestDatabase();
}, 120_000);

type Answer = { ok: boolean; reason?: string; at?: string; limit?: number; deleted?: boolean };
type ManifestRow = { id: string; at: string; deleted: boolean; project_id: string | null; doc_key: string | null; meta: { name: string; client: string; address: string; paid: boolean } | null };

const KEY_A = "a".repeat(64);
const KEY_B = "b".repeat(64);
const at = (minute: number) => `2026-12-16T10:${String(minute).padStart(2, "0")}:00.000Z`;

async function user(plan: "free" | "pro" | "proPlanos" = "free"): Promise<string> {
  counter += 1;
  const id = await base.createUser(`persona${counter}@ejemplo.es`);
  if (plan !== "free") await base.admin("update public.profiles set plan = $1 where id = $2", [plan, id]);
  return id;
}

const put = (uid: string, kind: string, id: string, data: Record<string, unknown>, when: string, extra: Record<string, unknown> = {}) =>
  base.rpc<Answer>(uid, "doc_put", { p_kind: kind, p_id: id, p_data: data, p_at: when, ...extra });
const manifest = (uid: string, kind: string) => base.rpc<ManifestRow[]>(uid, "docs_manifest", { p_kind: kind });
const project = (uid: string, id: string, when = at(0), docKey: string | null = null) =>
  put(uid, "proyecto", id, { name: `Obra ${id}`, client: "Cliente", address: "Calle Mayor, 3" }, when, docKey ? { p_doc_key: docKey } : {});

describe("seguridad de lo guardado en la cuenta", () => {
  it("sin sesión no se puede llamar a nada", async () => {
    for (const [fn, args] of [
      ["my_account", {}],
      ["docs_manifest", { p_kind: "proyecto" }],
      ["docs_get", { p_kind: "proyecto", p_ids: ["x"] }],
      ["doc_put", { p_kind: "marca", p_id: "marca", p_data: {}, p_at: at(0) }],
      ["doc_delete", { p_kind: "marca", p_id: "marca", p_at: at(0) }],
    ] as const) {
      await expect(base.rpc(null, fn, args)).rejects.toThrow(/permission denied/);
    }
  });

  it("la tabla no se puede leer ni escribir directamente, ni con sesión", async () => {
    const uid = await user();
    await put(uid, "marca", "marca", { company: "Mía" }, at(0));
    await expect(base.queryAs("authenticated", uid, "select * from public.user_docs")).rejects.toThrow(/permission denied/);
    await expect(base.queryAs("anon", null, "select * from public.user_docs")).rejects.toThrow(/permission denied/);
    await expect(base.queryAs("authenticated", uid, "delete from public.user_docs")).rejects.toThrow(/permission denied/);
    await expect(base.queryAs("authenticated", uid, "update public.profiles set plan = 'pro'")).rejects.toThrow(/permission denied/);
  });

  it("las funciones de uso interno no se pueden llamar desde la web", async () => {
    const uid = await user();
    await expect(base.rpc(uid, "account_limits", { p_uid: uid })).rejects.toThrow(/permission denied/);
    await expect(base.rpc(uid, "project_paid", { p_uid: uid, p_project_id: "p1" })).rejects.toThrow(/permission denied/);
  });

  it("cada cuenta solo ve y cambia lo suyo", async () => {
    const ana = await user("pro");
    const luis = await user("pro");
    await project(ana, "p-ana");
    await put(ana, "acta", "acta-1", { title: "De Ana" }, at(0));
    expect(await manifest(luis, "proyecto")).toEqual([]);
    expect(await base.rpc(luis, "docs_get", { p_kind: "acta", p_ids: ["acta-1"] })).toEqual([]);
    // Luis guarda algo con el mismo identificador: es otra fila, la de Ana no cambia
    await put(luis, "acta", "acta-1", { title: "De Luis" }, at(5));
    await base.rpc(luis, "doc_delete", { p_kind: "proyecto", p_id: "p-ana", p_at: at(9) });
    const [acta] = await base.rpc<Array<{ data: { title: string } }>>(ana, "docs_get", { p_kind: "acta", p_ids: ["acta-1"] });
    expect(acta.data.title).toBe("De Ana");
    expect((await manifest(ana, "proyecto")).map((row) => [row.id, row.deleted])).toEqual([["p-ana", false]]);
  });

  it("rechaza identificadores, tipos y datos raros", async () => {
    const uid = await user("pro");
    await expect(put(uid, "factura", "x", {}, at(0))).rejects.toThrow(/Tipo de dato/);
    await expect(put(uid, "acta", "con espacios", {}, at(0))).rejects.toThrow(/Identificador/);
    await expect(put(uid, "acta", "x".repeat(81), {}, at(0))).rejects.toThrow(/Identificador/);
    await expect(put(uid, "marca", "otra", {}, at(0))).rejects.toThrow(/Identificador/);
    await expect(put(uid, "agenda", "marca", {}, at(0))).rejects.toThrow(/Identificador/);
    await expect(base.rpc(uid, "doc_put", { p_kind: "acta", p_id: "a", p_data: [1, 2], p_at: at(0) })).rejects.toThrow(/Datos no válidos/);
    await expect(put(uid, "proyecto", "p", {}, at(0), { p_doc_key: "no-es-huella" })).rejects.toThrow(/Huella/);
    await expect(put(uid, "acta", "a", {}, at(0), { p_project_id: "p 1" })).rejects.toThrow(/Proyecto/);
    await expect(base.rpc(uid, "docs_get", { p_kind: "acta", p_ids: Array.from({ length: 101 }, (_, index) => `a${index}`) })).rejects.toThrow(/Demasiados/);
  });

  it("al borrar la cuenta se borra todo lo guardado", async () => {
    const uid = await user("pro");
    await project(uid, "p1");
    await put(uid, "agenda", "agenda", { clients: [] }, at(0));
    await base.rpc(uid, "delete_my_account");
    expect(await base.admin("select 1 from public.user_docs where user_id = $1", [uid])).toEqual([]);
    expect(await base.admin("select 1 from public.profiles where id = $1", [uid])).toEqual([]);
  });

  it("con una suscripción que se renueva no deja borrar la cuenta (se seguiría cobrando)", async () => {
    const uid = await user("pro");
    await base.admin("update public.profiles set stripe_customer_id = 'cus_prueba', plan_status = 'active' where id = $1", [uid]);
    await expect(base.rpc(uid, "delete_my_account")).rejects.toThrow(/Cancela antes tu suscripción/);
    expect(await base.admin("select 1 from public.profiles where id = $1", [uid])).toHaveLength(1);
    // Ya cancelada (sigue hasta el final del periodo, sin más cobros) sí se puede borrar
    await base.admin("update public.profiles set plan_status = 'cancela_al_final' where id = $1", [uid]);
    await base.rpc(uid, "delete_my_account");
    expect(await base.admin("select 1 from public.profiles where id = $1", [uid])).toEqual([]);
  });
});

describe("lo que permite cada plan", () => {
  it("los límites del SQL son los de config/planes.ts", () => {
    const sql = readMigration("0005_datos_de_la_cuenta.sql");
    expect(sql).toContain(`case when v_pro then null when v_pack then ${PACK_PROJECT_LIMIT} else ${FREE_PROJECT_LIMIT} end`);
  });

  it("mi cuenta: plan, límite de proyectos y expedientes pagados", async () => {
    const uid = await user();
    expect(await base.rpc(uid, "my_account")).toEqual({
      plan: "free",
      plan_status: null,
      credits: 0,
      pro: false,
      pack: false,
      project_limit: FREE_PROJECT_LIMIT,
      projects: 0,
      paid_keys: [],
    });
    await base.admin("update public.profiles set plan = 'proPlanos', plan_status = 'regalo' where id = $1", [uid]);
    await base.admin("insert into public.document_uses (user_id, doc_key, source) values ($1, $2, 'plan'), ($1, $3, 'free')", [uid, KEY_A, KEY_B]);
    await project(uid, "p1");
    expect(await base.rpc(uid, "my_account")).toMatchObject({ plan: "proPlanos", plan_status: "regalo", pro: true, project_limit: null, projects: 1, paid_keys: [KEY_A] });
  });

  it("logo y datos de la empresa: los guarda cualquier cuenta", async () => {
    const uid = await user();
    expect(await put(uid, "marca", "marca", { company: "Instalaciones Pérez", logo: "data:image/png;base64,AAAA" }, at(0))).toEqual({ ok: true, at: at(0) });
    const [row] = await base.rpc<Array<{ id: string; at: string; data: { company: string } }>>(uid, "docs_get", { p_kind: "marca", p_ids: ["marca"] });
    expect(row).toMatchObject({ id: "marca", at: at(0), data: { company: "Instalaciones Pérez" } });
  });

  it("no deja guardar algo que pesa demasiado", async () => {
    const uid = await user("pro");
    expect(await put(uid, "marca", "marca", { logo: "x".repeat(400_001) }, at(0))).toEqual({ ok: false, reason: "size" });
    expect(await put(uid, "acta", "a1", { notes: "x".repeat(200_001) }, at(0))).toEqual({ ok: false, reason: "size" });
    // Un parte con la firma (hasta 400.000 caracteres) sí cabe
    expect((await put(uid, "parte", "p1", { signature: "x".repeat(400_000) }, at(0))).ok).toBe(true);
  });

  it("Gratis: 3 proyectos; el cuarto no entra hasta borrar uno", async () => {
    const uid = await user();
    for (const id of ["p1", "p2", "p3"]) expect((await project(uid, id)).ok).toBe(true);
    expect(await project(uid, "p4")).toEqual({ ok: false, reason: "limit", limit: FREE_PROJECT_LIMIT });
    // Cambiar uno de los que ya hay sí se puede, aunque esté en el límite
    expect((await project(uid, "p2", at(5))).ok).toBe(true);
    expect(await base.rpc(uid, "doc_delete", { p_kind: "proyecto", p_id: "p1", p_at: at(6) })).toEqual({ ok: true });
    expect((await project(uid, "p4", at(7))).ok).toBe(true);
    // Recuperar el borrado cuenta como crear: ya hay 3
    expect(await project(uid, "p1", at(8))).toMatchObject({ ok: false, reason: "limit" });
    expect(await base.rpc(uid, "my_account")).toMatchObject({ projects: 3, project_limit: 3 });
  });

  it("con documentos sueltos comprados: 5 proyectos", async () => {
    const uid = await user();
    await base.admin("update public.profiles set document_credits = 1 where id = $1", [uid]);
    expect(await base.rpc(uid, "my_account")).toMatchObject({ pack: true, project_limit: PACK_PROJECT_LIMIT });
    for (const id of ["p1", "p2", "p3", "p4", "p5"]) expect((await project(uid, id)).ok).toBe(true);
    expect(await project(uid, "p6")).toEqual({ ok: false, reason: "limit", limit: PACK_PROJECT_LIMIT });
    // Gastado el documento, sigue contando como comprador de documentos sueltos
    await base.admin("update public.profiles set document_credits = 0 where id = $1", [uid]);
    await base.admin("insert into public.document_uses (user_id, doc_key, source) values ($1, $2, 'pack')", [uid, KEY_A]);
    expect(await base.rpc(uid, "my_account")).toMatchObject({ pack: true, project_limit: PACK_PROJECT_LIMIT, credits: 0 });
  });

  it("Pro: proyectos sin límite, y al cancelar los conserva pero no crea más", async () => {
    const uid = await user("pro");
    for (let index = 1; index <= 7; index += 1) expect((await project(uid, `p${index}`)).ok).toBe(true);
    await base.admin("update public.profiles set plan = 'free' where id = $1", [uid]);
    expect(await project(uid, "p8")).toEqual({ ok: false, reason: "limit", limit: FREE_PROJECT_LIMIT });
    // Lo guardado se puede abrir, cambiar y borrar
    expect((await manifest(uid, "proyecto")).length).toBe(7);
    expect((await project(uid, "p3", at(9))).ok).toBe(true);
    expect(await base.rpc(uid, "doc_delete", { p_kind: "proyecto", p_id: "p7", p_at: at(10) })).toEqual({ ok: true });
  });

  it("presupuestos, actas y partes: Gratis no los guarda en la cuenta; Pro sí", async () => {
    const free = await user();
    const pro = await user("pro");
    for (const kind of ["acta", "parte", "presupuesto"]) {
      expect(await put(free, kind, "x1", { title: "Prueba" }, at(0))).toEqual({ ok: false, reason: "plan" });
      expect(await put(pro, kind, "x1", { title: "Prueba" }, at(0))).toEqual({ ok: true, at: at(0) });
    }
    expect(await manifest(free, "acta")).toEqual([]);
  });

  it("sin Pro: solo los de un proyecto cuyo expediente se pagó", async () => {
    const uid = await user();
    await base.admin("insert into public.document_uses (user_id, doc_key, source) values ($1, $2, 'pack'), ($1, $3, 'free')", [uid, KEY_A, KEY_B]);
    await project(uid, "pagado", at(0), KEY_A);
    await project(uid, "gratis", at(0), KEY_B);
    await project(uid, "sin-expediente", at(0));
    expect(await put(uid, "acta", "a1", {}, at(1), { p_project_id: "pagado" })).toEqual({ ok: true, at: at(1) });
    expect(await put(uid, "parte", "t1", {}, at(1), { p_project_id: "pagado" })).toMatchObject({ ok: true });
    expect(await put(uid, "presupuesto", "b1", {}, at(1), { p_project_id: "pagado" })).toMatchObject({ ok: true });
    expect(await put(uid, "acta", "a2", {}, at(1), { p_project_id: "gratis" })).toEqual({ ok: false, reason: "plan" });
    expect(await put(uid, "acta", "a3", {}, at(1), { p_project_id: "sin-expediente" })).toEqual({ ok: false, reason: "plan" });
    expect(await put(uid, "acta", "a4", {}, at(1), { p_project_id: "no-existe" })).toEqual({ ok: false, reason: "plan" });
    expect(await put(uid, "acta", "a5", {}, at(1))).toEqual({ ok: false, reason: "plan" });
    // El de otra persona no vale aunque tenga el mismo nombre de proyecto
    const other = await user();
    await project(other, "pagado", at(0), KEY_A);
    expect(await put(other, "acta", "a1", {}, at(1), { p_project_id: "pagado" })).toEqual({ ok: false, reason: "plan" });
    // El índice dice cuál está pagado, para ponerle el logo
    const rows = await manifest(uid, "proyecto");
    expect(Object.fromEntries(rows.map((row) => [row.id, row.meta?.paid]))).toEqual({ pagado: true, gratis: false, "sin-expediente": false });
    // Mover el acta a un proyecto sin pagar no se puede
    expect(await put(uid, "acta", "a1", {}, at(2), { p_project_id: "gratis" })).toEqual({ ok: false, reason: "plan" });
  });

  it("agenda y precios en la cuenta: solo Pro; lo guardado se puede seguir leyendo al cancelar", async () => {
    const free = await user();
    const pro = await user("proPlanos");
    for (const kind of ["agenda", "tarifa"]) {
      expect(await put(free, kind, kind, { version: 1 }, at(0))).toEqual({ ok: false, reason: "plan" });
      expect(await put(pro, kind, kind, { version: 1 }, at(0))).toEqual({ ok: true, at: at(0) });
    }
    await base.admin("update public.profiles set plan = 'free' where id = $1", [pro]);
    expect(await put(pro, "agenda", "agenda", { version: 1, clients: [1] }, at(5))).toEqual({ ok: false, reason: "plan" });
    const rows = await base.rpc<Array<{ data: unknown }>>(pro, "docs_get", { p_kind: "agenda", p_ids: ["agenda"] });
    expect(rows[0].data).toEqual({ version: 1 });
  });

  it("correcciones de los planos: solo Pro con planos las guarda; se leen y se borran con cualquier plan", async () => {
    const free = await user();
    const pro = await user("pro");
    const planos = await user("proPlanos");
    const id = "c".repeat(64);
    const data = { v: 1, name: "vivienda.dxf", corrections: 3 };
    expect(await put(free, "plano", id, data, at(0))).toEqual({ ok: false, reason: "plan" });
    expect(await put(pro, "plano", id, data, at(0))).toEqual({ ok: false, reason: "plan" });
    expect(await put(planos, "plano", id, data, at(0))).toEqual({ ok: true, at: at(0) });
    // Pesa demasiado (más de 300 kB)
    expect(await put(planos, "plano", "d".repeat(64), { v: 1, settings: "x".repeat(310_000) }, at(1))).toEqual({ ok: false, reason: "size" });
    // Al dejar Pro con planos no se pierde: se lee, no se cambia, y se puede borrar
    await base.admin("update public.profiles set plan = 'pro' where id = $1", [planos]);
    expect(await put(planos, "plano", id, { ...data, corrections: 4 }, at(5))).toEqual({ ok: false, reason: "plan" });
    const [row] = await base.rpc<Array<{ data: unknown }>>(planos, "docs_get", { p_kind: "plano", p_ids: [id] });
    expect(row.data).toEqual(data);
    expect((await manifest(planos, "plano")).map((entry) => [entry.id, entry.deleted, entry.meta])).toEqual([[id, false, null]]);
    expect(await base.rpc(planos, "doc_delete", { p_kind: "plano", p_id: id, p_at: at(9) })).toEqual({ ok: true });
    expect((await manifest(planos, "plano")).map((entry) => entry.deleted)).toEqual([true]);
  });

  it("como mucho 500 planos guardados por cuenta", async () => {
    const uid = await user("proPlanos");
    await base.admin(
      `insert into public.user_docs (user_id, kind, id, data, client_updated_at)
       select $1, 'plano', 'p' || n, '{}'::jsonb, now() - interval '1 hour' from generate_series(1, 500) n`,
      [uid],
    );
    expect(await put(uid, "plano", "nuevo", { v: 1 }, at(0))).toEqual({ ok: false, reason: "full" });
    // Cambiar uno de los que ya hay sí se puede
    expect((await put(uid, "plano", "p1", { v: 1 }, new Date().toISOString())).ok).toBe(true);
  });
});

describe("varios aparatos a la vez", () => {
  it("gana el cambio más nuevo; el viejo recibe la fecha del nuevo", async () => {
    const uid = await user("pro");
    expect((await put(uid, "acta", "a1", { title: "móvil" }, at(10))).ok).toBe(true);
    expect(await put(uid, "acta", "a1", { title: "ordenador, antes" }, at(5))).toEqual({ ok: false, reason: "stale", at: at(10), deleted: false });
    expect((await put(uid, "acta", "a1", { title: "ordenador, después" }, at(12))).ok).toBe(true);
    const [row] = await base.rpc<Array<{ at: string; data: { title: string } }>>(uid, "docs_get", { p_kind: "acta", p_ids: ["a1"] });
    expect(row).toMatchObject({ at: at(12), data: { title: "ordenador, después" } });
    // Guardar otra vez lo mismo no falla
    expect((await put(uid, "acta", "a1", { title: "ordenador, después" }, at(12))).ok).toBe(true);
  });

  it("con versión esperada: avisa si otro aparato la cambió o la borró", async () => {
    const uid = await user("pro");
    await project(uid, "p1", at(0));
    // El ordenador la cambia
    expect((await project(uid, "p1", at(5))).ok).toBe(true);
    // El móvil, que tenía la de las :00, intenta guardar encima
    expect(await put(uid, "proyecto", "p1", { name: "móvil" }, at(8), { p_expected: at(0) })).toEqual({ ok: false, reason: "conflict", at: at(5), deleted: false });
    // Con la versión buena, entra
    expect(await put(uid, "proyecto", "p1", { name: "móvil" }, at(8), { p_expected: at(5) })).toEqual({ ok: true, at: at(8) });
    await base.rpc(uid, "doc_delete", { p_kind: "proyecto", p_id: "p1", p_at: at(9) });
    expect(await put(uid, "proyecto", "p1", { name: "móvil" }, at(10), { p_expected: at(8) })).toEqual({ ok: false, reason: "conflict", at: at(9), deleted: true });
    expect(await put(uid, "proyecto", "nunca", { name: "x" }, at(10), { p_expected: at(8) })).toEqual({ ok: false, reason: "conflict", at: null, deleted: true });
  });

  it("esperando que no haya nada: el primer guardado no pisa el de otro aparato", async () => {
    const uid = await user("pro");
    const none = "1970-01-01T00:00:00.000Z";
    // El móvil guarda la agenda por primera vez
    expect(await put(uid, "agenda", "agenda", { version: 1, clients: ["móvil"] }, at(3), { p_expected: none })).toEqual({ ok: true, at: at(3) });
    // El ordenador, que tampoco había visto nada, llega después: no la pisa
    expect(await put(uid, "agenda", "agenda", { version: 1, clients: ["ordenador"] }, at(4), { p_expected: none })).toEqual({ ok: false, reason: "conflict", at: at(3), deleted: false });
    const [row] = await base.rpc<Array<{ data: { clients: string[] } }>>(uid, "docs_get", { p_kind: "agenda", p_ids: ["agenda"] });
    expect(row.data.clients).toEqual(["móvil"]);
    // Sobre algo borrado sí se puede crear de nuevo, salvo que el borrado sea posterior
    await put(uid, "acta", "a1", { title: "una" }, at(0));
    await base.rpc(uid, "doc_delete", { p_kind: "acta", p_id: "a1", p_at: at(6) });
    expect(await put(uid, "acta", "a1", { title: "antes del borrado" }, at(5), { p_expected: none })).toEqual({ ok: false, reason: "stale", at: at(6), deleted: true });
    expect(await put(uid, "acta", "a1", { title: "otra vez" }, at(7), { p_expected: none })).toEqual({ ok: true, at: at(7) });
  });

  it("lo borrado queda apuntado, sin datos, para que los demás aparatos lo quiten", async () => {
    const uid = await user("pro");
    await put(uid, "parte", "t1", { client: "Marta", signature: "x".repeat(1000) }, at(0), { p_project_id: "p1" });
    expect(await base.rpc(uid, "doc_delete", { p_kind: "parte", p_id: "t1", p_at: at(3) })).toEqual({ ok: true });
    expect(await manifest(uid, "parte")).toEqual([{ id: "t1", at: at(3), deleted: true, project_id: null, doc_key: null, meta: null }]);
    const [row] = await base.rpc<Array<{ deleted: boolean; data: unknown }>>(uid, "docs_get", { p_kind: "parte", p_ids: ["t1"] });
    expect(row).toMatchObject({ deleted: true, data: {} });
    // Borrar dos veces, o algo que no existe, no falla
    expect(await base.rpc(uid, "doc_delete", { p_kind: "parte", p_id: "t1", p_at: at(4) })).toEqual({ ok: true });
    expect(await base.rpc(uid, "doc_delete", { p_kind: "parte", p_id: "no-existe", p_at: at(4) })).toEqual({ ok: true });
  });

  it("un cambio posterior al borrado lo recupera; uno anterior, no", async () => {
    const uid = await user("pro");
    await put(uid, "acta", "a1", { title: "v1" }, at(0));
    await base.rpc(uid, "doc_delete", { p_kind: "acta", p_id: "a1", p_at: at(5) });
    expect(await put(uid, "acta", "a1", { title: "viejo" }, at(3))).toEqual({ ok: false, reason: "stale", at: at(5), deleted: true });
    expect((await put(uid, "acta", "a1", { title: "nuevo" }, at(7))).ok).toBe(true);
    expect((await manifest(uid, "acta"))[0]).toMatchObject({ id: "a1", deleted: false, at: at(7) });
  });

  it("no borra lo que otro aparato cambió después de ese borrado", async () => {
    const uid = await user("pro");
    await put(uid, "acta", "a1", { title: "editada a las :10" }, at(10));
    expect(await base.rpc(uid, "doc_delete", { p_kind: "acta", p_id: "a1", p_at: at(4) })).toEqual({ ok: false, reason: "stale", at: at(10), deleted: false });
    expect((await manifest(uid, "acta"))[0].deleted).toBe(false);
  });

  it("no acepta fechas de un aparato con el reloj muy adelantado", async () => {
    const uid = await user("pro");
    const future = new Date(Date.now() + 3 * 24 * 3600 * 1000).toISOString();
    expect(await put(uid, "acta", "a1", {}, future)).toEqual({ ok: false, reason: "clock" });
    expect(await base.rpc(uid, "doc_delete", { p_kind: "acta", p_id: "a1", p_at: future })).toEqual({ ok: false, reason: "clock" });
  });

  it("el índice trae lo justo de cada proyecto y va del más nuevo al más viejo", async () => {
    const uid = await user("pro");
    await put(uid, "proyecto", "p1", { name: "Reforma", client: "Ana", address: "C/ Sol, 1", dossier: { holder: { name: "Ana" } } }, at(1), { p_doc_key: KEY_A });
    await put(uid, "proyecto", "p2", { name: "Local" }, at(2));
    const rows = await manifest(uid, "proyecto");
    expect(rows).toEqual([
      { id: "p2", at: at(2), deleted: false, project_id: null, doc_key: null, meta: { name: "Local", client: "", address: "", paid: false } },
      { id: "p1", at: at(1), deleted: false, project_id: null, doc_key: KEY_A, meta: { name: "Reforma", client: "Ana", address: "C/ Sol, 1", paid: false } },
    ]);
  });
});
