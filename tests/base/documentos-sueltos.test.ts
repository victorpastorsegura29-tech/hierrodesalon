import { beforeAll, describe, expect, it } from "vitest";
import { FREE_MONTHLY_DOCUMENTS, PRO_MONTHLY_DOCUMENT_LIMIT } from "@/config/planes";
import { createTestDatabase, readMigration, type TestDatabase } from "./base";

// Qué gasta cada plan al descargar una obra o abrir un plano, contra el SQL de
// verdad (0004_limites.sql y 0012_documento_con_logo.sql).

let base: TestDatabase;
let counter = 0;
beforeAll(async () => {
  base = await createTestDatabase();
}, 120_000);

const key = (letter: string) => letter.repeat(64);
async function user(plan = "free", credits = 0): Promise<string> {
  counter += 1;
  const id = await base.createUser(`suelto${counter}@ejemplo.es`);
  await base.admin("update public.profiles set plan = $1, document_credits = $2 where id = $3", [plan, credits, id]);
  return id;
}
const use = (uid: string | null, letter: string) => base.rpc<Record<string, unknown>>(uid, "use_document", { p_key: key(letter) });
const useCredit = (uid: string | null, letter: string) => base.rpc<Record<string, unknown>>(uid, "use_document_credit", { p_key: key(letter) });
const account = (uid: string) => base.rpc<{ credits: number; pack: boolean; paid_keys: string[]; project_limit: number | null }>(uid, "my_account");

describe("documentos", () => {
  it("los límites del SQL son los de config/planes.ts", () => {
    expect(readMigration("0004_limites.sql")).toContain(`>= ${PRO_MONTHLY_DOCUMENT_LIMIT} then`);
    expect(readMigration("0004_limites.sql")).toContain(`v_free_used < ${FREE_MONTHLY_DOCUMENTS} then`);
    expect(readMigration("0012_documento_con_logo.sql")).toContain(`greatest(0, ${FREE_MONTHLY_DOCUMENTS} - v_free_used)`);
  });

  it("Gratis: dos obras al mes, repetir no gasta y la tercera no sale", async () => {
    const uid = await user();
    expect(await use(uid, "a")).toMatchObject({ ok: true, source: "free", free_left: 1 });
    expect(await use(uid, "a")).toMatchObject({ ok: true, again: true, free_left: 1 });
    expect(await use(uid, "b")).toMatchObject({ ok: true, source: "free", free_left: 0 });
    expect(await use(uid, "c")).toMatchObject({ ok: false, reason: "limit" });
    expect(await useCredit(uid, "c")).toMatchObject({ ok: false, reason: "limit" });
  });

  it("Pro: hasta el uso razonable del mes, y repetir sigue saliendo", async () => {
    const uid = await user("pro");
    await base.admin("insert into public.document_uses (user_id, doc_key, source) select $1, lpad(n::text, 64, '0'), 'plan' from generate_series(1, $2::int) n", [uid, PRO_MONTHLY_DOCUMENT_LIMIT - 1]);
    expect(await use(uid, "a")).toMatchObject({ ok: true, source: "plan" });
    expect(await use(uid, "b")).toMatchObject({ ok: false, reason: "fair-use" });
    expect(await use(uid, "a")).toMatchObject({ ok: true, again: true });
  });

  it("con un documento suelto sale pagada aunque queden gratis", async () => {
    const uid = await user("free", 2);
    expect(await useCredit(uid, "a")).toEqual({ ok: true, again: false, source: "pack", free_left: 2, credits: 1 });
    expect(await account(uid)).toMatchObject({ credits: 1, paid_keys: [key("a")] });
    // Repetirla no gasta otro, se pida como se pida
    expect(await useCredit(uid, "a")).toMatchObject({ ok: true, again: true, source: "pack", credits: 1 });
    expect(await use(uid, "a")).toMatchObject({ ok: true, again: true, source: "pack", credits: 1 });
  });

  it("una obra hecha gratis pasa a pagada con un documento suelto", async () => {
    const uid = await user("free", 1);
    await use(uid, "a");
    expect((await account(uid)).paid_keys).toEqual([]);
    expect(await useCredit(uid, "a")).toMatchObject({ ok: true, again: false, source: "pack", credits: 0 });
    expect(await account(uid)).toMatchObject({ credits: 0, paid_keys: [key("a")] });
    expect(await useCredit(uid, "b")).toMatchObject({ ok: false, reason: "limit" });
  });

  it("con Pro no gasta documentos sueltos", async () => {
    const uid = await user("pro", 3);
    expect(await useCredit(uid, "a")).toMatchObject({ ok: true, source: "plan", credits: 3 });
  });

  it("sin sesión no se puede llamar, y las huellas raras no valen", async () => {
    await expect(useCredit(null, "a")).rejects.toThrow(/permission denied/);
    await expect(base.rpc(await user("free", 1), "use_document_credit", { p_key: "x" })).rejects.toThrow(/Huella/);
  });
});

describe("compras devueltas", () => {
  it("devuelta entera sin usar, deja de contar como compra; en parte, no", async () => {
    const uid = await user();
    await base.serverRpc("grant_pack_credits", { p_session_id: `cs_${uid}`, p_user_id: uid, p_documents: 3, p_customer_id: "cus_x" });
    expect(await account(uid)).toMatchObject({ credits: 3, pack: true, project_limit: 5 });
    await base.serverRpc("revoke_pack_credits", { p_session_id: `cs_${uid}`, p_removed_total: 2 });
    expect(await account(uid)).toMatchObject({ credits: 1, pack: true });
    await base.serverRpc("revoke_pack_credits", { p_session_id: `cs_${uid}`, p_removed_total: 3 });
    expect(await account(uid)).toMatchObject({ credits: 0, pack: false, project_limit: 3 });
  });
});

describe("planos propios", () => {
  it("uno por cuenta (el mismo se vuelve a abrir), sin límite en Pro con planos", async () => {
    const plan = (uid: string, letter: string) => base.rpc(uid, "use_plan", { p_key: key(letter) });
    for (const kind of ["free", "pro"]) {
      const uid = await user(kind);
      expect(await plan(uid, "a")).toMatchObject({ ok: true, again: false });
      expect(await plan(uid, "a")).toMatchObject({ ok: true, again: true });
      expect(await plan(uid, "b")).toEqual({ ok: false, reason: "limit" });
    }
    const full = await user("proPlanos");
    for (const letter of ["a", "b", "c"]) expect(await plan(full, letter)).toMatchObject({ ok: true });
  });
});
