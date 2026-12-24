// Qué plan se da por bueno cuando no se puede preguntar a la cuenta: un fallo
// de conexión no le quita el plan a quien lo ha pagado.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  stored: true,
  session: true,
  account: null as { pro: boolean; plan: string; paidKeys?: string[] } | null,
  usage: null as { plans_used: number } | null,
  asked: [] as string[],
  answer: { data: null as { plan: string } | null, error: null as { message: string } | null },
  down: false,
}));

vi.mock("@/lib/cuentas/sesion-local", () => ({ hasStoredSession: () => state.stored }));
vi.mock("@/lib/cuentas/cuenta", () => ({ accountSnapshot: () => ({ user: null, account: state.account, loading: false }) }));
vi.mock("@/lib/cuentas/supabase", () => ({
  getSupabase: async () => {
    if (state.down) throw new Error("sin conexión");
    return {
      auth: { getSession: async () => ({ data: { session: state.session ? {} : null } }) },
      from: () => ({ select: () => ({ maybeSingle: async () => state.answer }) }),
      rpc: async (fn: string) => {
        state.asked.push(fn);
        return fn === "my_usage" && state.usage ? { data: state.usage, error: null } : { data: null, error: { message: "sin conexión" } };
      },
    };
  },
}));

import { firstPlanUnused, loadEntitlement, requestDocument, requestPlan } from "@/lib/cuentas/limites";

const reset = () => Object.assign(state, { stored: true, session: true, account: null, usage: null, asked: [], answer: { data: null, error: null }, down: false });
beforeEach(reset);
afterEach(reset);

describe("loadEntitlement", () => {
  it("con respuesta vale lo que dice la cuenta, aunque lo guardado sea otra cosa", async () => {
    state.account = { pro: true, plan: "proPlanos" };
    state.answer = { data: { plan: "free" }, error: null };
    expect(await loadEntitlement()).toEqual({ pro: false, fullPlans: false });
  });

  it("si la cuenta da error, si no hay conexión o si no se puede renovar la sesión, vale lo último que se supo", async () => {
    state.account = { pro: true, plan: "proPlanos" };
    state.answer = { data: null, error: { message: "503" } };
    expect(await loadEntitlement()).toEqual({ pro: true, fullPlans: true });
    state.down = true;
    expect(await loadEntitlement()).toEqual({ pro: true, fullPlans: true });
    state.down = false;
    state.session = false;
    expect(await loadEntitlement()).toEqual({ pro: true, fullPlans: true });
  });

  it("si no se sabe nada, lo dice en vez de darlo por gratis", async () => {
    state.down = true;
    expect(await loadEntitlement()).toEqual({ pro: false, fullPlans: false, unknown: true });
  });

  it("sin sesión es un invitado", async () => {
    state.stored = false;
    state.account = { pro: true, plan: "pro" };
    expect(await loadEntitlement()).toEqual({ pro: false, fullPlans: false });
  });
});

describe("requestPlan", () => {
  it("quien tiene cuenta y no puede renovar la sesión ve un error de conexión, no «crea tu cuenta»", async () => {
    state.session = false;
    expect(await requestPlan("a")).toEqual({ ok: false, reason: "error" });
  });
});

describe("sin cobertura, lo pagado sigue funcionando", () => {
  it("planos: solo Pro con planos, que los tiene sin límite", async () => {
    state.down = true;
    for (const [plan, ok] of [["free", false], ["pro", false], ["proPlanos", true]] as const) {
      state.account = { pro: plan !== "free", plan, paidKeys: [] };
      expect((await requestPlan("a")).ok, plan).toBe(ok);
    }
  });

  it("documentos: con Pro o de una obra ya pagada; lo que gastaría algo espera a la conexión", async () => {
    state.session = false;
    state.account = { pro: true, plan: "pro", paidKeys: [] };
    expect(await requestDocument("a")).toEqual({ ok: true, source: "plan", unrecorded: true });
    state.account = { pro: false, plan: "free", paidKeys: ["pagada"] };
    expect(await requestDocument("pagada")).toEqual({ ok: true, source: "pack", again: true });
    expect(await requestDocument("otra")).toEqual({ ok: false, reason: "error" });
    expect(await requestDocument("otra", { credit: true })).toEqual({ ok: false, reason: "error" });
  });

  it("un invitado sigue siendo invitado", async () => {
    state.stored = false;
    state.account = { pro: true, plan: "proPlanos", paidKeys: [] };
    expect(await requestPlan("a")).toEqual({ ok: false, reason: "guest" });
    expect(await requestDocument("a")).toEqual({ ok: false, reason: "guest" });
  });
});

describe("el único plano propio", () => {
  it("está sin gastar solo si la cuenta lo confirma y su plan no los tiene sin límite", async () => {
    state.answer = { data: { plan: "free" }, error: null };
    state.usage = { plans_used: 0 };
    expect(await firstPlanUnused()).toBe(true);
    state.usage = { plans_used: 1 };
    expect(await firstPlanUnused()).toBe(false);
    state.usage = null;
    expect(await firstPlanUnused()).toBe(false);
    state.usage = { plans_used: 0 };
    state.answer = { data: { plan: "proPlanos" }, error: null };
    expect(await firstPlanUnused()).toBe(false);
  });

  it("pedir un documento suelto usa su propia función", async () => {
    await requestDocument("a");
    await requestDocument("a", { credit: true });
    expect(state.asked).toEqual(["use_document", "use_document_credit"]);
  });
});
