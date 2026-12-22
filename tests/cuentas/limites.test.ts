// Qué plan se da por bueno cuando no se puede preguntar a la cuenta: un fallo
// de conexión no le quita el plan a quien lo ha pagado.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  stored: true,
  session: true,
  account: null as { pro: boolean; plan: string } | null,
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
      rpc: async () => ({ data: null, error: { message: "sin conexión" } }),
    };
  },
}));

import { loadEntitlement, requestPlan } from "@/lib/cuentas/limites";

const reset = () => Object.assign(state, { stored: true, session: true, account: null, answer: { data: null, error: null }, down: false });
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
