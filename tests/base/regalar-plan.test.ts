import { beforeAll, describe, expect, it } from "vitest";
import { createTestDatabase, type TestDatabase } from "./base";

// Lo que un administrador puede dar gratis, contra el SQL de verdad
// (0015_regalo_sin_pisar_suscripcion.sql).

let base: TestDatabase;
let admin = "";
beforeAll(async () => {
  base = await createTestDatabase();
  admin = await base.createUser("titular@ejemplo.es");
  await base.admin("insert into public.admins (email) values ('titular@ejemplo.es') on conflict do nothing");
}, 120_000);

let counter = 0;
async function account(plan: string, status: string | null) {
  counter += 1;
  const email = `cliente${counter}@ejemplo.es`;
  const id = await base.createUser(email);
  await base.admin("update public.profiles set plan = $1, plan_status = $2, stripe_customer_id = $3, plan_period_end = $4 where id = $5", [plan, status, status ? `cus_${counter}` : null, status ? "2027-01-20T00:00:00Z" : null, id]);
  const read = async () => (await base.admin<Record<string, unknown>>("select plan, plan_status, document_credits as credits, plan_period_end is not null as dated from public.profiles where id = $1", [id]))[0];
  return { id, email, read };
}
const grant = (email: string, plan: string | null, documents = 0, by = admin) => base.rpc<boolean>(by, "admin_grant_plan", { p_email: email, p_plan: plan, p_documents: documents });

describe("dar un plan gratis", () => {
  it("a una cuenta gratis le da el plan y los documentos, y se puede quitar", async () => {
    const client = await account("free", null);
    expect(await grant(client.email.toUpperCase(), "pro", 3)).toBe(true);
    expect(await client.read()).toEqual({ plan: "pro", plan_status: "regalo", credits: 3, dated: false });
    expect(await grant(client.email, "free")).toBe(true);
    expect(await client.read()).toEqual({ plan: "free", plan_status: null, credits: 3, dated: false });
  });

  it.each(["active", "trialing", "past_due", "cancela_al_final"])("con una suscripción de pago (%s) no se toca nada, ni para subir ni para bajar", async (status) => {
    const client = await account("pro", status);
    const before = await client.read();
    for (const plan of ["free", "pro", "proPlanos"]) await expect(grant(client.email, plan, 5)).rejects.toThrow(/suscripción de pago en marcha/);
    expect(await client.read()).toEqual(before);
    // La cuenta sigue sin poder borrarse mientras Stripe cobra
    if (status !== "cancela_al_final") await expect(base.rpc(client.id, "delete_my_account")).rejects.toThrow(/Cancela antes tu suscripción/);
  });

  it("dejando el plan como está solo se suman documentos, también a quien paga", async () => {
    const client = await account("pro", "active");
    expect(await grant(client.email, "keep", 5)).toBe(true);
    expect(await client.read()).toEqual({ plan: "pro", plan_status: "active", credits: 5, dated: true });
  });

  it("una suscripción ya acabada no impide regalar", async () => {
    const client = await account("free", "canceled");
    expect(await grant(client.email, "proPlanos")).toBe(true);
    expect(await client.read()).toMatchObject({ plan: "proPlanos", plan_status: "regalo" });
  });

  it("sin cuenta dice que no; con datos malos o sin permiso, falla", async () => {
    expect(await grant("nadie@ejemplo.es", "pro")).toBe(false);
    expect(await grant("nadie@ejemplo.es", "keep", 1)).toBe(false);
    const client = await account("free", null);
    await expect(grant(client.email, "oro")).rejects.toThrow(/Plan desconocido/);
    await expect(grant(client.email, null)).rejects.toThrow(/Plan desconocido/);
    await expect(grant(client.email, "keep", -1)).rejects.toThrow(/no válido/);
    await expect(grant(client.email, "pro", 0, client.id)).rejects.toThrow(/Solo para administradores/);
  });
});
