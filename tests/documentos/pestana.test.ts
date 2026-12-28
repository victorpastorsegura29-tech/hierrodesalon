// Dos pestañas con expedientes distintos comparten el borrador y el proyecto
// del navegador: ninguna escribe encima de lo que ha dejado la otra.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DOSSIER_DRAFT_KEY } from "@/lib/documentos/expediente";
import { claimDraft } from "@/lib/documentos/pestana";
import { PROJECT_LINK_KEY } from "@/lib/proyectos/almacen";

const link = (id: string, extra: Record<string, unknown> = {}) => JSON.stringify({ owner: "u1", id, name: id, createdAt: "", at: "", dirty: false, ...extra });

describe("borrador compartido entre pestañas", () => {
  let store: Map<string, string>;
  beforeEach(() => {
    store = new Map();
    vi.stubGlobal("window", { localStorage: { getItem: (key: string) => store.get(key) ?? null } });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("lo que guarda la propia pestaña sigue siendo suyo", () => {
    store.set(DOSSIER_DRAFT_KEY, "uno");
    const tab = claimDraft();
    expect(tab.lost()).toBe(false);
    store.set(DOSSIER_DRAFT_KEY, "uno, con un cambio");
    tab.claim();
    expect(tab.lost()).toBe(false);
  });

  it("si otra abre un proyecto o cambia el borrador, esta ya no escribe", () => {
    store.set(DOSSIER_DRAFT_KEY, "uno");
    const tab = claimDraft();
    store.set(DOSSIER_DRAFT_KEY, "proyecto P2");
    store.set(PROJECT_LINK_KEY, link("p2"));
    expect(tab.lost()).toBe(true);
    // La otra, que lo ha abierto, sí
    expect(claimDraft().lost()).toBe(false);
    // Al elegir «Seguir con este» vuelve a ser suyo
    tab.claim();
    expect(tab.lost()).toBe(false);
  });

  it("también si las dos empezaron sin nada guardado", () => {
    const first = claimDraft();
    const second = claimDraft();
    store.set(DOSSIER_DRAFT_KEY, "el de la segunda");
    second.claim();
    expect(first.lost()).toBe(true);
    expect(second.lost()).toBe(false);
  });

  it("basta con que cambie el proyecto; que se suba a la cuenta o cambie de nombre no es otro expediente", () => {
    store.set(DOSSIER_DRAFT_KEY, "igual");
    store.set(PROJECT_LINK_KEY, link("p1"));
    const tab = claimDraft();
    store.set(PROJECT_LINK_KEY, link("p1", { dirty: true, name: "Otro nombre" }));
    expect(tab.lost()).toBe(false);
    store.set(PROJECT_LINK_KEY, link("p2"));
    expect(tab.lost()).toBe(true);
  });

  it("lo borrado o ilegible no impide guardar", () => {
    store.set(DOSSIER_DRAFT_KEY, "uno");
    store.set(PROJECT_LINK_KEY, link("p1"));
    const tab = claimDraft();
    store.clear();
    expect(tab.lost()).toBe(false);
    store.set(PROJECT_LINK_KEY, "{roto");
    expect(tab.lost()).toBe(false);
  });

  it("sin almacenamiento no se queja nunca", () => {
    vi.stubGlobal("window", {
      get localStorage(): Storage {
        throw new Error("bloqueado");
      },
    });
    expect(claimDraft().lost()).toBe(false);
  });
});
