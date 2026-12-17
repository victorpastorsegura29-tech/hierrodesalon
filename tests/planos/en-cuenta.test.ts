import { beforeAll, describe, expect, it } from "vitest";
import { dxfContentPrint, dxfDrawingText, planSetId } from "@/lib/planos/huella";
import { fetchSavedPlan, listSavedPlans, parseSavedPlan, putSavedPlan, removeSavedPlan, savedPlanName, type SavedPlan } from "@/lib/planos/en-cuenta";
import { exampleDxf, EXAMPLE_PLANS } from "@/lib/planos/ejemplos";
import { createTestDatabase, type TestDatabase } from "../base/base";
import { testCloud } from "../nube/entorno";

// Correcciones de los planos en la cuenta y huella del contenido del plano.

/** DXF mínimo con cabecera, tablas y entidades, como lo guardaría un programa de CAD. */
function dxf({ saved, handle, x }: { saved: string; handle: string; x: number }): string {
  return [
    "0", "SECTION", "2", "HEADER", "9", "$TDUPDATE", "40", saved, "9", "$HANDSEED", "5", handle, "0", "ENDSEC",
    "0", "SECTION", "2", "TABLES", "0", "TABLE", "2", "LAYER", "5", handle, "0", "ENDTAB", "0", "ENDSEC",
    "0", "SECTION", "2", "ENTITIES",
    "0", "LINE", "5", handle, "330", "1F", "100", "AcDbEntity", "8", "MUROS", "10", String(x), "20", "0", "11", "5", "21", "0",
    "0", "ENDSEC", "0", "EOF",
  ].join("\r\n");
}

describe("huella del contenido del plano", () => {
  it("es la misma al volver a guardar el archivo sin tocar el dibujo", async () => {
    const first = await dxfContentPrint(dxf({ saved: "2461234.5", handle: "2A", x: 0 }));
    const again = await dxfContentPrint(dxf({ saved: "2461299.9", handle: "7F3", x: 0 }));
    expect(again).toBe(first);
    expect(first).toMatch(/^[0-9a-f]{64}$/);
  });

  it("cambia si cambia el dibujo", async () => {
    const first = await dxfContentPrint(dxf({ saved: "1", handle: "2A", x: 0 }));
    const moved = await dxfContentPrint(dxf({ saved: "1", handle: "2A", x: 1 }));
    expect(moved).not.toBe(first);
  });

  it("solo mira lo dibujado, sin identificadores", () => {
    const text = dxfDrawingText(dxf({ saved: "1", handle: "2A", x: 3 }));
    expect(text).toContain("8:MUROS");
    expect(text).toContain("10:3");
    expect(text).not.toContain("$TDUPDATE");
    expect(text).not.toContain("5:2A");
    expect(text).not.toContain("330:");
  });

  it("los planos de ejemplo tienen huella y el conjunto depende del orden", async () => {
    const [a, b] = await Promise.all(EXAMPLE_PLANS.slice(0, 2).map((example) => dxfContentPrint(exampleDxf(example))));
    expect(a).not.toBe(b);
    expect(await planSetId([a, b])).not.toBe(await planSetId([b, a]));
    expect(await planSetId([a])).toBe(await planSetId([a]));
  });
});

describe("correcciones de los planos en la cuenta", () => {
  let database: TestDatabase;
  let current: string | null = null;
  const plan = (corrections: number): SavedPlan => ({
    v: 1,
    name: "vivienda.dxf",
    files: [{ name: "vivienda.dxf", size: 1234 }],
    settings: { edits: { "0.0": { points: { "socket@1000,2000": { removed: true } } } }, ceiling: "2,5" },
    pdfScale: { choice: "auto", other: "" },
    corrections,
  });

  beforeAll(async () => {
    database = await createTestDatabase();
  }, 120_000);

  it("Pro con planos guarda, lee, pone al día y quita; los demás planes, no guardan", async () => {
    const planos = await database.createUser("planos@ejemplo.es");
    const pro = await database.createUser("pro@ejemplo.es");
    await database.admin("update public.profiles set plan = 'proPlanos' where id = $1", [planos]);
    await database.admin("update public.profiles set plan = 'pro' where id = $1", [pro]);
    const { api } = testCloud(database, () => current);
    const id = await planSetId(["a".repeat(64)]);

    current = pro;
    expect(await putSavedPlan(id, plan(1), null, api)).toMatchObject({ ok: false, reason: "plan" });

    current = planos;
    const first = await putSavedPlan(id, plan(1), null, api);
    expect(first.ok).toBe(true);
    const saved = await fetchSavedPlan(id, api);
    expect(saved?.plan).toEqual(plan(1));
    const second = await putSavedPlan(id, plan(2), saved?.at ?? null, api);
    expect(second.ok).toBe(true);
    await putSavedPlan(await planSetId(["b".repeat(64)]), { ...plan(0), name: "local.dxf" }, null, api);
    const list = await listSavedPlans(api);
    expect(list.map((entry) => [entry.plan.name, entry.plan.corrections])).toEqual([
      ["local.dxf", 0],
      ["vivienda.dxf", 2],
    ]);
    // Otra cuenta no ve nada
    current = pro;
    expect(await listSavedPlans(api)).toEqual([]);
    expect(await fetchSavedPlan(id, api)).toBeNull();

    current = planos;
    expect(await removeSavedPlan(id, second.ok ? second.at : null, api)).toEqual({ ok: true });
    expect(await fetchSavedPlan(id, api)).toBeNull();
    expect((await listSavedPlans(api)).map((entry) => entry.plan.name)).toEqual(["local.dxf"]);
  });

  it("lee con cuidado lo guardado", () => {
    expect(parseSavedPlan(null)).toBeNull();
    expect(parseSavedPlan({ v: 2, settings: {} })).toBeNull();
    expect(parseSavedPlan({ v: 1, settings: [] })).toBeNull();
    expect(parseSavedPlan({ v: 1, settings: {}, files: [{ name: "a.dxf", size: 10 }, { name: "b.dxf", size: -1 }], corrections: -3 })).toEqual({
      v: 1,
      name: "a.dxf y 1 más",
      files: [
        { name: "a.dxf", size: 10 },
        { name: "b.dxf", size: 0 },
      ],
      settings: {},
      pdfScale: { choice: "auto", other: "" },
      corrections: 0,
    });
    expect(savedPlanName([])).toBe("Plano");
  });
});
