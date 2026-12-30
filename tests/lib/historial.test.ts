import { afterEach, describe, expect, it, vi } from "vitest";
import {
  MAX_RECENT,
  parseHistory,
  recordCalc,
  removeCalc,
  reopenHref,
  setPinned,
  updateHistory,
  type SavedCalc,
} from "@/lib/historial/historial";

const entry = (id: string, minute: number): Omit<SavedCalc, "pinned"> => ({
  id,
  path: "/electricidad/caida-de-tension",
  query: "p=3000&s=2.5",
  name: "Caída de tensión",
  label: "Caída de tensión",
  valueText: "2,36",
  unit: "%",
  status: "cumple",
  details: ["Caída en voltios: 5,4 V"],
  savedAt: new Date(Date.UTC(2026, 11, 15, 10, minute)).toISOString(),
});

describe("últimos cálculos", () => {
  it("una visita es una sola entrada que se actualiza", () => {
    let list = recordCalc([], entry("a", 0));
    list = recordCalc(list, { ...entry("a", 1), valueText: "1,10" });
    expect(list).toHaveLength(1);
    expect(list[0].valueText).toBe("1,10");
  });

  it("guarda solo los últimos sin fijar y conserva los fijados", () => {
    let list = recordCalc([], entry("fijo", 0), true);
    for (let i = 1; i <= MAX_RECENT + 5; i++) list = recordCalc(list, entry(`n${i}`, i));
    expect(list.filter((item) => !item.pinned)).toHaveLength(MAX_RECENT);
    expect(list.some((item) => item.id === "fijo")).toBe(true);
    // Los más recientes primero
    expect(list[0].id).toBe(`n${MAX_RECENT + 5}`);
    expect(list.some((item) => item.id === "n1")).toBe(false);
  });

  it("al actualizar una entrada fijada sigue fijada", () => {
    let list = recordCalc([], entry("a", 0), true);
    list = recordCalc(list, entry("a", 2));
    expect(list[0].pinned).toBe(true);
    expect(setPinned(list, "a", false)[0].pinned).toBe(false);
    expect(removeCalc(list, "a")).toEqual([]);
  });

  it("lee lo guardado y descarta lo que está roto", () => {
    const list = recordCalc([], entry("a", 0));
    expect(parseHistory(JSON.stringify(list))).toEqual(list);
    expect(parseHistory("{no es json")).toEqual([]);
    expect(parseHistory(JSON.stringify([{ id: "x" }]))).toEqual([]);
    expect(parseHistory(null)).toEqual([]);
  });

  it("vuelve a abrir con los datos", () => {
    expect(reopenHref({ path: "/x", query: "a=1" })).toBe("/x?a=1");
    expect(reopenHref({ path: "/x", query: "" })).toBe("/x");
  });
});

describe("con el guardado bloqueado en el navegador", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("no dice que ha guardado", () => {
    vi.stubGlobal("window", {
      get localStorage(): Storage {
        throw new DOMException("bloqueado", "SecurityError");
      },
    });
    expect(updateHistory((list) => recordCalc(list, entry("a", 0), true))).toBe(false);
  });
});
